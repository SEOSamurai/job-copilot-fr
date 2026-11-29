# Mode : Évaluation en lot (Batch)

Évalue plusieurs offres en parallèle.

## Commande

`/job batch` → lance l'évaluation en lot

## Entrée

Deux sources possibles :
1. **Pipeline** : les offres avec statut `nouvelle` dans `data/pipeline.tsv`
2. **Liste manuelle** : la personne colle plusieurs URLs ou descriptions

## Fonctionnement

### Mode séquentiel (par défaut)

Pour chaque offre :
1. Extraire la description (si URL)
2. Évaluer selon `modes/offre.md`
3. Générer les documents si score suffisant
4. Mettre à jour le tracker
5. Passer à l'offre suivante

Afficher un résumé intermédiaire après chaque offre.

### Mode parallèle (si sub-agents disponibles)

Lancer plusieurs évaluations en parallèle avec `claude -p` :
```bash
claude -p "Lis modes/_partage.md, modes/_profil.md et cv.md. Évalue cette offre selon modes/offre.md : [OFFRE]" --output-format json
```

Collecter les résultats et générer les documents pour les offres qualifiées.

## Résumé final

Afficher un tableau récapitulatif :

```
📊 Bilan du lot : X offres évaluées

| # | Entreprise | Poste | Score | Grade | Action |
|---|-----------|-------|-------|-------|--------|
| 1 | ... | ... | 4.2 | B | CV + Lettre ✓ |
| 2 | ... | ... | 2.8 | E | Rapport seul |

Top 3 recommandées :
1. [Entreprise] — [Poste] (4.2/5 - B)
2. ...
```

## Limites

- Maximum 10 offres par lot pour éviter les timeouts
- Si plus de 10, découper en plusieurs lots
- Le mode parallèle nécessite que `claude` soit disponible en CLI
