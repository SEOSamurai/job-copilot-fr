# Mode : Génération Lettre de Motivation PDF

Ce mode génère une lettre de motivation PDF personnalisée pour une offre.

## Prérequis

- Score de l'offre ≥ 3.5 (sinon, ne pas générer automatiquement — la personne peut forcer avec `/job lettre`)
- Profil et CV disponibles
- Rapport d'évaluation avec le Bloc F (stratégie de personnalisation)

## Structure : Vous / Moi / Nous

### Paragraphe VOUS (l'entreprise)
- Montrer qu'on connaît l'entreprise : actualité récente, projet, valeurs, produit
- Faire le lien avec le poste proposé
- Expliquer pourquoi cette entreprise attire spécifiquement
- Utiliser l'accroche identifiée dans le Bloc F du rapport

### Paragraphe MOI (le profil)
- Mettre en avant les 2-3 compétences les plus pertinentes pour l'offre
- Illustrer avec une expérience concrète (stage, alternance, projet)
- Quantifier les réalisations
- Mentionner la formation si pertinente pour le poste

### Paragraphe NOUS (la collaboration)
- Projeter ce qu'on peut apporter à l'entreprise
- Lier ses compétences aux besoins identifiés dans l'offre
- Montrer sa motivation et son envie d'apprendre
- Exprimer son enthousiasme pour un échange

## Données du template

| Placeholder | Source |
|-------------|--------|
| `{{PRENOM}}`, `{{NOM}}` | profil |
| `{{ADRESSE}}` | profil |
| `{{TELEPHONE}}`, `{{EMAIL}}` | profil |
| `{{ENTREPRISE_NOM}}` | offre |
| `{{ENTREPRISE_ADRESSE}}` | offre (si disponible, sinon laisser vide) |
| `{{VILLE}}` | ville de la personne |
| `{{DATE}}` | date du jour en français (ex: "22 mai 2026") |
| `{{POSTE}}` | intitulé du poste |
| `{{REFERENCE}}` | référence de l'offre si disponible |
| `{{FORMULE_APPEL}}` | "Madame, Monsieur," (ou nom si connu) |
| `{{PARAGRAPHE_VOUS}}` | paragraphe Vous rédigé |
| `{{PARAGRAPHE_MOI}}` | paragraphe Moi rédigé |
| `{{PARAGRAPHE_NOUS}}` | paragraphe Nous rédigé |
| `{{FORMULE_POLITESSE}}` | formule complète (voir ci-dessous) |

## Formule de politesse

Par défaut :
> "Dans l'attente de votre retour, je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées."

Si le nom du recruteur est connu, adapter la formule d'appel et de politesse.

## Génération

```bash
node generate-pdf.mjs --type lettre --data data/temp-lettre-data.json --output output/lettre-{entreprise}-{poste}.pdf --profil {slug}
```

`--profil` contrôle les chiffres du paragraphe MOI contre `cv.md` / `_profil.md` (JFA-037). Les paragraphes VOUS et NOUS peuvent citer des chiffres de l'annonce.

## Règles

- **Relire avec `/the-humanizer` avant génération (obligatoire)** : zéro tiret quadratin (—), y compris dans `OBJET` (référence entre parenthèses) ; pas de reprise de la liste de missions de l'annonce ; aucun fait inventé. Citer l'annonce une fois entre guillemets est une bonne preuve de lecture.
- **Relecture indépendante après génération** : par sous-agent, avec le CV, selon `modes/relecture.md`.
- Maximum 250 mots de contenu (hors formules et en-tête)
- Vouvoiement systématique
- Ton professionnel mais pas froid — montrer de la personnalité
- Ne pas répéter le CV — la lettre apporte le contexte et la motivation
- Ne pas commencer par "Je me permets de vous adresser..." ou formules clichées
- Commencer directement par l'accroche entreprise
- Ne pas inventer d'informations sur l'entreprise — ne mentionner que des faits vérifiables
- Mettre à jour le tracker : colonne `lettre_pdf`, statut `lettre_générée`
