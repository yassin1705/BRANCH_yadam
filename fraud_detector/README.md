# Détection de fraude sur les déclarations de sinistre auto

Analyse une claim (formulaire reçu en PDF ou image, plus photos des dégâts) et renvoie un score de fraude expliqué.

| Fichier | Rôle |
|---|---|
| `photo_info.py` | extrait la date et le lieu des métadonnées d'une photo |
| `fraud_detection.py` | analyse la claim et combine les critères en un score |

```
formulaire (PDF/image) -> extraction (étape externe) -> JSON ─┐
                                                              ├─> fraud_detection -> score + explications
photos ──> photo_info.py / recherche internet / modèle CV ────┘
```

`fraud_detection.py` ne lit pas le PDF du formulaire : il reçoit les champs déjà extraits en JSON.
Il n'utilise que la bibliothèque standard Python (`google-cloud-vision` seulement pour `recherche_google_vision`).

## Utilisation

> `PhotoInfo` et `extraire` sont des noms d'exemple : remplacez-les par ceux de `photo_info.py`.

```python
from photo_info import PhotoInfo
from fraud_detection import fraud_detection

detecteur = fraud_detection(extraire_metadonnees=PhotoInfo().extraire)
resultat = detecteur.analyser_claim("claim.json", photos=["photo1.jpg", "photo2.jpg"])
```

Formulaire seul : `detecteur.analyser(claim)` ou `python fraud_detection.py claim.json`.

## photo_info.py

**Entrée :** le chemin d'une image.

**Sortie :**

```json
{"date": "2025:02:18 11:05:00", "latitude": 34.68, "longitude": -1.91, "ville": "Oujda"}
```

| Clé | Format accepté par `fraud_detection` |
|---|---|
| `date` | `datetime`, format EXIF, ISO ou `JJ/MM/AAAA HH:MM` ; `None` si absente |
| `latitude`, `longitude` | degrés décimaux (nombres) ; `None` si absentes |
| `ville` | nom en caractères latins ; `None` si inconnue |

## fraud_detection.py

### Paramètres du constructeur

| Paramètre | Défaut | Rôle |
|---|---|---|
| `seuil` | 0.30 | score à partir duquel la fraude est suspectée |
| `extraire_metadonnees` | `None` | fonction de `photo_info.py` |
| `chercher_sur_internet` | `None` | recherche inversée d'une image |
| `detecter_dommages` | `None` | modèle CV |
| `delai_max_jours` | 7 | délai accepté entre accident et photo |
| `ecart_max_heures` | 24 | écart accepté entre les photos |
| `distance_max_km` | 5.0 | distance acceptée entre les photos |
| `confiance_min` | 0.5 | détections CV plus faibles ignorées |

Les trois fonctions reçoivent **le chemin d'une image**. Sans une fonction, son critère n'est pas évalué.

| Fonction | Retour attendu |
|---|---|
| `chercher_sur_internet` | `{"correspondance": "exacte" \| "partielle" \| None, "urls": [...]}` |
| `detecter_dommages` | `[{"type": "bris_de_glace", "zone": "AVANT" \| None, "confiance": 0.9}]` |

### Entrée de `analyser_claim(claim, photos=())`

- `claim` : dictionnaire, texte JSON ou chemin d'un fichier `.json`
- `photos` : liste des chemins des photos de la claim

Champs du JSON utilisés par l'analyse (les autres sont ignorés) :

| Champ | Valeur |
|---|---|
| `date_heure_accident` | ex. `"18-02-2025 - 10:37"` |
| `date_mise_circulation`, `validite_permis` | date, ex. `"20-08-2016"` |
| `lieu_accident` | ex. `"Route N, Oujda"` (la ville après la dernière virgule) |
| `nature_sinistre` | `cas_fortuit`, `renversement`, `vandalisme`, `collision`, `bris_de_glace`, `vol`, `incendie`, `autres` |
| `points_de_choc` | liste parmi `AVANT`, `ARRIERE`, `GAUCHE`, `DROITE` |
| `circonstances` | récit libre |
| `conducteur_blesse`, `autres_blesses`, `ivresse`, `vehicule_roulant` | `"oui"` / `"non"` |
| `constat_amiable`, `constat_police`, `pv_police`, `recepisse` | `"oui"` / `"non"` |
| `appel_assistance`, `appel_remorquage` | `"oui"` / `"non"` |
| `assistance_precision`, `remorquage_precision` | nom du prestataire ou `""` |

### Sortie

| Clé | Contenu |
|---|---|
| `score` | score final, de 0 à 1 |
| `niveau` | `aucun`, `faible` (< 0.5), `moyen` (< 0.75), `élevé` |
| `fraude_suspectee` | `true` si `score >= seuil` |
| `nombre_contradictions` | total |
| `occurrences` | nombre par type |
| `contradictions` | `type`, `detail`, `champs` (champs ou photos), `critere` ; `urls` pour internet |
| `alertes` | données absentes, illisibles ou douteuses, et échecs des fonctions (hors score) |
| `scores_par_critere` | score de chaque critère, `null` si non évalué |

`analyser()` renvoie les mêmes clés, sans `scores_par_critere` ni `critere`.

Exemple (extrait), avec une photo antérieure à l'accident :

```json
{
  "score": 0.939,
  "niveau": "élevé",
  "fraude_suspectee": true,
  "nombre_contradictions": 5,
  "contradictions": [
    {
      "type": "photo_avant_accident",
      "detail": "photo(s) prise(s) avant l'accident déclaré (18/02/2025 10:37)",
      "champs": ["photo2.jpg"],
      "critere": "metadonnees"
    }
  ],
  "scores_par_critere": {"formulaire": 0.82, "metadonnees": 0.902, "internet": null, "dommages": null}
}
```

## Règles et calcul du score

| Critère (importance) | Contradiction (poids) |
|---|---|
| `formulaire` (0.90) | `accident_avant_circulation` (.90), `vol_mais_vehicule_present` (.80), `nature_vs_recit` (.70), `permis_expire` (.60), `choc_vs_recit` (.55), `case_vs_recit` (.55), `blesses_ou_ivresse_sans_constat_police` (.50), `constat_amiable_sans_tiers` (.50), `pv_sans_constat_police` (.45), `constat_amiable_avec_blesses_ou_ivresse` (.40), `roulant_mais_remorque` (.40), `precision_sans_appel` (.35) |
| `metadonnees` (0.85) | `photo_avant_accident` (.85), `photos_dates_eloignees` (.35), `photo_lieu_different` (.35), `photos_lieux_differents` (.35), `photo_tardive` (.20) |
| `internet` (1.00) | `photo_trouvee_sur_internet` (.90), `photo_partiellement_sur_internet` (.50) |
| `dommages` (0.80) | `aucun_dommage_visible` (.65), `dommage_incompatible_nature` (.55), `dommage_zone_non_declaree` (.40) |

- Score d'un critère : `1 - Π(1 - poids)` sur ses contradictions.
- Score final : `1 - Π(1 - importance × score du critère)` sur les critères évalués.
- Les poids se règlent dans `POIDS` et `CRITERES`.

## Limites

- Les poids ne sont pas calibrés sur des cas réels : le score sert à prioriser une vérification humaine.
- L'analyse du récit repose sur des mots-clés.
- Les métadonnées sont souvent supprimées (WhatsApp, captures d'écran) : leur absence n'est pas pénalisée.
- Un score de 0 avec des critères non évalués ou des alertes ne garantit pas que la claim est saine.
