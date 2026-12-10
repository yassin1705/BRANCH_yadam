#!/usr/bin/env python3
"""
Générateur de déclarations de sinistre auto-matériel remplies à la main (dataset synthétique).

Usage :
    python generate.py --csv assures.csv --n 1000 --p-fraude 0.2 --out dataset --seed 42
    python generate.py --csv assures.csv --n 8 --out preview --debug   # avec boîtes englobantes dessinées

Sortie :
    <out>/images/img_00001.pdf       formulaire rempli
    <out>/labels/img_00001.json       vérité terrain (valeurs + bounding boxes)
    <out>/annotations.jsonl           tous les labels, 1 ligne par image
    <out>/fraude.csv                  image, fraude (oui/non)
"""
import argparse, csv, json, math, os, random, re, unicodedata
from datetime import date, datetime, timedelta
from functools import lru_cache
from multiprocessing import Pool
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
TEMPLATE = HERE / "template.png"
FONT_DIR = HERE / "fonts"

# police -> taille de base (px à l'échelle 1) pour une hauteur de x équivalente
FONTS = {
    "Caveat.ttf": 30,
    "ReenieBeanie.ttf": 33,
    "ShadowsIntoLight.ttf": 25,
    "HomemadeApple-Regular.ttf": 14,
    "IndieFlower-Regular.ttf": 23,
    "PatrickHand-Regular.ttf": 24,
    "Kalam-Regular.ttf": 20,
}

# =====================================================================================
# 1. GÉOMÉTRIE DU TEMPLATE (pixels du template 982x1180, échelle 1)
# =====================================================================================
# champs texte : (x gauche, y ligne de base, largeur max)
TEXT_FIELDS = {
    "nom_prenom":            (82, 152, 255),
    "num_police":            (361, 152, 255),
    "immatriculation":       (642, 152, 255),
    "marque":                (82, 216, 255),
    "tel_assure":            (361, 216, 255),
    "date_mise_circulation": (642, 216, 255),
    "tel_conducteur":        (82, 312, 255),
    "num_permis":            (361, 312, 255),
    "validite_permis":       (762, 311, 138),
    "lieu_accident":         (82, 401, 255),
    "date_heure_accident":   (361, 401, 255),
    "assistance_precision":  (505, 908, 385),
    "remorquage_precision":  (505, 980, 385),
}
FIELD_SCALE = {"tel_conducteur": .88, "num_permis": .88, "validite_permis": .82, "lieu_accident": .95}
CIRC_BOX = dict(x=80, y0=687, dy=22, max_w=815, max_lines=3)   # zone "circonstances"

# centres des cases à cocher
NATURE_BOXES = {
    "cas_fortuit": (86, 453), "renversement": (86, 472),
    "vandalisme": (86, 490), "collision": (86, 508),
    "bris_de_glace": (366, 453), "vol": (366, 472),
    "incendie": (366, 490), "autres": (366, 508),
}
PREMIERE_BOXES = {"oui": (117, 610), "non": (236, 610)}
TYPE_DECL_BOXES = {"intermediaire": (366, 584), "directe": (366, 610)}
YESNO_BOXES = {  # (oui, non)
    "conducteur_blesse": ((262, 765), (319, 765)),
    "autres_blesses":    ((651, 765), (707, 765)),
    "ivresse":           ((314, 795), (371, 795)),
    "vehicule_roulant":  ((785, 795), (842, 795)),
    "constat_amiable":   ((255, 873), (306, 873)),
    "constat_police":    ((266, 903), (317, 903)),
    "pv_police":         ((335, 933), (386, 933)),
    "recepisse":         ((426, 964), (477, 964)),
    "appel_assistance":  ((687, 860), (744, 860)),
    "appel_remorquage":  ((704, 934), (760, 934)),
}
BOX_HALF = 6
# zones du schéma "points de choc" (x0, y0, x1, y1)
ZONES = {
    "GAUCHE":  (722, 417, 822, 441),
    "DROITE":  (722, 483, 822, 507),
    "ARRIERE": (712, 441, 742, 483),
    "AVANT":   (800, 441, 832, 483),
}

# =====================================================================================
# 2. DONNÉES (listes à enrichir librement)
# =====================================================================================
VILLES = ["Casablanca", "Rabat", "Salé", "Kénitra", "Tanger", "Fès", "Meknès", "Marrakech", "Agadir", "Oujda",
          "Témara", "Tétouan", "Mohammedia", "El Jadida", "Béni Mellal", "Nador", "Settat", "Khouribga", "Safi"]
VOIES = ["Av. Hassan II", "Bd Mohammed V", "Av. Mohammed VI", "Rue Allal Ben Abdellah", "Av. des FAR",
         "Bd Zerktouni", "Rue Ibn Sina", "Bd Anfa", "Route de Rabat", "Av. Al Massira", "Rue Oqba",
         "Bd Al Qods", "Av. Moulay Youssef", "Route N1", "Rue de Fès", "Bd Abdelmoumen", "Av. Hay Riad",
         "Carrefour Bab Doukkala", "Rond-point Al Wifaq", "Autoroute A1"]
ASSISTEURS = ["Wafa Assistance", "Saham Assistance", "AXA Assistance", "Atlanta Assistance", "Dépanneur privé", "Mondial Assistance"]

NATURES = ["cas_fortuit", "renversement", "vandalisme", "collision", "bris_de_glace", "vol", "incendie", "autres"]
NATURE_W = [12, 5, 8, 36, 15, 8, 5, 11]

CHOC_FR = {"AVANT": "à l'avant", "ARRIERE": "à l'arrière", "GAUCHE": "sur le côté gauche", "DROITE": "sur le côté droit"}
ORDRE_ZONES = ["GAUCHE", "AVANT", "DROITE", "ARRIERE"]

