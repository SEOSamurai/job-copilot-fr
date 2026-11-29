# Mode : Relecture indépendante d'une candidature (sous-agent)

Ce mode s'active **après** la génération d'un CV et/ou d'une lettre (`modes/pdf.md`,
`modes/lettre.md`) et **avant** de les montrer à l'utilisateur. La relecture est
confiée à un **sous-agent** qui n'a pas rédigé le document.

## Pourquoi un sous-agent

L'agent qui a rédigé le CV relit ce qu'il croit avoir écrit, pas ce qui est rendu,
et il est ancré sur ses propres choix. Vécu le 2026-11-03 : quatre CV livrés avec
des tirets quadratins cachés dans la mise en page, et des puces qui reprenaient la
liste de missions de l'annonce sans aucun fait du candidat derrière. La passe
suivante a ensuite **retiré à tort** des mots-clés ATS que le candidat possédait. Un
relecteur neuf, avec une consigne écrite, évite les deux excès.

## Lancement

Un sous-agent par candidature (ou un seul pour un lot, s'il reçoit les documents un
par un). Modèle et effort : **Sonnet / medium** (palier P1 de
`~/.claude/skills/model-pick/routing.md` : vérification bornée, et le résultat est
revu par la session parente). Lui donner **les chemins, pas les contenus** :

- l'annonce complète (fichier texte ou URL déjà extraite) ;
- `profils/<slug>/cv.md` et `profils/<slug>/_profil.md`, qui sont la **seule source de faits** ;
- le **PDF rendu** du CV et de la lettre, pas le brouillon ni le JSON (c'est le rendu
  que le recruteur lit, et c'est là que se cachent les défauts de mise en page) ;
- la table de mots-clés ATS du rapport (`reports/<slug>/…`, bloc C).

Le sous-agent ne modifie **aucun fichier**. Il rend un rapport, et c'est la session
parente qui corrige, régénère et pose les questions.

## Ce que le relecteur vérifie

1. **Traçabilité des faits.** Pour chaque affirmation du CV et de la lettre (chiffre,
   outil, réalisation, responsabilité), citer la ligne de `cv.md` ou `_profil.md` qui
   la porte. Une affirmation sans source est un **défaut bloquant**.
2. **Vocabulaire de l'annonce : oui. Affirmations de l'annonce : seulement prouvées.**
   - Un mot-clé must-have de l'annonce **que le candidat possède** doit figurer mot
     pour mot dans le CV (titre, profil, compétences ou puces). S'il manque, c'est un
     défaut : signaler le mot-clé et l'endroit où le placer.
   - Une puce ou une phrase dont **tous** les mots viennent de l'annonce, et **aucun**
     du candidat (nom, outil, chiffre, format, résultat), est un défaut. Ne pas la
     supprimer d'office : proposer de la garder avec un détail réel, ou poser la
     question au candidat.
   - Citer l'annonce une fois, entre guillemets, dans la lettre, est une bonne preuve
     de lecture. Paraphraser toute la liste de missions ne l'est pas.
3. **Lacunes et doutes → questions au candidat.** Pour chaque exigence de l'annonce
   sur laquelle la source est **muette ou ambiguë** (ni confirmée ni exclue), formuler
   une question fermée et courte. Exemple : « L'annonce demande de trier les demandes
   internes et de dire non. Tu le fais avec la direction ? » Ne jamais trancher à la
   place du candidat.
4. **Règles `/the-humanizer`.** Zéro tiret quadratin (—) dans le rendu, y compris dans
   les champs de mise en page (entreprise et ville, diplôme, langues, objet de la
   lettre). Pas de cadences ternaires répétées, pas de formules creuses, pas
   d'étiquettes en tête de puce (« ROI mesurable : »).
5. **Règles de forme.** Langue du document = langue de l'annonce ; lettre ≤ 250 mots
   de contenu ; CV sur 1 à 2 pages ; les vigilances de `_profil.md` sont respectées
   (ex. : formulation « équivalent ETP », jamais « supprime des emplois »).

## Format du rapport rendu par le sous-agent

```
## Relecture — <entreprise> · <poste>
Verdict : OK | À corriger | Questions au candidat

### Défauts bloquants
- [CV p.1, puce 3] « … » : aucune source dans cv.md → retirer ou demander.

### Mots-clés ATS manquants (possédés par le candidat)
- « power user de l'IA » (must-have) → profil.

### Échos d'annonce sans preuve
- [lettre §3] « … » : reprend les missions 2, 4 et 5 sans détail du candidat.

### Questions au candidat
1. …

### Forme
- Tirets quadratins : 0 · lettre : 184 mots · CV : 2 pages
```

## Après le rapport

1. Corriger les défauts bloquants, ajouter les mots-clés manquants, régénérer.
2. Poser les **questions au candidat** en une seule fois, avant de déclarer les
   documents prêts. Les réponses confirmées vont dans `cv.md` (avec la date et
   « déclaré par… »), pour ne pas reposer la même question à la prochaine offre.
3. Dans le récapitulatif livré, dire que la relecture a eu lieu et ce qu'elle a changé.
