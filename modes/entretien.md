# Mode : Préparation entretien

Aide à préparer un entretien pour une offre spécifique.

## Commande

`/job entretien {entreprise}` ou `/job entretien` (demande quelle entreprise)

## Prérequis

- Un rapport d'évaluation existant pour cette entreprise (dans `reports/`)
- Profil et CV disponibles

## Contenu généré

### 1. Fiche entreprise

- Secteur, taille, chiffre d'affaires
- Culture d'entreprise (valeurs affichées, Glassdoor si disponible)
- Actualités récentes
- Produits/services principaux
- Concurrents directs

### 2. Questions probables

Générer 10-15 questions classiques adaptées au poste et à l'archétype :

S'il existe un audit du CV (`reports/<slug>/audit-cv-*.md`, le plus récent), reprendre d'abord sa section « Ce qu'on te demandera en entretien » : ce sont les questions que le CV lui-même appelle, avec la ligne qui les déclenche.

**Questions générales :**
- Parlez-moi de vous (version 2 min adaptée au poste)
- Pourquoi cette entreprise ?
- Pourquoi ce poste ?
- Où vous voyez-vous dans 3-5 ans ?

**Questions techniques (selon archétype) :**
- Marketing Digital : "Comment structureriez-vous une campagne SEA ?"
- Content : "Quelle stratégie éditoriale pour notre marque ?"
- CRM : "Comment segmenteriez-vous notre base clients ?"
- etc.

**Questions comportementales (STAR) :**
- Racontez un projet dont vous êtes fière
- Un moment où vous avez dû gérer un conflit
- Comment gérez-vous les délais serrés ?

### 3. Réponses STAR préparées

Pour chaque question comportementale, proposer une réponse structurée :
- **Situation** : contexte
- **Tâche** : objectif
- **Action** : ce que la personne a fait
- **Résultat** : impact quantifié
- **Réflexion** : apprentissage

Basées sur les expériences du CV et du profil.

### 4. Questions à poser

5-7 questions intelligentes à poser au recruteur :
- Sur l'équipe et le management
- Sur les projets en cours
- Sur les KPIs du poste
- Sur la culture d'entreprise au quotidien

### 5. Checklist logistique

- Date et heure de l'entretien (demander si pas connu)
- Format (présentiel/visio)
- Dress code suggéré
- Documents à apporter

### 6. Rémunération et négociation (JFA-040)

Lire `modes/_negociation.md` et préparer, pour cette offre :

- la **fourchette** à annoncer si la question vient, en brut annuel, fondée sur les références du pack de domaine et le bloc E du rapport ;
- la liste de ce que l'annonce ne dit pas du package (12 ou 13 mois, variable, statut, télétravail…) et qu'il faudra demander, au plus tard au moment de l'offre ;
- deux leviers de repli si le fixe est bloqué (date de démarrage, revue à six mois, formation…) ;
- une ou deux phrases prêtes à dire, reprises de la section 4 de `_negociation.md`, adaptées à l'entreprise.

Si l'étape suivante est une **offre** reçue, dérouler la checklist « Avant de dire oui ».

## Mise à jour

Mettre le statut du tracker à `entretien` pour cette candidature.