# Modèles de circonstances. Chaque texte déclare ce qu'il IMPLIQUE pour le reste du formulaire :
#   z        : zone(s) de choc imposée(s) (une des listes proposées)
#   amiable  : le texte dit qu'un constat a été rempli
#   police   : le texte dit que la police a été saisie
#   indemne  : personne n'a pu être blessé / le véhicule était à l'arrêt
#   heures   : heures compatibles avec le récit
#   autoroute: le lieu doit être une autoroute
def C(texte, **contraintes):
    return dict(texte=texte, **contraintes)

AV, AR, COTE = [["AVANT"]], [["ARRIERE"]], [["GAUCHE"], ["DROITE"]]
NUIT = [22, 23, 0, 1, 2, 3, 4, 5]

CIRC = {
    "collision": [
        C("Je roulais normalement sur {voie} lorsque le véhicule devant moi a freiné brusquement. Je n'ai pas pu l'éviter et l'ai percuté, dégâts {choc}.", z=AV),
        C("Un véhicule a grillé le feu rouge au carrefour et a heurté mon véhicule {choc}. Le tiers a reconnu sa faute et nous avons rempli un constat.", amiable=True, indemne=True),
        C("En voulant me garer, un autre véhicule m'a percuté {choc}. Le conducteur a reconnu les faits sur place."),
        C("Le tiers a changé de voie sans mettre son clignotant et a touché mon véhicule {choc}. Accrochage sans gravité.", z=COTE, indemne=True),
        C("Accrochage à un rond-point : l'autre conducteur n'a pas respecté la priorité. Mon véhicule est endommagé {choc}."),
        C("Arrêté à un feu rouge, mon véhicule a été heurté par l'arrière par un autre véhicule. Dégâts matériels {choc}.", z=AR),
    ],
    "cas_fortuit": [
        C("En roulant sur {voie}, j'ai perdu le contrôle à cause de la chaussée glissante et j'ai heurté le trottoir, dégâts {choc}."),
        C("Pendant le stationnement, une branche d'arbre est tombée sur mon véhicule. Dommages {choc}.", indemne=True),
        C("Un nid de poule m'a fait perdre le contrôle et la voiture a heurté un mur. Dommages {choc}."),
        C("Un animal a traversé brusquement la route. Je l'ai évité mais j'ai percuté un poteau, dégâts {choc}.", z=AV),
    ],
    "renversement": [
        C("En raison d'une route mouillée, mon véhicule a dérapé puis s'est renversé sur le côté."),
        C("Perte de contrôle dans un virage, le véhicule a fait un tonneau et s'est immobilisé sur le toit."),
        C("Pour éviter un piéton, j'ai donné un coup de volant et la voiture s'est renversée dans le fossé."),
    ],
    "vandalisme": [
        C("Mon véhicule était garé devant mon domicile. Le matin, j'ai constaté des rayures et un rétroviseur arraché, côté endommagé : {choc_court}.", z=COTE, indemne=True),
        C("J'ai retrouvé mon véhicule avec la carrosserie abîmée {choc} par des inconnus durant la nuit.", indemne=True),
        C("Des individus ont endommagé la portière et les vitres de mon véhicule pendant la nuit, dégâts {choc}.", z=COTE, indemne=True),
    ],
    "bris_de_glace": [
        C("Un gravillon projeté par un camion a fissuré mon pare-brise pendant que je roulais sur l'autoroute.", z=AV, indemne=True, autoroute=True),
        C("La lunette arrière s'est brisée subitement alors que le véhicule était en stationnement.", z=AR, indemne=True),
        C("Le pare-brise a été cassé par un jet de pierre sur la route.", z=AV, indemne=True),
    ],
    "vol": [
        C("Le véhicule a été volé durant la nuit devant mon domicile. J'ai déposé plainte au commissariat.", police=True, indemne=True, heures=NUIT),
        C("Vol de la voiture sur le parking du centre commercial entre 14h et 17h. Plainte déposée à la police.", police=True, indemne=True, heures=[14, 15, 16]),
        C("À mon retour au parking, le véhicule n'était plus là. J'ai immédiatement alerté la police.", police=True, indemne=True),
    ],
    "incendie": [
        C("Un incendie s'est déclaré dans le compartiment moteur alors que je roulais. J'ai pu quitter le véhicule à temps.", z=AV),
        C("Le véhicule a pris feu pendant le stationnement, suite à un court-circuit probable.", indemne=True),
        C("Incendie suspecté d'origine criminelle durant la nuit. Les pompiers sont intervenus rapidement.", indemne=True, heures=NUIT),
    ],
    "autres": [
        C("En marche arrière, j'ai heurté un poteau, dégâts {choc}.", z=AR, indemne=True),
        C("Un objet tombé d'un camion devant moi a endommagé mon véhicule {choc}.", z=AV),
        C("Dommages causés par une grosse pierre sur la route {choc}."),
        C("Mon véhicule a été endommagé par la chute d'un panneau pendant une forte tempête."),
    ],
}

# =====================================================================================
# 3. LECTURE DU CSV + GÉNÉRATION DES DONNÉES
# =====================================================================================
ACC_MIN, ACC_MAX = date(2024, 1, 1), date(2026, 12, 5)     # période des accidents

# clé interne -> nom de colonne du CSV
COLONNES = {
    "nom": "nom",
    "prenom": "prenom",
    "num_police": "N de la police",
    "immatriculation": "immatriculation de vehicule",
    "marque": "marque de vehicule",
    "tel_assure": "n de telephone de l assure",
    "date_mise_circulation": "date de mise en circulation",
}
FORMATS_DATE = ["%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%d/%m/%y", "%Y-%m-%d"]

