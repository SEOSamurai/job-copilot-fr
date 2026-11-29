# Mode : Tracker

Gestion du fichier de suivi des candidatures `data/tracker.tsv`.

## Format TSV

Colonnes séparées par des tabulations :

```
date	entreprise	poste	url	archetype	score	grade	statut	cv_pdf	lettre_pdf	notes
```

### Colonnes

| Colonne | Type | Description |
|---------|------|-------------|
| `date` | YYYY-MM-DD | Date d'évaluation |
| `entreprise` | texte | Nom de l'entreprise |
| `poste` | texte | Intitulé du poste |
| `url` | URL ou vide | Lien vers l'offre |
| `archetype` | texte | Archétype principal détecté |
| `score` | float | Score pondéré (1.0-5.0) |
| `grade` | A-F | Grade correspondant |
| `statut` | enum | Statut actuel (voir ci-dessous) |
| `cv_pdf` | chemin ou vide | Chemin relatif du CV PDF généré |
| `lettre_pdf` | chemin ou vide | Chemin relatif de la lettre PDF |
| `notes` | texte | Notes libres |

### Statuts

| Statut | Signification |
|--------|---------------|
| `évaluée` | Offre évaluée, rapport généré |
| `cv_généré` | CV personnalisé généré |
| `lettre_générée` | Lettre de motivation générée |
| `postulée` | Candidature envoyée |
| `entretien` | Entretien prévu ou passé |
| `relance` | Relance envoyée |
| `refus` | Réponse négative |
| `offre` | Offre reçue |
| `acceptée` | Offre acceptée |
| `abandonnée` | Candidature abandonnée |

## Commande `/job tracker`

Quand la personne tape `/job tracker`, afficher un tableau récapitulatif :

### Vue par défaut
Afficher les 20 dernières entrées, triées par date décroissante :

```
📊 Suivi des candidatures (X au total)

| Date | Entreprise | Poste | Score | Statut |
|------|-----------|-------|-------|--------|
| ... | ... | ... | ... | ... |
```

### Statistiques
En bas du tableau, afficher :
- Total d'offres évaluées
- Répartition par statut (évaluée: X, postulée: X, entretien: X, etc.)
- Répartition par grade (A: X, B: X, C: X, etc.)
- Score moyen
- Archétypes les plus fréquents

### Filtres (si demandé)
La personne peut demander :
- `/job tracker postulée` → filtrer par statut
- `/job tracker A` → filtrer par grade
- `/job tracker L'Oréal` → chercher par entreprise

## Mise à jour

Pour mettre à jour un statut, la personne dit par exemple :
- "J'ai postulé chez L'Oréal" → mettre le statut à `postulée`
- "J'ai un entretien chez Danone" → mettre le statut à `entretien`
- "Refus de Publicis" → mettre le statut à `refus`

Toujours confirmer la mise à jour avec la personne.

## Initialisation

Si `data/tracker.tsv` n'existe pas, le créer avec la ligne d'en-têtes.

## Intégrité

Avant chaque écriture :
- Vérifier que le fichier n'est pas corrompu (nombre de colonnes cohérent)
- Ne jamais supprimer de lignes existantes
- Dédupliquer par (entreprise + poste) — mettre à jour plutôt qu'ajouter un doublon
