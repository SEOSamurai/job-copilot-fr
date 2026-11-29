# Mode : Évaluation d'offre

Ce mode s'active quand la personne colle une offre d'emploi ou fournit une URL.

## Prérequis

Avant d'évaluer, charger :
1. `modes/_partage.md` — archétypes et scoring
2. `modes/_profil.md` — profil de la personne
3. `cv.md` — CV actuel

## Entrée

L'offre peut arriver sous forme de :
- **Texte collé** directement dans le chat
- **URL** vers un portail d'emploi → extraire le contenu avec les outils web disponibles

## Structure d'évaluation — 8 blocs

### Bloc A — Résumé de l'offre

Extraire et structurer :
- **Entreprise** : nom, secteur, taille, localisation
- **Poste** : intitulé exact, département, rattachement hiérarchique
- **Contrat** : type (CDI, CDD, stage, alternance), durée si applicable
- **Lieu** : ville, télétravail, déplacements
- **Rémunération** : si mentionnée, sinon estimer selon `_partage.md`
- **Date** : date de publication si disponible

### Bloc B — Classification archétype

Identifier le ou les archétypes correspondants parmi les 6 définis dans `_partage.md`.
Justifier en citant les signaux JD détectés.
Si l'offre est hybride (ex: Content + CRM), indiquer l'archétype principal et le secondaire.

### Bloc C — Analyse de correspondance CV

Comparer l'offre au profil et au CV :
- **Compétences matchées** : lister les compétences de l'offre que la personne possède
- **Gaps identifiés** : compétences demandées mais absentes du profil
- **Compétences bonus** : compétences du profil non demandées mais valorisables
- **Taux de correspondance estimé** : X/Y compétences clés matchées

#### Extraction mots-clés ATS (JFA-009)

Les outils de tri automatique (ATS) matchent des termes **exacts**. Extraire de l'offre la liste des mots-clés tels qu'écrits dans la JD :

- **Hard skills & outils** : logiciels, plateformes, méthodos (ex: `Google Analytics`, `HubSpot`, `SEO`, `A/B testing`, `Salesforce`)
- **Termes métier / intitulé** : variantes du titre et du domaine (ex: `acquisition`, `growth`, `CRM`, `lead nurturing`)
- **Soft skills cités explicitement** : seulement ceux nommés dans l'offre

Classer chaque mot-clé en deux colonnes :

| Mot-clé (verbatim JD) | Catégorie | Must-have / Nice-to-have | Présent dans le profil ? |
|---|---|---|---|

Règle : un mot-clé n'est « injectable » dans le CV que si la personne le possède réellement (profil/cv.md). Ne jamais inventer. Cette table est sauvegardée dans le rapport et consommée par `modes/pdf.md`.

### Bloc D — Analyse séniorité et trajectoire

- Le niveau demandé correspond-il au profil junior ?
- Y a-t-il des signaux d'ouverture aux jeunes diplômés ("junior", "1-2 ans", "débutant accepté") ?
- Y a-t-il des red flags séniorité ("5+ ans", "confirmé", "senior") ?
- Perspectives d'évolution mentionnées ?

### Bloc E — Recherche rémunération et marché

