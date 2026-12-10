
import csv
import random
from datetime import date, timedelta

# ==============================
# DONNÉES DE BASE
# ==============================

PRENOMS_M = ["Youssef", "Mohamed", "Ahmed", "Omar", "Hamza", "Mehdi", "Karim", "Rachid", "Said", "Anas",
             "Amine", "Khalid", "Hicham", "Abdelilah", "Reda", "Ayoub", "Tarik", "Nabil", "Soufiane", "Bilal",
             "Driss", "Hassan", "Mustapha", "Zakaria", "Imad", "Yassine", "Adil", "Walid", "Fouad", "Jamal"]

PRENOMS_F = ["Fatima", "Khadija", "Samira", "Nadia", "Salma", "Imane", "Meryem", "Hind", "Zineb", "Sanae",
             "Houda", "Ghita", "Laila", "Amal", "Safae", "Soukaina", "Najat", "Rajae", "Loubna", "Siham"]

NOMS = ["Bennani", "Alaoui", "El Idrissi", "Tazi", "Berrada", "Fassi", "Lahlou", "Benjelloun", "Chraibi", "Amrani",
        "Benkirane", "El Amrani", "Bouzid", "Hajji", "Ouazzani", "Skalli", "Zouaoui", "Ait Taleb", "Mansouri", "Rahmouni",
        "El Fassi", "Naciri", "Saidi", "Kabbaj", "Daoudi", "Belhaj", "Cherkaoui", "Slaoui", "Bakkali", "Lamrani",
        "Haddad", "Ziani", "Moussaoui", "Bouazza", "Jebli", "El Khatib", "Ghazali", "Tahiri", "Idrissi", "Barakat"]

MARQUES = {
    "Dacia": (22, ["Logan", "Sandero", "Duster"]),
    "Renault": (14, ["Clio", "Megane", "Kangoo"]),
    "Peugeot": (12, ["208", "301", "308"]),
    "Hyundai": (9, ["i10", "Accent", "Tucson"]),
    "Kia": (5, ["Picanto", "Rio"]),
    "Toyota": (6, ["Yaris", "Corolla"]),
    "Volkswagen": (5, ["Golf", "Polo"]),
    "Citroën": (5, ["C3", "Berlingo"]),
    "Fiat": (4, ["Punto", "Tipo"]),
    "Ford": (3, ["Fiesta", "Focus"]),
    "Opel": (3, ["Corsa", "Astra"]),
    "Mercedes": (3, ["Classe C"]),
    "BMW": (2, ["Série 3"]),
    "Audi": (2, ["A3", "A4"]),
    "Skoda": (2, ["Octavia"]),
    "Nissan": (2, ["Qashqai"]),
    "Suzuki": (1, ["Swift"]),
    "Seat": (1, ["Ibiza"]),
    "Chevrolet": (1, ["Aveo"]),
}

# ==============================
# CONFIGURATION
# ==============================

NOMBRE_LIGNES = 1000
NOM_FICHIER = "base_assurance.csv"

CHAMPS = [
    "nom",
    "prenom",
    "N de la police",
    "immatriculation de vehicule",
    "marque de vehicule",
    "n de telephone de l assure",
    "date de mise en circulation"
]

# ==============================
# GÉNÉRATEURS
# ==============================

def generer_telephone():
    # Numéros marocains fictifs
    prefixe = random.choice(["06", "07"])
    return prefixe + "".join(str(random.randint(0, 9)) for _ in range(8))


def generer_immatriculation():
    # Format fictif marocain : numéro - lettre - code
    numero = random.randint(10000, 99999)
    lettre = random.choice("ABCDEFGHIJKLMNOPQRSTUVWXYZ")
    code = random.randint(1, 99)
    return f"{numero}-{lettre}-{code}"


def generer_date_circulation():
    debut = date(2000, 1, 1)
    fin = date.today()

    jours = (fin - debut).days
    date_aleatoire = debut + timedelta(days=random.randint(0, jours))

    return date_aleatoire.strftime("%Y-%m-%d")


def generer_marque_modele():
    marques = list(MARQUES.keys())
    poids = [MARQUES[m][0] for m in marques]

    marque = random.choices(marques, weights=poids, k=1)[0]
    modele = random.choice(MARQUES[marque][1])

    return marque, modele


def generer_personne():
    if random.random() < 0.5:
        prenom = random.choice(PRENOMS_M)
    else:
        prenom = random.choice(PRENOMS_F)

    nom = random.choice(NOMS)

    return nom, prenom


# ==============================
# GÉNÉRATION DE LA BASE CSV
# ==============================

def generer_base():
    with open(NOM_FICHIER, "w", newline="", encoding="utf-8-sig") as fichier:

        writer = csv.DictWriter(fichier, fieldnames=CHAMPS)
        writer.writeheader()

        polices = set()
        immatriculations = set()

        for _ in range(NOMBRE_LIGNES):

            nom, prenom = generer_personne()

            # Numéro de police unique
            police = f"POL-{random.randint(10000000, 99999999)}"
            while police in polices:
                police = f"POL-{random.randint(10000000, 99999999)}"
            polices.add(police)

            # Immatriculation unique
            immatriculation = generer_immatriculation()
            while immatriculation in immatriculations:
                immatriculation = generer_immatriculation()
            immatriculations.add(immatriculation)

            marque, modele = generer_marque_modele()

            writer.writerow({
                "nom": nom,
                "prenom": prenom,
                "N de la police": police,
                "immatriculation de vehicule": immatriculation,
                "marque de vehicule": f"{marque} {modele}",
                "n de telephone de l assure": generer_telephone(),
                "date de mise en circulation": generer_date_circulation()
            })

    print(f"Base générée : {NOM_FICHIER}")
    print(f"Nombre d'assurés : {NOMBRE_LIGNES}")


if __name__ == "__main__":
    generer_base()