def _norm(s):
    """'N° de l'assuré' -> 'n de l assure' (tolère accents, casse, ponctuation)."""
    s = unicodedata.normalize("NFKD", s.replace("°", " ")).encode("ascii", "ignore").decode()
    return " ".join(re.sub(r"[^a-z0-9]+", " ", s.lower()).split())

def parse_date(s):
    for f in FORMATS_DATE:
        try:
            return datetime.strptime(s, f).date(), f
        except ValueError:
            pass
    return None, None

def lire_assures(chemin):
    """Lit le CSV des assurés (UTF-8, séparateur ',' ';' ou tabulation)."""
    try:
        contenu = Path(chemin).read_text(encoding="utf-8-sig")
    except UnicodeDecodeError:
        contenu = Path(chemin).read_text(encoding="cp1252")          # CSV enregistré par Excel
    lignes = contenu.splitlines()
    if not lignes:
        raise ValueError(f"{chemin} est vide")
    sep = max(",;\t", key=lignes[0].count)
    lecteur = csv.DictReader(lignes, delimiter=sep)
    entetes = {_norm(h): h for h in lecteur.fieldnames}
    manquantes = [c for c in COLONNES.values() if _norm(c) not in entetes]
    if manquantes:
        raise ValueError(f"Colonnes manquantes dans {chemin} : {manquantes}")

    assures, rejets = [], []
    for no, ligne in enumerate(lecteur, 2):
        a = {k: (ligne[entetes[_norm(c)]] or "").strip() for k, c in COLONNES.items()}
        d, _ = parse_date(a["date_mise_circulation"])
        vides = [k for k, v in a.items() if not v]
        if vides:
            rejets.append(f"ligne {no} : vide {vides}")
        elif d is None:
            rejets.append(f"ligne {no} : date illisible '{a['date_mise_circulation']}'")
        elif d >= ACC_MAX:
            rejets.append(f"ligne {no} : mise en circulation trop récente '{a['date_mise_circulation']}'")
        else:
            if re.fullmatch(r"[5-7]\d{8}", a["tel_assure"]):          # zéro initial perdu par Excel
                a["tel_assure"] = "0" + a["tel_assure"]
            assures.append(a)
    for m in rejets[:10]:
        print(f"[warn] CSV {m}")
    if rejets:
        print(f"[warn] {len(rejets)} ligne(s) du CSV ignorée(s)")
    if any(ord(ch) > 0x24F for a in assures for v in a.values() for ch in v if ch not in "’‘–—"):
        print("[warn] CSV : caractères non latins (ex. arabe) : les polices manuscrites ne les affichent pas")
    if not assures:
        raise ValueError(f"Aucune ligne exploitable dans {chemin}")
    return assures

def bern(rng, p):
    return rng.random() < p

def fmt_phone(digits, rng):
    s = rng.choice([" ", "", ".", " "])
    return s.join([digits[0:2], digits[2:4], digits[4:6], digits[6:8], digits[8:10]])

def new_phone(rng):
    return rng.choice(["06", "07"]) + "".join(rng.choice("0123456789") for _ in range(8))

def pick_zones(nat, modele, rng):
    if nat == "vol":
        return []
    if "z" in modele:
        return list(rng.choice(modele["z"]))
    if nat == "incendie":
        return rng.choices([["AVANT"], ["ARRIERE"], []], [.5, .1, .4])[0]
    k = {"collision": rng.choices([1, 2, 3], [.6, .33, .07])[0],
         "renversement": rng.choices([2, 3, 4], [.4, .4, .2])[0],
         "vandalisme": rng.choices([1, 2], [.6, .4])[0],
         "cas_fortuit": rng.choices([1, 2], [.65, .35])[0],
         "autres": rng.choices([1, 2], [.65, .35])[0]}[nat]
    pool = {"AVANT": .38, "ARRIERE": .27, "GAUCHE": .18, "DROITE": .17}; chosen = []
    for _ in range(k):
        z = rng.choices(list(pool), list(pool.values()))[0]
        chosen.append(z); pool.pop(z)
    return [z for z in ORDRE_ZONES if z in chosen]

def ecrire_circonstances(modele, zones, lieu):
    voie = next((v for p, v in [("Autoroute", "l'autoroute"), ("Av.", "l'avenue"), ("Bd", "le boulevard"),
                                ("Rue", "la rue")] if lieu.startswith(p)), "la route")
    choc = " et ".join(CHOC_FR[z] for z in zones)
    return modele["texte"].format(voie=voie, choc=choc, choc_court=choc.replace("à l'", "").replace("sur le côté ", ""))

def nom_assisteur(rng, remorquage=False):
    if remorquage:
        return rng.choices(["RMA Assistance", rng.choice(ASSISTEURS), "Dépanneur privé"], [.5, .25, .25])[0]
    return rng.choices(["RMA Assistance", rng.choice(ASSISTEURS), "Autre"], [.6, .3, .1])[0]

