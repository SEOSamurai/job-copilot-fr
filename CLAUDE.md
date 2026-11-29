# Job Finder Assistant

Assistant IA de recherche d'emploi pour le marché français (packs de domaine : marketing, ingénierie IA).

## Instructions

Lis et suis les instructions dans `AGENTS.md` à la racine du projet.
Toute interaction se fait en **français**.

## Commande principale

La commande `/job` est le point d'entrée unique. Voir `AGENTS.md` pour le routage des sous-commandes.

## Fichiers critiques

- `AGENTS.md` : instructions maîtres
- `modes/_partage.md` et `modes/_partage-ia.md` : packs de domaine (archétypes, scoring, règles)
- `profils/<slug>/` : un dossier par personne (`profile.yml`, `_profil.md`, `cv.md`, tracker, veille)
- `modes/_local.md` : réglages propres à une installation, s'il existe (non publié)
