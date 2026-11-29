# Mode : Pipeline

Traite les offres en attente dans la veille du profil actif : `profils/<slug>/pipeline.tsv`.

## Commande

`/job pipeline` → affiche et traite les offres du pipeline

## Fonctionnement

### 1. Lire le pipeline

Charger `profils/<slug>/pipeline.tsv` et filtrer les lignes avec statut `nouvelle`.

### 1 bis. Écarter les offres closes (JFA-036)

Avant d'afficher quoi que ce soit, lancer :

```bash
node liveness.mjs --profil <slug>
```

Le script vérifie les offres `nouvelle` les plus récentes (30 par défaut, sans LLM) et passe en `expirée` celles qui sont retirées : page 404/410, bandeau « offre pourvue / n'est plus disponible », ou offre WTTJ sortie de l'index. Une offre qu'il n'a pas pu lire (anti-bot APEC ou Indeed, timeout) reste `nouvelle` : `incertaine` ne veut jamais dire close. Recharger ensuite le pipeline.

### 2. Afficher le résumé

```
📋 Pipeline : X offre(s) en attente

| # | Entreprise | Poste | Source | Lieu |
|---|-----------|-------|--------|------|
| 1 | ... | ... | ... | ... |
```

### 3. Proposer les options

- **Évaluer tout** : lance une évaluation complète de chaque offre (séquentiel)
- **Évaluer par lot** : redirige vers `/job batch`
- **Choisir** : la personne sélectionne les offres à évaluer (par numéro)
- **Ignorer** : marquer certaines offres comme `ignorée`

### 4. Pour chaque offre à évaluer

1. Si l'offre n'a pas été vérifiée à l'étape 1 bis, `node liveness.mjs <url>` : si `expirée`, la marquer `expirée` et passer à la suivante sans l'évaluer
2. Aller sur l'URL de l'offre (si disponible) et extraire la description complète
3. Lancer le mode `offre.md` avec le texte extrait
4. Mettre à jour le statut dans le pipeline : `nouvelle` → `évaluée`
5. Continuer avec l'offre suivante

### 5. Résumé final

Afficher un tableau des offres évaluées avec leurs scores et grades.

## Gestion du pipeline

- Les offres évaluées passent du pipeline au tracker
- Les offres ignorées sont marquées `ignorée` dans le pipeline
- Les offres closes sont marquées `expirée` par `node liveness.mjs` (étape 1 bis), quel que soit leur âge