def make_record(rng, assure):
    """Déclaration COHÉRENTE (non frauduleuse). Retourne (record, meta)."""
    r = {}
    # ---------- assuré : depuis le CSV
    nom, prenom = assure["nom"], assure["prenom"]
    t = rng.random()
    r["nom_prenom"] = f"{nom.upper()} {prenom}" if t < .55 else (f"{prenom} {nom.upper()}" if t < .8 else f"{nom} {prenom}")
    for k in ("num_police", "immatriculation", "marque", "tel_assure", "date_mise_circulation"):
        r[k] = assure[k]
    mc, fmt = parse_date(assure["date_mise_circulation"])
    if fmt == "%Y-%m-%d":
        fmt = "%d/%m/%Y"
    # ---------- sinistre
    nat = rng.choices(NATURES, NATURE_W)[0]
    modele = rng.choice(CIRC[nat])
    # accident toujours postérieur à la mise en circulation
    debut = max(ACC_MIN, mc + timedelta(days=30))
    if debut > ACC_MAX:
        debut = mc + timedelta(days=1)
    acc_day = debut + timedelta(days=rng.randint(0, (ACC_MAX - debut).days))
    if "heures" in modele:
        hour = rng.choice(modele["heures"])
    else:
        hour = rng.choices(range(24), [1, 1, 1, 1, 1, 2, 3, 5, 7, 6, 5, 5, 6, 6, 5, 5, 6, 8, 8, 6, 4, 3, 2, 1])[0]
    minute = rng.randint(0, 59)
    ds = acc_day.strftime(fmt)
    r["date_heure_accident"] = rng.choices(
        [f"{ds} à {hour:02d}:{minute:02d}", f"{ds} {hour:02d}h{minute:02d}", f"{ds} - {hour:02d}:{minute:02d}", f"{ds} {hour:02d}:{minute:02d}"],
        [45, 25, 15, 15])[0]
    # ---------- conducteur (inchangé)
    r["tel_conducteur"] = r["tel_assure"] if bern(rng, .65) else fmt_phone(new_phone(rng), rng)
    r["num_permis"] = f"{rng.randint(1, 99):02d}/{rng.randint(100000, 999999)}"
    r["validite_permis"] = (acc_day + timedelta(days=rng.randint(200, 3300))).strftime(fmt)
    r["permis_expire"] = False
    # ---------- circonstances
    lieu = rng.choice(VOIES) + ", " + rng.choice(VILLES)
    if modele.get("autoroute"):
        lieu = rng.choice(["Autoroute A1", "Autoroute A3"]) + " km " + str(rng.randint(5, 220))
    elif bern(rng, .12) and not modele.get("indemne"):
        lieu = rng.choice(["Autoroute A1", "Autoroute A3", "Route N1", "Route N6"]) + " km " + str(rng.randint(5, 220))
    r["lieu_accident"] = lieu[:36]
    r["nature_sinistre"] = nat
    zones = pick_zones(nat, modele, rng)
    r["points_de_choc"] = zones
    r["circonstances"] = ecrire_circonstances(modele, zones, lieu)
    # ---------- intermédiaire
    r["premiere_declaration"] = "oui" if bern(rng, .85) else "non"
    r["type_declaration"] = rng.choices(["intermediaire", "directe"], [.6, .4])[0]
    # ---------- oui/non : toutes les combinaisons possibles SAUF les contradictoires
    P = lambda d: d.get(nat, d["_"])
    indemne = modele.get("indemne", False)
    roulant = nat != "vol" and bern(rng, P({"renversement": .2, "incendie": .05, "bris_de_glace": .95, "_": .75}))
    blesse = not indemne and bern(rng, P({"collision": .15, "renversement": .45, "incendie": .05, "_": .06}))
    autres_b = not indemne and bern(rng, P({"collision": .07, "_": .03}))
    ivresse = not indemne and bern(rng, .03)
    grave = blesse or autres_b or ivresse
    amiable = nat == "collision" and not grave and (modele.get("amiable", False) or bern(rng, .7))
    police = (modele.get("police", False) or grave or
              bern(rng, P({"collision": .2, "renversement": .5, "incendie": .3, "vandalisme": .4, "_": .08})))
    pv = police and bern(rng, .95 if nat == "vol" else .8)
    rec = police and bern(rng, P({"vol": .85, "vandalisme": .6, "_": .35}))
    remorq = not roulant and nat != "vol" and bern(rng, .85)
    assist = bern(rng, .9 if remorq else (.5 if not roulant else .12))
    yn = dict(conducteur_blesse=blesse, autres_blesses=autres_b, ivresse=ivresse, vehicule_roulant=roulant,
              constat_amiable=amiable, constat_police=police, pv_police=pv, recepisse=rec,
              appel_assistance=assist, appel_remorquage=remorq)
    for k, v in yn.items():
        r[k] = "oui" if v else "non"
    r["assistance_precision"] = nom_assisteur(rng) if assist else ""
    r["remorquage_precision"] = nom_assisteur(rng, True) if remorq else ""
    return r, dict(modele=modele, mc=mc, acc=acc_day, fmt=fmt, lieu=lieu)

# =====================================================================================
# 3 bis. INJECTION DE CONTRADICTIONS (= fraude)
# =====================================================================================
# natures dont les récits sont clairement incompatibles entre eux
NATURES_NETTES = ["collision", "renversement", "vandalisme", "bris_de_glace", "vol", "incendie"]

def contradictions_possibles(r, meta):
    m, nat = meta["modele"], r["nature_sinistre"]
    c = ["permis_expire", "accident_avant_circulation", "precision_sans_appel", "pv_sans_constat_police"]
    if nat in NATURES_NETTES:
        c.append("nature_vs_recit")
    if "z" in m or "{choc" in m["texte"]:
        c.append("choc_vs_recit")
    if m.get("police") or (m.get("amiable") and r["constat_amiable"] == "oui"):
        c.append("case_vs_recit")
    if nat != "collision":
        c.append("constat_amiable_sans_tiers")
    if nat == "vol":
        c.append("vol_mais_vehicule_present")
    else:
        c.append("roulant_mais_remorque")
    return c

