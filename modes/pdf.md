# Mode : Génération CV PDF

Ce mode génère un CV PDF personnalisé pour une offre spécifique.

## Prérequis

- `modes/_profil.md` et `cv.md` doivent exister
- Un rapport d'évaluation doit être disponible (ou l'offre fournie directement)
- Le template `templates/cv-template.html` doit exister

## Processus

### 1. Collecter les données

Depuis le profil (`config/profile.yml`, `cv.md`) et le rapport d'évaluation :

- **Identité** : prénom, nom, email, téléphone, ville, LinkedIn
- **Titre adapté** : reformuler le titre professionnel pour matcher l'offre
- **Profil** : rédiger un résumé de 2-3 lignes ciblant l'offre (verbes d'action, compétences clés de l'offre)
- **Expériences** : reprendre celles du CV, réordonner et reformuler les réalisations pour mettre en avant celles pertinentes pour l'offre
- **Formation** : reprendre du CV
- **Compétences** : regrouper par catégorie, placer en premier les compétences demandées dans l'offre
- **Langues** : reprendre du profil
- **Centres d'intérêt** : reprendre du CV

### 2. Construire le HTML

Remplacer tous les `{{PLACEHOLDERS}}` dans le template :

| Placeholder | Source |
|-------------|--------|
| `{{PRENOM}}` | profil |
| `{{NOM}}` | profil |
| `{{TITRE_POSTE}}` | adapté à l'offre |
| `{{EMAIL}}` | profil |
| `{{TELEPHONE}}` | profil |
| `{{VILLE}}` | profil |
| `{{LINKEDIN}}` | profil |
| `{{PROFIL}}` | rédigé pour l'offre |
| `{{EXPERIENCES}}` | HTML des expériences (voir template pour le format) |
| `{{FORMATION}}` | HTML de la formation |
| `{{COMPETENCES}}` | HTML des compétences par catégorie |
| `{{LANGUES}}` | HTML des langues |
| `{{INTERETS}}` | texte libre |