- Fourchette salariale si mentionnée dans l'offre
- Comparaison avec les références marché de `_partage.md`
- Ajustements : Paris/province, taille entreprise, secteur
- Estimation finale si non mentionnée
- **Décomposer le package** selon `modes/_negociation.md` (JFA-040) : fixe brut annuel (sur 12 ou 13 mois), variable, statut cadre ou non, avantages (titres-restaurant, mutuelle, télétravail, intéressement). Signaler ce que l'annonce ne dit pas et qu'il faudra demander, et toute clause atypique (période d'essai au-delà du plafond légal, non-concurrence, mobilité).

### Bloc F — Stratégie de personnalisation

- **Accroche entreprise** : un élément spécifique à l'entreprise (actualité, valeurs, produit) qui peut servir d'ouverture
- **Compétences à mettre en avant** : les 3-5 compétences les plus pertinentes à valoriser
- **Expérience clé** : le stage/projet le plus pertinent à développer
- **Angle différenciant** : ce qui distingue le profil des autres candidats

### Bloc G — Préparation entretien (aperçu)

Préparer 2-3 histoires STAR (Situation, Tâche, Action, Résultat) potentielles :
- Liées aux compétences clés de l'offre
- Basées sur les expériences du CV
- Avec une réflexion sur l'apprentissage (STAR+R)

### Bloc H — Légitimité de l'offre (JFA-038)

L'offre correspond-elle à un recrutement réel et ouvert ? Ce bloc **ne modifie pas le score** : c'est une évaluation séparée, pour décider où passer son temps.

**Récupérer les signaux factuels de la veille** (première détection, publications multiples, volume de l'entreprise) :
- dans le chat : outil `signaux_offre` (entreprise, poste, URL si connue) ;
- dans Claude Code : `node legitimite.mjs --profil <slug> --entreprise "…" --poste "…" [--url …]`.

Si l'URL est connue et que l'offre vient d'un scan, vérifier aussi qu'elle est encore en ligne : `node liveness.mjs <url>` (Claude Code uniquement).

**Signaux à peser** (du plus fiable au plus faible) :

| Signal | Source | Fiabilité | Lecture |
|---|---|---|---|
| Offre close ou retirée | `liveness.mjs` | Forte | Fait observé : inutile d'aller plus loin |
| Ancienneté | Veille, date de l'annonce | Forte | < 30 j : normal · 30-60 j : à vérifier · > 60 j : préoccupant (moins pour un poste rare ou senior) |
| Même intitulé publié dans de nombreuses villes | Veille | Moyenne | Recrutement en volume, école d'alternance, ou vivier de CV |
| Missions précises | Texte | Moyenne | Une annonce générique va avec les viviers, mais aussi avec une annonce mal rédigée |
| Exigences réalistes | Texte | Moyenne | Contradictions (« junior » + « 5 ans d'expérience ») : signal fort. Flou : signal faible |
| Mentions « vivier », « candidature spontanée », « opportunités futures » | Texte | Moyenne | Pas de poste ouvert à date |
| Annonce anonyme ou cabinet sans client nommé | Texte | Faible | Courant et souvent légitime, mais on ne sait pas pour qui on postule |
| Actualité de l'entreprise (PSE, gel des embauches) | Recherche | Moyenne | Tenir compte du service, de la date et de la taille de l'entreprise |
| Salaire non affiché | Texte | Faible | Encore très courant en France, pas un signal en soi |

**Verdict, en trois niveaux** :
- **Fiable** : la plupart des signaux sont bons.
- **Prudence** : signaux mixtes. Le dire, et suggérer une vérification (contacter le recruteur, chercher l'offre sur le site carrière de l'entreprise).
- **Suspecte** : plusieurs signaux convergent. Recommander de vérifier avant d'investir du temps dans un CV et une lettre.

**Cadre obligatoire** : présenter des signaux, jamais une accusation. Donner pour chaque signal inquiétant son explication légitime possible (un groupe qui recrute vraiment dans dix agences, une annonce simplement mal rédigée). La décision reste à la personne.

Dans le rapport, une ligne en tête : `Légitimité : Fiable | Prudence | Suspecte — <raison principale>`.

## Scoring

Après les 8 blocs, scorer les 10 dimensions selon la grille de `_partage.md` (le bloc H n'entre pas dans le score).

Présenter le scoring ainsi :

```
## Score final : X.X/5.0 — Grade [LETTRE]

| Dimension | Note | Poids | Pondéré |
|-----------|------|-------|---------|
| Correspondance compétences | X/5 | 20% | X.XX |
| ... | ... | ... | ... |
| **TOTAL** | | **100%** | **X.XX** |

### Recommandation : [Candidater en priorité / Candidater / À considérer / Déconseillé / Passer]
```

## Sortie

Sauvegarder le rapport complet dans :
```
reports/{YYYY-MM-DD}-{entreprise-slug}-{poste-slug}.md
```

Format du nom : date ISO, tirets, minuscules, sans accents.
Exemple : `reports/2026-05-22-loreal-chef-de-projet-digital.md`

## Enchaînement

Après le rapport :
1. Si score ≥ 3.0 → lancer `modes/pdf.md` pour générer le CV
2. Si score ≥ 3.5 → lancer aussi `modes/lettre.md` pour la lettre de motivation
3. Dans tous les cas → mettre à jour le tracker via `modes/tracker.md`
4. Afficher le résumé à la personne, avec le verdict de légitimité (bloc H). S'il est **Suspecte**, le dire avant de proposer CV et lettre : la personne peut préférer vérifier d'abord.