def injecter(nom, r, meta, rng):
    m, acc, fmt = meta["modele"], meta["acc"], meta["fmt"]
    if nom == "permis_expire":
        r["validite_permis"] = (acc - timedelta(days=rng.randint(30, 700))).strftime(fmt)
        r["permis_expire"] = True
    elif nom == "accident_avant_circulation":
        nouveau = meta["mc"] - timedelta(days=rng.randint(30, 700))
        r["date_heure_accident"] = r["date_heure_accident"].replace(acc.strftime(fmt), nouveau.strftime(fmt))
        meta["acc"] = nouveau
        # le permis reste valide (ou expiré) par rapport à la nouvelle date
        delta = timedelta(days=rng.randint(30, 700)) * (-1) if r["permis_expire"] else timedelta(days=rng.randint(200, 3300))
        r["validite_permis"] = (nouveau + delta).strftime(fmt)
    elif nom == "precision_sans_appel":
        k = rng.choice(["assistance", "remorquage"])
        r[f"appel_{k}"] = "non"
        r[f"{k}_precision"] = nom_assisteur(rng, k == "remorquage")
    elif nom == "pv_sans_constat_police":
        r["constat_police"], r["pv_police"] = "non", "oui"
    elif nom == "nature_vs_recit":
        autre = rng.choice([n for n in NATURES_NETTES if n != r["nature_sinistre"]])
        modele = rng.choice(CIRC[autre])
        zones = r["points_de_choc"] or ["AVANT"]
        r["circonstances"] = ecrire_circonstances(modele, zones, meta["lieu"])
    elif nom == "choc_vs_recit":
        libres = [z for z in ORDRE_ZONES if z not in r["points_de_choc"]]
        if not libres:                                  # les 4 zones cochées : on n'en garde aucune
            r["points_de_choc"] = []
        else:
            r["points_de_choc"] = [rng.choice(libres)]
    elif nom == "case_vs_recit":
        if m.get("police"):
            r["constat_police"] = r["pv_police"] = r["recepisse"] = "non"
        else:
            r["constat_amiable"] = "non"
    elif nom == "constat_amiable_sans_tiers":
        r["constat_amiable"] = "oui"
    elif nom == "vol_mais_vehicule_present":
        r["vehicule_roulant"] = "oui"
    elif nom == "roulant_mais_remorque":
        r["vehicule_roulant"] = r["appel_remorquage"] = "oui"
        r["remorquage_precision"] = r["remorquage_precision"] or nom_assisteur(rng, True)

def ajouter_fraude(r, meta, rng):
    """Injecte 1 contradiction (75 %) ou 2 (25 %). Retourne leurs noms."""
    k = 2 if bern(rng, .25) else 1
    faites = []
    while len(faites) < k:
        # ces trois-là touchent au récit : une seule par déclaration
        recit = {"nature_vs_recit", "choc_vs_recit", "case_vs_recit"}
        # une seule case "remorquage" modifiée, sinon les deux injections s'annulent
        remorquage = {"precision_sans_appel", "roulant_mais_remorque"}
        dispo = [c for c in contradictions_possibles(r, meta) if c not in faites
                 and not any(c in g and g & set(faites) for g in (recit, remorquage))]
        nom = rng.choice(dispo)
        injecter(nom, r, meta, rng)
        faites.append(nom)
    return faites

# =====================================================================================
# 4. RENDU MANUSCRIT
# =====================================================================================
@lru_cache(maxsize=256)
def get_font(name, size):
    return ImageFont.truetype(str(FONT_DIR / name), int(size))

class Persona:
    """Un 'scripteur' : police, stylo, inclinaison... constants sur tout le formulaire."""
    def __init__(self, rng):
        self.font = rng.choice(list(FONTS))
        self.size_mult = rng.uniform(.9, 1.12)
        self.color = rng.choice([(18, 38, 140), (25, 45, 165), (10, 25, 100), (22, 22, 28), (35, 35, 45), (0, 70, 170)])
        self.slant = rng.uniform(-.1, .25)
        self.jit = rng.uniform(.4, 1.4)
        self.rot = rng.uniform(.5, 2.5)
        self.pen = rng.choice([0, 0, 1])
        self.mark = rng.choice(["x", "x", "tick", "scribble"])
        self.zone_mark = rng.choice(["hatch", "hatch", "scribble", "cross"])

def union(a, b):
    if a is None: return b
    if b is None: return a
    return (min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3]))

def render_word(word, font, P, rng):
    l, t, r, b = font.getbbox(word, anchor="ls")
    wpx, hpx = r - l, b - t
    pad = int(.12 * wpx) + 10
    tile = Image.new("RGBA", (wpx + 2 * pad, hpx + 2 * pad), (0, 0, 0, 0))
    ox, oy = pad - l, pad - t
    col = tuple(max(0, min(255, c + rng.randint(-8, 8))) for c in P.color) + (rng.randint(215, 255),)
    ImageDraw.Draw(tile).text((ox, oy), word, font=font, fill=col, anchor="ls")
    if abs(P.slant) > 1e-3:
        tile = tile.transform(tile.size, Image.AFFINE, (1, P.slant, -P.slant * oy, 0, 1, 0), resample=Image.BICUBIC)
    tile = tile.rotate(rng.gauss(0, P.rot), resample=Image.BICUBIC, center=(ox, oy))
    return tile, ox, oy

