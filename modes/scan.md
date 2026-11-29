# Mode : Scanner de portails

Ce mode lance le scan des portails d'emploi français configurés.

## Commande

`/job scan` → lance le scanner

## Fonctionnement

1. Lire `config/portals.yml` pour les portails activés et les requêtes
2. Lire `config/profile.yml` pour les archétypes cibles
3. Lancer `node scan.mjs` qui :
   - Scanne chaque portail activé avec les requêtes des archétypes ciblés
   - Déduplique contre l'historique (`data/scan-history.tsv`)
   - Ajoute les nouvelles offres au pipeline (`data/pipeline.tsv`)
4. Afficher le résumé à la personne

## APEC

**France Travail (API officielle)**, dans le scan automatique, relaie aussi une partie des offres APEC (source `francetravail/apec`). Nécessite `FRANCE_TRAVAIL_CLIENT_ID` / `FRANCE_TRAVAIL_CLIENT_SECRET` dans `.env`.

## Après le scan

Proposer à la personne :
- `/job pipeline` pour évaluer les nouvelles offres
- `/job batch` pour évaluer en lot

## Configuration

Les portails se configurent dans `config/portals.yml`. Pour activer/désactiver un portail, changer `enabled: true/false`.

## Problèmes courants

- **"Aucun archétype configuré"** → lancer `/job` pour faire l'onboarding
- **Erreurs de timeout** → les portails peuvent bloquer le scraping, réessayer plus tard
- **Peu de résultats** → élargir les requêtes dans `portals.yml` ou ajouter des archétypes