**Libellés de sections (langue du document)** — le template expose aussi les titres de sections en placeholders. Ils valent par défaut le français ; **si le CV est rédigé dans une autre langue que le français** (cas courant du domaine `ia`, cf. `modes/_partage-ia.md` : la langue suit celle de l'offre), les fournir dans cette langue, sinon le PDF mélangera deux langues :

| Placeholder | Défaut (FR) | Exemple EN |
|---|---|---|
| `{{LABEL_PROFIL}}` | Profil | Summary |
| `{{LABEL_EXPERIENCES}}` | Expériences | Experience |
| `{{LABEL_FORMATION}}` | Formation | Education |
| `{{LABEL_COMPETENCES}}` | Compétences | Skills |
| `{{LABEL_LANGUES}}` | Langues | Languages |
| `{{LABEL_INTERETS}}` | Centres d'intérêt | Interests |

### 2.5. Injection mots-clés ATS (JFA-009)

Récupérer la table mots-clés ATS du rapport d'évaluation (`modes/offre.md` Bloc C). Pour chaque mot-clé **must-have ET présent dans le profil** :

- L'écrire **verbatim** (orthographe exacte de la JD) au moins une fois dans le CV
- Placement prioritaire : `{{TITRE_POSTE}}`, `{{PROFIL}}`, `{{COMPETENCES}}`, puis `{{EXPERIENCES}}`
- Ne jamais bourrer (keyword stuffing) : un mot-clé bien placé une à deux fois suffit
- Ne jamais injecter un mot-clé que la personne ne possède pas — pas de fabrication

**Check de couverture** (afficher avant génération) :

```
Couverture ATS : N/M mots-clés must-have injectés
  ✓ [mot-clé présent dans le profil → injecté]
  ⚠ [must-have absent du profil → gap, NON injecté, à signaler]
```

Les mots-clés must-have absents du profil sont des **gaps réels** : les lister à la personne, ne pas les inventer dans le CV.

### 2.6. Variante CV par archétype (JFA-011)

Lire l'archétype **dominant** de l'offre (rapport `offre.md` Bloc B). Adapter l'angle du CV selon `modes/_partage.md` :

- **`{{TITRE_POSTE}}`** : refléter le vocabulaire de l'archétype dominant
- **`{{COMPETENCES}}`** : remonter en tête les « Compétences attendues » de cet archétype (`_partage.md`) que la personne possède
- **`{{EXPERIENCES}}`** : reformuler les réalisations vers les « Preuves valorisées » de l'archétype

Repère de cadrage par archétype (preuves à mettre en avant) :

| Archétype dominant | Réalisations à valoriser en priorité |
|---|---|
| Marketing Digital / Growth | ROI campagnes, taux de conversion, CPA, volume de leads |
| Brand / Communication | retombées presse, événements, campagnes de notoriété, rebranding |
| Content / Social Media | croissance followers, engagement, influence, calendrier éditorial |
| Trade Marketing | opérations commerciales, parts de marché, PLV, plans d'activation |
| CRM / Marketing Automation | taux ouverture/clic, scénarios automatisés, churn, LTV |
| Études / Data Marketing | études menées, recommandations, dashboards, présentations CODIR |

Si l'offre est hybride (archétype principal + secondaire, voir Bloc B), prioriser le principal et glisser 1-2 preuves du secondaire. Même règle qu'avant : réordonner et reformuler ce qui existe dans `cv.md`, ne rien inventer.

### 2.7. Relecture `/the-humanizer` (obligatoire)

Avant génération, passer le texte du CV (titre, profil, réalisations, compétences) au skill `/the-humanizer`. Il doit en sortir :
- **zéro tiret quadratin (—)** dans le rendu, **y compris dans les champs de mise en page** (entreprise et ville, diplôme et spécialité, niveau de langue) : utiliser une virgule, « · » ou des parenthèses ;
- aucune puce qui recopie la liste de missions de l'annonce sans un détail propre au candidat (nom, outil, chiffre) ;
- aucun fait absent de `cv.md` / `_profil.md`.

**Attention, l'excès inverse est aussi un défaut** : le **vocabulaire** de l'annonce est voulu (ATS, lecture rapide du recruteur, § 2.5). La relecture ne retire jamais un mot-clé must-have que le candidat possède. Elle retire seulement une **affirmation** sans preuve, ou lui ajoute un détail réel.

Oublié le 2026-11-03 sur quatre CV, et repéré à la relecture aux tirets quadratins.

### 2.8. Relecture indépendante (sous-agent)

Après génération, faire relire le PDF rendu par un sous-agent selon `modes/relecture.md` : traçabilité de chaque fait, mots-clés ATS manquants, échos d'annonce sans preuve, et **questions au candidat** sur les exigences où son CV est muet. Corriger, régénérer, puis poser les questions avant de déclarer le CV prêt.

### 3. Générer le PDF

Créer un fichier JSON temporaire avec les données, puis lancer :

```bash
node generate-pdf.mjs --type cv --data data/temp-cv-data.json --output output/cv-{entreprise}-{poste}.pdf --profil {slug}
```

`--profil` active le contrôle des faits chiffrés (JFA-037) : tout chiffre du CV absent de `cv.md` / `_profil.md` bloque la génération et est listé. Retirer ou reformuler le chiffre, ou le faire confirmer par le candidat et l'ajouter à `cv.md`, puis relancer. Dans le chat, l'outil `generate_pdf` applique la même règle.

Supprimer le fichier JSON temporaire après génération.

### 4. Mettre à jour le tracker

Renseigner la colonne `cv_pdf` dans le tracker avec le chemin du PDF généré.
Mettre le statut à `cv_généré`.

## Règles de personnalisation

- **Un document, une langue, jamais bilingue** : CV et lettre dans la langue de l'annonce, même pour un poste en France. Une version dans l'autre langue se prépare seulement en secours (recruteur qui écrit dans l'autre langue, formulaire en français, entretien avec un RH ou un client), et ne s'envoie pas avec la première.
- Le titre du CV doit refléter le poste visé, pas être générique
- Le résumé profil doit mentionner au moins 2 compétences clés de l'offre
- Les expériences sont réordonnées par pertinence, pas forcément chronologiquement
- Les réalisations sont reformulées avec des verbes d'action au passé composé
- Chaque réalisation doit être quantifiée si possible (chiffres, %, volumes)
- Le CV tient sur **une seule page A4** — c'est un profil junior
- Ne pas inventer d'expériences ou de compétences qui ne sont pas dans le CV source