def write_text(ink, text, x, base_y, max_w, rng, P, S, size_scale=1.0):
    """Écrit `text` ; retourne (bbox, facteur d'ajustement). Coordonnées en échelle 1 -> S."""
    if not text:
        return None, 1.0
    size = max(6, round(FONTS[P.font] * P.size_mult * size_scale * S))
    font = get_font(P.font, size)
    words = text.split(" ")
    nat = lambda f: sum(f.getlength(w) for w in words) + f.getlength(" ") * 1.15 * (len(words) - 1)
    fit = 1.0
    if nat(font) > max_w * S:
        fit = max_w * S / nat(font)
        font = get_font(P.font, max(6, int(size * fit)))
    slope = rng.gauss(0, .008)
    cx, bbox = x * S, None
    for w in words:
        tile, ox, oy = render_word(w, font, P, rng)
        by = base_y * S + slope * (cx - x * S) + rng.gauss(0, P.jit * S)
        dest = (int(round(cx - ox)), int(round(by - oy)))
        ink.alpha_composite(tile, dest=(max(0, dest[0]), max(0, dest[1])), source=(max(0, -dest[0]), max(0, -dest[1])))
        bb = tile.getchannel("A").getbbox()
        if bb:
            bbox = union(bbox, (dest[0] + bb[0], dest[1] + bb[1], dest[0] + bb[2], dest[1] + bb[3]))
        cx += font.getlength(w) * rng.uniform(.98, 1.03) + font.getlength(" ") * rng.uniform(.9, 1.5)
    return bbox, fit

def wrap_lines(text, P, max_w, max_lines, S):
    scale = 1.0
    while True:
        font = get_font(P.font, max(6, round(FONTS[P.font] * P.size_mult * scale * S)))
        lines, cur = [], ""
        for w in text.split(" "):
            t = (cur + " " + w).strip()
            if font.getlength(t) <= max_w * S:
                cur = t
            else:
                lines.append(cur); cur = w
        lines.append(cur)
        if len(lines) <= max_lines or scale < .6:
            return lines, scale
        scale *= .93

def curvy(p0, p1, rng, n=4, wob=.6):
    pts = []
    dx, dy = p1[0] - p0[0], p1[1] - p0[1]
    L = math.hypot(dx, dy) or 1
    nx, ny = -dy / L, dx / L
    for i in range(n + 1):
        t = i / n
        o = rng.gauss(0, wob) if 0 < i < n else 0
        pts.append((p0[0] + dx * t + nx * o, p0[1] + dy * t + ny * o))
    return pts

def draw_strokes(ink, strokes, P, rng, S):
    d = ImageDraw.Draw(ink)
    col = P.color + (rng.randint(225, 255),)
    w = max(1, round(rng.uniform(1.3, 2.4) * S / 1.6))
    bbox = None
    for pts in strokes:
        d.line(pts, fill=col, width=w, joint="curve")
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        bbox = union(bbox, (min(xs) - w, min(ys) - w, max(xs) + w, max(ys) + w))
    return bbox

def draw_mark(ink, cx, cy, P, rng, S):
    """Croix / coche / gribouillis dans une case de centre (cx, cy) (échelle 1)."""
    s = rng.uniform(9, 15) * S
    cx, cy = (cx + rng.gauss(0, 1.1)) * S, (cy + rng.gauss(0, 1.1)) * S
    j = lambda: rng.gauss(0, .08 * s)
    if P.mark == "x":
        a, b = (cx - s / 2 + j(), cy - s / 2 + j()), (cx + s / 2 + j(), cy + s / 2 + j())
        c, d = (cx + s / 2 + j(), cy - s / 2 + j()), (cx - s / 2 + j(), cy + s / 2 + j())
        strokes = [curvy(a, b, rng, 3, .5 * S / 2), curvy(c, d, rng, 3, .5 * S / 2)]
    elif P.mark == "tick":
        p0, p1, p2 = (cx - .45 * s, cy + j()), (cx - .1 * s, cy + .45 * s), (cx + .6 * s, cy - .7 * s)
        strokes = [curvy(p0, p1, rng, 2, .4 * S / 2) + curvy(p1, p2, rng, 3, .4 * S / 2)[1:]]
    else:
        h, n, pts = s * .42, 5, []
        for i in range(n):
            y = cy - h + 2 * h * i / (n - 1)
            pts += [(cx - h + j(), y), (cx + h + j(), y + 1.2 * S * rng.choice([-1, 1]))] if i % 2 == 0 else \
                   [(cx + h + j(), y), (cx - h + j(), y)]
        strokes = [pts]
    return draw_strokes(ink, strokes, P, rng, S)

def draw_zone(ink, zone, P, rng, S):
    x0, y0, x1, y1 = [v * S for v in ZONES[zone]]
    tmp = Image.new("RGBA", ink.size, (0, 0, 0, 0))
    strokes = []
    if P.zone_mark == "hatch":
        sp, sh = rng.uniform(5, 8) * S, (y1 - y0) * rng.uniform(.6, 1.0)
        x = x0 - sh
        while x < x1:
            strokes.append(curvy((x, y1), (x + sh, y0), rng, 2, .4 * S / 2)); x += sp
    elif P.zone_mark == "scribble":
        n, pts = 7, []
        for i in range(n):
            y = y0 + (y1 - y0) * i / (n - 1)
            pts += [(x0 + rng.gauss(0, 1.5), y), (x1 + rng.gauss(0, 1.5), y)] if i % 2 == 0 else [(x1 + rng.gauss(0, 1.5), y), (x0 + rng.gauss(0, 1.5), y)]
        strokes.append(pts)
    else:
        strokes += [curvy((x0, y0), (x1, y1), rng, 4, .8 * S / 2), curvy((x1, y0), (x0, y1), rng, 4, .8 * S / 2)]
    draw_strokes(tmp, strokes, P, rng, S)
    box = tuple(int(v) for v in (x0, y0, x1, y1))
    ink.alpha_composite(tmp.crop(box), dest=box[:2])
    return box

# =====================================================================================
# 5. ASSEMBLAGE + AUGMENTATIONS
# =====================================================================================
@lru_cache(maxsize=4)
def load_template(S):
    im = Image.open(TEMPLATE).convert("RGB")
    return im if S == 1 else im.resize((im.width * S, im.height * S), Image.LANCZOS)

