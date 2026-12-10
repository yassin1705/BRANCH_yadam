#!/usr/bin/env python3
"""
Analyse de fraude d'une déclaration de sinistre auto.

Critères : cohérence du formulaire, métadonnées des photos, photos trouvées sur internet, dommages (modèle CV).

    detecteur = fraud_detection(
        extraire_metadonnees=ma_fonction_meta,    # image -> {"date", "latitude", "longitude", "ville"}
        chercher_sur_internet=ma_recherche,       # image -> {"correspondance": "exacte"|"partielle"|None, "urls": [...]}
        detecter_dommages=mon_modele_cv,          # image -> [{"type": str, "zone": "AVANT"|...|None, "confiance": 0..1}]
    )
    resultat = detecteur.analyser_claim(claim, photos=["p1.jpg", "p2.jpg"])

    detecteur.analyser(claim)                     # formulaire seul

Chaque fonction est facultative : sans elle, le critère est marqué "non évalué".
"""
import json, math, re, sys, unicodedata
from collections import Counter
from datetime import date, datetime
from difflib import SequenceMatcher
from pathlib import Path


class fraud_detection:
    # poids de chaque occurrence (0 à 1) : à ajuster selon votre expérience métier
    POIDS = {
        "accident_avant_circulation": .90,
        "vol_mais_vehicule_present": .80,
        "nature_vs_recit": .70,
        "permis_expire": .60,
        "choc_vs_recit": .55,
        "case_vs_recit": .55,
        "blesses_ou_ivresse_sans_constat_police": .50,
        "constat_amiable_sans_tiers": .50,
        "pv_sans_constat_police": .45,
        "constat_amiable_avec_blesses_ou_ivresse": .40,
        "roulant_mais_remorque": .40,
        "precision_sans_appel": .35,
        # métadonnées des photos
        "photo_avant_accident": .85,
        "photos_dates_eloignees": .35,
        "photo_lieu_different": .35,
        "photos_lieux_differents": .35,
        "photo_tardive": .20,
        # internet
        "photo_trouvee_sur_internet": .90,
        "photo_partiellement_sur_internet": .50,
        # dommages (modèle CV)
        "aucun_dommage_visible": .65,
        "dommage_incompatible_nature": .55,
        "dommage_zone_non_declaree": .40,
    }
    # importance de chaque critère dans le score final (0 à 1)
    CRITERES = {"formulaire": .90, "metadonnees": .85, "internet": 1.0, "dommages": .80}
    # villes voisines considérées comme le même lieu
    VILLES_VOISINES = [{"rabat", "sale", "temara"}, {"casablanca", "mohammedia"}]
    # types de dommage attendus du modèle CV selon la nature déclarée (adapter à ses classes)
    DOMMAGES_ATTENDUS = {"bris_de_glace": {"bris_de_glace", "pare_brise", "vitre"}, "incendie": {"incendie", "brulure"}}
    NATURES = ["cas_fortuit", "renversement", "vandalisme", "collision", "bris_de_glace", "vol", "incendie", "autres"]
    ZONES = {"AVANT", "ARRIERE", "GAUCHE", "DROITE"}
    OUI_NON = ["conducteur_blesse", "autres_blesses", "ivresse", "vehicule_roulant", "constat_amiable",
               "constat_police", "pv_police", "recepisse", "appel_assistance", "appel_remorquage"]

    # indices de la nature du sinistre dans le récit (texte sans accents, en minuscules).
    # "cas_fortuit" et "autres" sont trop vagues pour être déduits du texte.
    INDICES_NATURE = {
        "vol": r"\b(a ete vole|vol de la|vehicule n etait plus la)",
        "incendie": r"\b(incendie|pris feu|pompiers)",
        "bris_de_glace": r"(fissure mon pare brise|pare brise a ete casse|lunette arriere s est brisee)",
        "renversement": r"(renverse|tonneau|sur le toit)",
        "vandalisme": r"(rayures|des inconnus|des individus)",
        "collision": r"(autre vehicule|le tiers|autre conducteur|vehicule devant moi|un vehicule a grille)",
    }
    # zones de choc citées dans le récit
    INDICES_ZONE = {
        "AVANT": r"(a l avant\b|pare brise|compartiment moteur|endommage (\w+ et )?avant\b)",
        "ARRIERE": r"(a l arriere\b|par l arriere\b|lunette arriere|endommage (\w+ et )?arriere\b)",
        "GAUCHE": r"(cote gauche|endommage (\w+ et )?gauche\b)",
        "DROITE": r"(cote droite?\b|endommage (\w+ et )?droite?\b)",
    }
    INDICE_POLICE = r"(plainte|commissariat|alerte la police)"
    INDICE_CONSTAT = r"(rempli un constat|constat amiable (a ete )?(rempli|signe))"

    def __init__(self, seuil=0.30, extraire_metadonnees=None, chercher_sur_internet=None, detecter_dommages=None,
                 delai_max_jours=7, ecart_max_heures=24, distance_max_km=5.0, confiance_min=0.5):
        self.seuil = seuil          # score à partir duquel la fraude est suspectée
        self.extraire_metadonnees = extraire_metadonnees
        self.chercher_sur_internet = chercher_sur_internet
        self.detecter_dommages = detecter_dommages
        self.delai_max_jours = delai_max_jours      # entre l'accident et la prise des photos
        self.ecart_max_heures = ecart_max_heures    # entre les photos d'une même claim
        self.distance_max_km = distance_max_km      # entre les photos d'une même claim
        self.confiance_min = confiance_min          # détections CV plus faibles ignorées

    # ------------------------------------------------------------------ outils
    @staticmethod
    def _norm(texte):
        t = unicodedata.normalize("NFKD", str(texte or "")).encode("ascii", "ignore").decode().lower()
        return " ".join(re.sub(r"[^a-z0-9]+", " ", t).split())

    @staticmethod
    def _date(valeur):
        """Première date trouvée : JJ/MM/AAAA, JJ-MM-AA, JJ.MM.AAAA ou AAAA-MM-JJ."""
        s = str(valeur or "")
        m = re.search(r"(\d{4})-(\d{1,2})-(\d{1,2})", s)
        if m:
            a, mois, j = map(int, m.groups())
        else:
            m = re.search(r"(?<!\d)(\d{1,2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{4}|\d{2})(?!\d)", s)
            if not m:
                return None
            j, mois, a = map(int, m.groups())
            a += 2000 if a < 100 else 0
        try:
            return date(a, mois, j)
        except ValueError:
            return None

    @staticmethod
    def _charger(claim):
        if isinstance(claim, dict):
            donnees = claim
        else:
            texte = str(claim).strip()
            if not texte.startswith("{"):
                texte = Path(texte).read_text(encoding="utf-8-sig")
            donnees = json.loads(texte)
        return donnees.get("fields", donnees)      # accepte aussi les labels du générateur

    # ------------------------------------------------------------------ analyse
    def analyser(self, claim):
        d = self._charger(claim)
        contradictions, alertes = [], []

        def contradiction(type_, detail, champs):
            contradictions.append(dict(type=type_, detail=detail, champs=champs))

        # --- cases oui/non : None si absente ou illisible (aucune règle ne s'applique alors)
        c = {}
        for k in self.OUI_NON:
            v = d.get(k)
            v = {True: "oui", False: "non"}[v] if isinstance(v, bool) else self._norm(v)
            c[k] = {"oui": True, "non": False}.get(v)
            if c[k] is None:
                alertes.append(f"{k} : valeur absente ou illisible")

        nature = self._norm(d.get("nature_sinistre")).replace(" ", "_")
        if nature not in self.NATURES:
            alertes.append("nature_sinistre : absente ou inconnue")
            nature = None
        zones = {self._norm(z).upper() for z in (d.get("points_de_choc") or [])} & self.ZONES

        # --- dates
        acc = self._date(d.get("date_heure_accident"))
        circulation = self._date(d.get("date_mise_circulation"))
        permis = self._date(d.get("validite_permis"))
        for nom, v in [("date_heure_accident", acc), ("date_mise_circulation", circulation), ("validite_permis", permis)]:
            if v is None:
                alertes.append(f"{nom} : date absente ou illisible")
        if acc and circulation and acc < circulation:
            contradiction("accident_avant_circulation", f"accident le {acc:%d/%m/%Y}, mise en circulation le {circulation:%d/%m/%Y}",
                          ["date_heure_accident", "date_mise_circulation"])
        if acc and permis and permis < acc:        # le champ "permis_expire" reçu est ignoré : on recalcule
            contradiction("permis_expire", f"permis valable jusqu'au {permis:%d/%m/%Y}, accident le {acc:%d/%m/%Y}",
                          ["validite_permis", "date_heure_accident"])

        # --- police / constat
        graves = [k for k in ("conducteur_blesse", "autres_blesses", "ivresse") if c[k]]
        if c["constat_police"] is False:
            for k in ("pv_police", "recepisse"):
                if c[k]:
                    contradiction("pv_sans_constat_police", f"{k} = oui mais constat_police = non", [k, "constat_police"])
            if graves:
                contradiction("blesses_ou_ivresse_sans_constat_police", f"{', '.join(graves)} = oui sans constat de police",
                              graves + ["constat_police"])
        if c["constat_amiable"]:
            if nature and nature != "collision":
                contradiction("constat_amiable_sans_tiers", f"constat amiable pour un sinistre '{nature}'",
                              ["constat_amiable", "nature_sinistre"])
            if graves:
                contradiction("constat_amiable_avec_blesses_ou_ivresse", f"constat amiable avec {', '.join(graves)} = oui",
                              ["constat_amiable"] + graves)

        # --- véhicule
        if nature == "vol":
            presents = [k for k in ("vehicule_roulant", "appel_remorquage") if c[k]]
            if presents or zones:
                contradiction("vol_mais_vehicule_present", "véhicule déclaré volé mais roulant, remorqué ou avec points de choc",
                              ["nature_sinistre"] + presents + (["points_de_choc"] if zones else []))
        elif c["vehicule_roulant"] and c["appel_remorquage"]:
            contradiction("roulant_mais_remorque", "véhicule roulant mais remorquage demandé",
                          ["vehicule_roulant", "appel_remorquage"])

        # --- assistance / remorquage
        for k in ("assistance", "remorquage"):
            precision = self._norm(d.get(f"{k}_precision"))
            if precision in ("oui", "non"):
                alertes.append(f"{k}_precision : '{precision}' n'est pas un nom de prestataire (erreur d'extraction ?)")
            elif precision and c[f"appel_{k}"] is False:
                contradiction("precision_sans_appel", f"prestataire de {k} indiqué mais appel = non",
                              [f"{k}_precision", f"appel_{k}"])
            elif not precision and c[f"appel_{k}"]:
                alertes.append(f"{k}_precision : appel = oui sans prestataire indiqué")

        # --- récit
        recit = self._norm(d.get("circonstances"))
        if len(recit.split()) < 6 or "causes reelles et exactes" in recit:
            alertes.append("circonstances : récit absent ou titre du formulaire extrait à sa place")
        else:
            indices = [n for n, motif in self.INDICES_NATURE.items() if re.search(motif, recit)]
            if nature in self.INDICES_NATURE and indices and nature not in indices:
                contradiction("nature_vs_recit", f"case '{nature}' mais le récit évoque : {', '.join(indices)}",
                              ["nature_sinistre", "circonstances"])
            citees = {z for z, motif in self.INDICES_ZONE.items() if re.search(motif, recit)}
            if nature != "vol" and citees - zones:
                contradiction("choc_vs_recit", f"zone(s) citée(s) dans le récit mais non cochée(s) : {', '.join(sorted(citees - zones))}",
                              ["points_de_choc", "circonstances"])
            if c["constat_police"] is False and re.search(self.INDICE_POLICE, recit):
                contradiction("case_vs_recit", "le récit mentionne la police mais constat_police = non",
                              ["constat_police", "circonstances"])
            if c["constat_amiable"] is False and re.search(self.INDICE_CONSTAT, recit):
                contradiction("case_vs_recit", "le récit mentionne un constat mais constat_amiable = non",
                              ["constat_amiable", "circonstances"])

        return self._resultat(contradictions, alertes, self._score(contradictions))

    # ------------------------------------------------------------------ score
    def _score(self, contradictions):
        """Chaque contradiction augmente le score, sans dépasser 1."""
        reste = 1.0
        for x in contradictions:
            reste *= 1 - self.POIDS[x["type"]]
        return round(1 - reste, 3)

    def _resultat(self, contradictions, alertes, score):
        return dict(
            score=score,
            niveau="aucun" if not contradictions else "faible" if score < .5 else "moyen" if score < .75 else "élevé",
            fraude_suspectee=score >= self.seuil,
            nombre_contradictions=len(contradictions),
            occurrences=dict(Counter(x["type"] for x in contradictions)),
            contradictions=contradictions,
            alertes=alertes,          # problèmes de qualité des données : hors score
        )

    # ------------------------------------------------------------------ claim complète
    def analyser_claim(self, claim, photos=()):
        """Formulaire + photos des dégâts. Retourne le score final et le détail par critère."""
        d = self._charger(claim)
        photos = [str(p) for p in photos]
        formulaire = self.analyser(d)
        alertes = list(formulaire["alertes"])
        contradictions = [dict(x, critere="formulaire") for x in formulaire["contradictions"]]
        scores = {"formulaire": formulaire["score"]}
        if not photos:
            alertes.append("aucune photo fournie : seuls les champs du formulaire sont analysés")

        for critere, fonction, analyse in [("metadonnees", self.extraire_metadonnees, self._verifier_metadonnees),
                                           ("internet", self.chercher_sur_internet, self._verifier_internet),
                                           ("dommages", self.detecter_dommages, self._verifier_dommages)]:
            resultats = {}                                  # photo -> réponse de la fonction
            for photo in photos if fonction else []:
                try:
                    reponse = fonction(photo)
                    if reponse is None:
                        raise ValueError("aucune réponse")
                    resultats[photo] = reponse
                except Exception as e:                      # une photo en échec ne bloque pas la claim
                    alertes.append(f"{critere} : échec sur {Path(photo).name} ({e})")
            trouvees, evalue = analyse(d, resultats, alertes) if resultats else ([], False)
            scores[critere] = self._score(trouvees) if evalue else None      # None = non évalué
            contradictions += [dict(x, critere=critere) for x in trouvees]

        reste = 1.0
        for critere, score in scores.items():
            if score is not None:
                reste *= 1 - self.CRITERES[critere] * score
        resultat = self._resultat(contradictions, alertes, round(1 - reste, 3))
        resultat["scores_par_critere"] = scores
        return resultat

    # ------------------------------------------------------------------ métadonnées
    @classmethod
    def _date_heure(cls, valeur):
        """datetime, '2025:02:18 10:37:00' (EXIF), ISO ou JJ/MM/AAAA HH:MM. Retourne (datetime, heure connue)."""
        if isinstance(valeur, datetime):
            return valeur.replace(tzinfo=None), True
        s = re.sub(r"^(\d{4}):(\d{2}):(\d{2})", r"\1-\2-\3", str(valeur or "").strip())
        jour = cls._date(s)
        if not jour:
            return None, False
        h = re.search(r"(?<!\d)([01]?\d|2[0-3])\s*[:h]\s*([0-5]\d)", s)
        return datetime(jour.year, jour.month, jour.day, *(map(int, h.groups()) if h else (0, 0))), bool(h)

    @staticmethod
    def _distance_km(a, b):
        la1, lo1, la2, lo2 = map(math.radians, (*a, *b))
        h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
        return 12742 * math.asin(math.sqrt(h))

    def _meme_ville(self, ville, lieu):
        """None si le lieu déclaré ne permet pas de comparer."""
        ville, lieu = self._norm(ville), str(lieu or "")
        # on compare à la partie après la dernière virgule : "Av. de Fès, Rabat" -> Rabat
        declaree = self._norm(lieu.split(",")[-1])
        if not ville or not declaree or re.search(r"\b(km|autoroute|route)\b", declaree):
            return None
        if f" {ville} " in f" {declaree} " or SequenceMatcher(None, ville, declaree).ratio() >= .8:
            return True
        return any(ville in g and declaree in g for g in self.VILLES_VOISINES)

    def _verifier_metadonnees(self, d, resultats, alertes):
        accident, heure_connue = self._date_heure(d.get("date_heure_accident"))
        dates, positions, avant, tard, ailleurs = {}, {}, [], [], []
        evalue = False
        for photo, m in resultats.items():
            nom = Path(photo).name
            quand, h = self._date_heure(m.get("date"))
            if quand:
                dates[nom] = quand
                if accident:
                    evalue = True
                    # à l'heure près seulement si les deux heures sont connues (marge : 1 h)
                    ecart = (quand - accident).total_seconds()
                    if (ecart < -3600) if (h and heure_connue) else (quand.date() < accident.date()):
                        avant.append(nom)
                    elif (quand.date() - accident.date()).days > self.delai_max_jours:
                        tard.append(nom)
            try:
                pos = (float(m.get("latitude")), float(m.get("longitude")))
                if pos != (0.0, 0.0):
                    positions[nom] = pos
            except (TypeError, ValueError):
                pass
            meme = self._meme_ville(m.get("ville"), d.get("lieu_accident"))
            if meme is not None:
                evalue = True
                if not meme:
                    ailleurs.append(f"{nom} ({m['ville']})")
            if not quand:
                alertes.append(f"metadonnees : pas de date dans {nom}")
            if not m.get("ville") and nom not in positions:
                alertes.append(f"metadonnees : pas de position dans {nom}")

        trouvees = []
        def ajouter(type_, detail, concernees):
            trouvees.append(dict(type=type_, detail=detail, champs=concernees))

        if avant:
            ajouter("photo_avant_accident", f"photo(s) prise(s) avant l'accident déclaré ({accident:%d/%m/%Y %H:%M})", avant)
        if tard:
            ajouter("photo_tardive", f"photo(s) prise(s) plus de {self.delai_max_jours} jours après l'accident", tard)
        if ailleurs:
            ajouter("photo_lieu_different", f"ville différente du lieu déclaré '{d.get('lieu_accident')}'", ailleurs)
        if len(dates) > 1:
            evalue = True
            premier, dernier = min(dates, key=dates.get), max(dates, key=dates.get)
            heures = (dates[dernier] - dates[premier]).total_seconds() / 3600
            if heures > self.ecart_max_heures:
                ajouter("photos_dates_eloignees", f"{heures:.0f} h d'écart entre les photos", [premier, dernier])
        if len(positions) > 1:
            evalue = True
            noms = list(positions)
            km, a, b = max((self._distance_km(positions[a], positions[b]), a, b)
                           for i, a in enumerate(noms) for b in noms[i + 1:])
            if km > self.distance_max_km:
                ajouter("photos_lieux_differents", f"{km:.1f} km entre deux photos", [a, b])
        return trouvees, evalue

    # ------------------------------------------------------------------ internet
    def _verifier_internet(self, d, resultats, alertes):
        trouvees = []
        for type_, niveau in [("photo_trouvee_sur_internet", "exacte"), ("photo_partiellement_sur_internet", "partielle")]:
            noms = [Path(p).name for p, r in resultats.items() if r.get("correspondance") == niveau]
            if noms:
                urls = [u for r in resultats.values() if r.get("correspondance") == niveau for u in r.get("urls", [])]
                trouvees.append(dict(type=type_, detail=f"correspondance {niveau} en ligne", champs=noms, urls=urls[:5]))
        return trouvees, True

    # ------------------------------------------------------------------ dommages
    def _verifier_dommages(self, d, resultats, alertes):
        nature = self._norm(d.get("nature_sinistre")).replace(" ", "_")
        if nature == "vol":
            alertes.append("dommages : non évalués pour un vol")
            return [], False
        detections = [x for liste in resultats.values() for x in liste if x.get("confiance", 1) >= self.confiance_min]
        if not detections:
            return [dict(type="aucun_dommage_visible", detail="le modèle ne détecte aucun dommage",
                         champs=[Path(p).name for p in resultats])], True
        trouvees = []
        types = {self._norm(x.get("type")).replace(" ", "_") for x in detections}
        attendus = self.DOMMAGES_ATTENDUS.get(nature)
        if attendus and not types & attendus:
            trouvees.append(dict(type="dommage_incompatible_nature",
                                 detail=f"nature '{nature}' mais dommages détectés : {', '.join(sorted(types))}",
                                 champs=["nature_sinistre"]))
        declarees = {self._norm(z).upper() for z in (d.get("points_de_choc") or [])}
        vues = {self._norm(x.get("zone")).upper() for x in detections} & self.ZONES
        if vues - declarees:
            trouvees.append(dict(type="dommage_zone_non_declaree",
                                 detail=f"dommage visible sur une zone non cochée : {', '.join(sorted(vues - declarees))}",
                                 champs=["points_de_choc"]))
        return trouvees, True


def recherche_google_vision(chemin):
    """Recherche inversée avec Google Cloud Vision (Web Detection).
    pip install google-cloud-vision ; variable GOOGLE_APPLICATION_CREDENTIALS requise."""
    from google.cloud import vision
    reponse = vision.ImageAnnotatorClient().web_detection(image=vision.Image(content=Path(chemin).read_bytes()))
    if reponse.error.message:
        raise RuntimeError(reponse.error.message)
    web = reponse.web_detection
    for niveau, images in [("exacte", web.full_matching_images), ("partielle", web.partial_matching_images)]:
        if images:
            return dict(correspondance=niveau, urls=[i.url for i in images[:5]])
    return dict(correspondance=None, urls=[])


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage : python fraud_detection.py claim.json   (formulaire seul)")
    print(json.dumps(fraud_detection().analyser(sys.argv[1]), ensure_ascii=False, indent=2))