def fill_form(rec, rng, S):
    P = Persona(rng)
    tpl = load_template(S)
    ink = Image.new("RGBA", tpl.size, (0, 0, 0, 0))
    ann, warns = [], []
    # --- champs texte
    for key, (x, y, w) in TEXT_FIELDS.items():
        txt = rec.get(key, "")
        if not txt: continue
        bb, fit = write_text(ink, txt, x, y, w, rng, P, S, FIELD_SCALE.get(key, 1.0))
        if fit < .7: warns.append(f"{key}: texte comprimé x{fit:.2f}")
        ann.append(dict(field=key, kind="text", text=txt, bbox=bb))
    # --- circonstances (multi-lignes)
    lines, sc = wrap_lines(rec["circonstances"], P, CIRC_BOX["max_w"], CIRC_BOX["max_lines"], S)
    full = None
    for i, ln in enumerate(lines):
        bb, _ = write_text(ink, ln, CIRC_BOX["x"] + rng.uniform(0, 6), CIRC_BOX["y0"] + i * CIRC_BOX["dy"], CIRC_BOX["max_w"], rng, P, S, sc)
        ann.append(dict(field="circonstances", kind="text_line", text=ln, bbox=bb)); full = union(full, bb)
    ann.append(dict(field="circonstances", kind="text", text=rec["circonstances"], bbox=full))
    # --- cases à cocher
    def check_group(field, boxes, chosen):
        for opt, (cx, cy) in boxes.items():
            on = opt == chosen
            bb = (int((cx - BOX_HALF) * S), int((cy - BOX_HALF) * S), int((cx + BOX_HALF) * S), int((cy + BOX_HALF) * S))
            if on: bb = union(bb, draw_mark(ink, cx, cy, P, rng, S))
            ann.append(dict(field=field, kind="checkbox", option=opt, checked=on, bbox=bb))
    check_group("nature_sinistre", NATURE_BOXES, rec["nature_sinistre"])
    check_group("premiere_declaration", PREMIERE_BOXES, rec["premiere_declaration"])
    check_group("type_declaration", TYPE_DECL_BOXES, rec["type_declaration"])
    for f, (o, n) in YESNO_BOXES.items():
        check_group(f, {"oui": o, "non": n}, rec[f])
    # --- schéma points de choc
    for z in ZONES:
        on = z in rec["points_de_choc"]
        bb = tuple(int(v * S) for v in ZONES[z])
        if on: bb = union(bb, draw_zone(ink, z, P, rng, S))
        ann.append(dict(field="points_de_choc", kind="zone", option=z, checked=on, bbox=bb))
    # --- stylo : épaisseur + léger flou
    if P.pen:
        a = np.array(ink); a[..., 3] = cv2.dilate(a[..., 3], np.ones((2, 2), np.uint8)); ink = Image.fromarray(a)
    base = np.asarray(tpl, np.float32) / 255
    a = np.asarray(ink, np.float32) / 255
    if S > 1:
        a = cv2.GaussianBlur(a, (0, 0), .45 * S / 2)
    al, col = a[..., 3:4], a[..., :3]
    out = base * (1 - al) + base * col * al * 1.0 + 0
    out = np.clip(out * 255, 0, 255).astype(np.uint8)
    persona = dict(font=P.font, color=P.color, size_mult=round(P.size_mult, 2), mark=P.mark, zone_mark=P.zone_mark)
    return out, ann, persona, warns

def augment(img, ann, rng, mode, S):
    if mode == "none":
        return img, ann, {}
    h, w = img.shape[:2]
    photo = mode == "photo"
    ang = rng.uniform(-3, 3) if photo else rng.uniform(-1.3, 1.3)
    M = np.vstack([cv2.getRotationMatrix2D((w / 2, h / 2), ang, rng.uniform(.95, 1.0) if photo else rng.uniform(.98, 1.0)), [0, 0, 1]])
    M[0, 2] += rng.uniform(-8, 8) * S; M[1, 2] += rng.uniform(-8, 8) * S
    if photo:
        m = .025
        src = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
        dst = src + np.float32([[rng.uniform(-m, m) * w, rng.uniform(-m, m) * h] for _ in range(4)])
        M = cv2.getPerspectiveTransform(src, dst) @ M
    bg = rng.choice([(255, 255, 255), (238, 238, 238), (245, 243, 232), (60, 60, 60) if photo else (250, 250, 250)])
    out = cv2.warpPerspective(img, M, (w, h), flags=cv2.INTER_CUBIC, borderValue=bg).astype(np.float32)
    # éclairage inégal
    gx, gy = np.meshgrid(np.linspace(0, 1, w), np.linspace(0, 1, h))
    t = rng.uniform(0, 2 * math.pi)
    grad = 1 - (rng.uniform(.04, .22) if photo else rng.uniform(0, .08)) * (math.cos(t) * gx + math.sin(t) * gy + 1) / 2
    out *= grad[..., None]
    out = (out - 128) * rng.uniform(.85, 1.1) + 128 + rng.uniform(-12, 8)
    out += np.random.RandomState(rng.randint(0, 2**31)).normal(0, rng.uniform(1, 7 if photo else 4), out.shape)
    out = np.clip(out, 0, 255).astype(np.uint8)
    if rng.random() < (.7 if photo else .35):
        k = rng.choice([3, 5]) if S > 1 else 3
        out = cv2.GaussianBlur(out, (k, k), 0)
    q = rng.randint(35, 85) if photo else rng.randint(60, 95)
    out = cv2.imdecode(cv2.imencode(".jpg", out, [cv2.IMWRITE_JPEG_QUALITY, q])[1], cv2.IMREAD_COLOR)
    # transformation des boîtes
    for a in ann:
        x0, y0, x1, y1 = a["bbox"]
        pts = cv2.perspectiveTransform(np.float32([[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]]), M)[0]
        a["bbox"] = (max(0, pts[:, 0].min()), max(0, pts[:, 1].min()), min(w, pts[:, 0].max()), min(h, pts[:, 1].max()))
    return out, ann, dict(mode=mode, angle=round(ang, 2), jpeg_quality=q)

def gen_one(job):
    i, seed, out, S, aug, debug, assure, p_fraude = job
    rng = random.Random(seed * 1_000_003 + i)
    rec, meta = make_record(rng, assure)
    types_fraude = ajouter_fraude(rec, meta, rng) if bern(rng, p_fraude) else []
    img, ann, persona, warns = fill_form(rec, rng, S)
    mode = aug if aug != "mixed" else rng.choices(["none", "scan", "photo"], [.3, .5, .2])[0]
    img, ann, aug_info = augment(img, ann, rng, mode, S)
    for a in ann:
        a["bbox"] = [int(round(v)) for v in (a["bbox"][0], a["bbox"][1], a["bbox"][2] - a["bbox"][0], a["bbox"][3] - a["bbox"][1])]  # x, y, w, h
    name = f"img_{i:05d}"
    out = Path(out)
    # Keep the generated form visually identical, but store the declaration as a PDF.
    # The PDF contains the rendered form as a single full-page image, preserving the
    # handwriting, check marks, dimensions, and annotation coordinates.
    Image.fromarray(img).save(
        out / "images" / f"{name}.pdf",
        format="PDF",
        resolution=150.0,
    )
    label = dict(id=name, image=f"images/{name}.pdf", width=img.shape[1], height=img.shape[0], scale=S,
                 fraude=bool(types_fraude), types_fraude=types_fraude,
                 fields=rec, writer=persona, augmentation=aug_info, annotations=ann)
    (out / "labels" / f"{name}.json").write_text(json.dumps(label, ensure_ascii=False, indent=1, default=lambda o: list(o) if isinstance(o, tuple) else str(o)), encoding="utf-8")
    if debug:
        dbg = cv2.cvtColor(img, cv2.COLOR_RGB2BGR)
        for a in ann:
            x, y, w, h = a["bbox"]
            if a["kind"] in ("checkbox", "zone"):
                color = (0, 160, 0) if a["checked"] else (190, 190, 190)
            else:
                color = (0, 0, 220) if a["kind"] == "text" else (220, 120, 0)
            if a["kind"] == "text" and a["field"] == "circonstances": continue
            cv2.rectangle(dbg, (x, y), (x + w, y + h), color, 1)
        (out / "debug").mkdir(exist_ok=True)
        cv2.imwrite(str(out / "debug" / f"{name}.png"), dbg)
    return label, warns

def generer_dataset(n, p_fraude, csv_assures, out="dataset", seed=0, scale=2, augment_mode="mixed",
                    workers=None, debug=False):
    """Génère `n` déclarations, chacune frauduleuse avec la probabilité `p_fraude`.
    Écrit <out>/fraude.csv (image, fraude)."""
    if not 0 <= p_fraude <= 1:
        raise ValueError("p_fraude doit être entre 0 et 1")
    assures = lire_assures(csv_assures)
    random.Random(seed).shuffle(assures)
    if n > len(assures):
        print(f"[info] {n} images pour {len(assures)} assurés : certains assurés seront réutilisés")
    out = Path(out); (out / "images").mkdir(parents=True, exist_ok=True); (out / "labels").mkdir(exist_ok=True)
    jobs = [(i + 1, seed, str(out), scale, augment_mode, debug, assures[i % len(assures)], p_fraude) for i in range(n)]
    nb_fraudes = 0
    with Pool(workers or os.cpu_count() or 1) as p, \
         open(out / "annotations.jsonl", "w", encoding="utf-8") as f, \
         open(out / "fraude.csv", "w", encoding="utf-8", newline="") as fc:
        writer = csv.DictWriter(fc, fieldnames=["image", "fraude"])
        writer.writeheader()
        for k, (label, warns) in enumerate(p.imap(gen_one, jobs, chunksize=4), 1):
            f.write(json.dumps(label, ensure_ascii=False, default=lambda o: list(o) if isinstance(o, tuple) else str(o)) + "\n")
            writer.writerow({"image": f"{label['id']}.pdf", "fraude": "oui" if label["fraude"] else "non"})
            nb_fraudes += label["fraude"]
            for w in warns: print(f"[warn] {label['id']}: {w}")
            if k % 50 == 0 or k == n: print(f"{k}/{n}")
    print(f"Terminé : {n} images, dont {nb_fraudes} frauduleuses -> {out / 'fraude.csv'}")

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", required=True, help="CSV des assurés")
    ap.add_argument("--n", type=int, default=10, help="nombre d'images")
    ap.add_argument("--p-fraude", type=float, default=0.2, help="probabilité qu'une image soit frauduleuse (0 à 1)")
    ap.add_argument("--out", default="dataset")
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--scale", type=int, default=2, help="1 = 982x1180, 2 = 1964x2360 (recommandé)")
    ap.add_argument("--augment", choices=["none", "scan", "photo", "mixed"], default="mixed")
    ap.add_argument("--workers", type=int, default=os.cpu_count() or 1)
    ap.add_argument("--debug", action="store_true", help="écrit aussi des images avec les boîtes englobantes")
    a = ap.parse_args()
    generer_dataset(a.n, a.p_fraude, a.csv, a.out, a.seed, a.scale, a.augment, a.workers, a.debug)

if __name__ == "__main__":
    main()
