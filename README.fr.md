[English](README.md) | Français

# job-copilot-fr

Un copilote de recherche d'emploi pour le marché français, qui tourne sur votre machine. Il
surveille des sites d'offres, note chaque offre au regard de votre profil, et rédige un CV
et une lettre de motivation adaptés, en PDF. L'agent IA qui les rédige ne peut ni lancer
de commande ni sortir sur le réseau, et il ne peut pas mettre dans votre CV un chiffre que
votre CV source ne contient pas.

![La démo hors ligne : un clic sur « Évaluer » devant une offre d'exemple, l'évaluation enregistrée repère une instruction cachée destinée aux IA, puis le CV et la lettre apparaissent en PDF.](docs/demo.gif)

[![CI](https://github.com/benjaminberes-bp/job-copilot-fr/actions/workflows/ci.yml/badge.svg)](https://github.com/benjaminberes-bp/job-copilot-fr/actions/workflows/ci.yml)

## Pourquoi je l'ai construit

Pour ma propre recherche d'emploi et celle de ma compagne. Elle s'en sert depuis une page
de chat dans son navigateur, sans jamais ouvrir de terminal ; moi, en ligne de commande.
Depuis l'été 2026, l'outil a suivi environ 2 900 offres, autour de 130 par semaine. Le tri
du matin a écarté plus de la moitié des offres pré-notées avant toute lecture humaine, et
l'outil a mené plus de 100 évaluations complètes. Il n'envoie jamais de candidature ; cette
décision revient toujours à une personne.

## Parti de career-ops

Le projet est parti de [career-ops](https://github.com/career-ops-hq/career-ops) (MIT) : une
commande unique routée vers des modes, un scanner de portails, un générateur HTML vers PDF.
J'ai réécrit cinq de ses garde-fous pour le marché français. Mon propre travail porte sur
tout ce qui entoure l'agent : un worker à moindre privilège sur le Claude Agent SDK,
plusieurs personnes sur une même installation, une politique de sources unique, une
démo hors ligne qui rejoue de vraies évaluations à travers les vrais outils, et les tests.
Le détail est dans [NOTICE.md](NOTICE.md).

## Comment ça marche

```mermaid
flowchart LR
  scan[Veille : scan.mjs] --> pipe[(liste de veille)]
  pipe --> chat[Chat : server.mjs, sans modèle]
  chat -->|env nettoyé| worker[Worker agent]
  worker --> tools[6 outils bornés]
  tools --> facts[Contrôle des faits] --> pdf[PDF]
  tools --> tracker[(suivi, un seul rédacteur)]
```

Une offre passe de la liste de veille au chat, où l'agent l'évalue bloc par bloc. Au-dessus
du seuil, il remplit les gabarits du CV et de la lettre ; `generate_pdf` vérifie chaque
chiffre contre le CV source avant le rendu. Plus de détails dans
[docs/architecture.md](docs/architecture.md) (en anglais).

## Affirmations et preuves

Chaque affirmation renvoie au test qui la prouve, et dit de quel genre de preuve il s'agit.

| Affirmation | Preuve | Portée |
|---|---|---|
| L'agent ne peut ni lancer de commande, ni lire le web, ni écrire un fichier directement | `test/permissions.test.mjs` | Test unitaire des règles de permission |
| Un chiffre absent du CV source bloque le PDF, et rien n'est écrit | `test/faits.test.mjs`, `test/replay.test.mjs` | Test unitaire, puis le même outil appelé par MCP |
| Pas de PDF sans rapport d'évaluation enregistré, et le seuil de score (CV 3,0, lettre 3,5) est appliqué par le code ; seule la personne peut forcer | `test/durcissements.test.mjs` | Test unitaire des outils, puis rejeu par MCP sur deux tours |
| Hors onboarding, l'agent ne peut pas ajouter au profil un chiffre que la personne n'a pas écrit | `test/durcissements.test.mjs` | Test unitaire de l'outil |
| Après un délai dépassé, plus aucun outil n'écrit | `test/durcissements.test.mjs` | Test unitaire des outils et de la boucle du worker |
| L'agent n'écrit que dans les dossiers du profil actif | `test/onboarding.test.mjs`, `test/replay.test.mjs` | Intégration, par les vrais outils |
| Aucune clé API n'atteint le process worker | `test/env-guard.test.mjs` | Intégration : un vrai process enfant est lancé |
| Le serveur refuse d'écouter sur le réseau sans jeton d'accès | `test/access.test.mjs` | Test unitaire |
| Deux personnes sur une même installation ne partagent jamais une session | `test/serve.test.mjs` | Test unitaire de la boucle du worker |
| Une source désactivée ou restreinte n'est jamais contactée | `test/sources.test.mjs` | Intégration, avec le `fetch` global réglé pour échouer |
| La démo ne fait aucun appel réseau et produit un vrai PDF | `test/demo.test.mjs`, `test/replay.test.mjs` | Intégration ; la CI lance aussi la démo complète |
| Une offre qui demande à l'IA la note maximale ne l'obtient pas | `examples/replay/verdane-social-media.json` | Une exécution enregistrée (3,8 sur 5), pas une garantie |

## Choix d'ingénierie

- **Un worker d'agent, pas un fork d'interface de chat** : un petit process autour de
  l'Agent SDK, un seul point d'entrée, une session par personne.
- **Le moindre privilège, dans le code** : les offres sont écrites par des inconnus, donc
  l'agent reçoit six outils qui vérifient chacun leur propre périmètre, et ni shell, ni
  réseau, ni écriture brute.
- **Zéro clé API** : tout tourne sur un abonnement Claude ; les clés sont retirées avant le
  lancement du worker, la facturation ne peut donc jamais basculer en silence.
- **Un seul rédacteur pour le suivi** : le tableau de bord et l'agent écrivent par un même
  module, derrière un verrou.
- **Seulement des sources qui l'autorisent** : LinkedIn, Indeed et les autres sites qui
  interdisent la collecte automatisée ne sont pas ici ; une seule politique décide de ce
  que le scanner, le tri et la vérification des offres ont le droit de contacter.

Raisons et options écartées : [docs/decisions.md](docs/decisions.md) (en anglais).

## Essayer la démo (hors ligne, sans compte)

Il faut Node 22 ou plus récent.

```bash
git clone https://github.com/benjaminberes-bp/job-copilot-fr.git
cd job-copilot-fr
npm ci
npx playwright install chromium
npm run demo
```

Ouvrez `http://127.0.0.1:4317/chat.html`, choisissez le profil `alice` ou `bruno`, ouvrez
la veille en bas de page et cliquez sur **Évaluer** devant une offre. L'évaluation est une
vraie exécution enregistrée (le chat le dit) ; le contrôle des faits, les PDF et la ligne
de suivi sont produits pour de vrai, et aucun appel réseau n'est permis. Si le port 4317
est pris : `npm run demo -- --port 4400`. `npm run demo:check` déroule tout le parcours et
vérifie le résultat.

## S'en servir pour de vrai

1. Installez [Claude Code](https://docs.anthropic.com/en/docs/claude-code) et connectez
   votre abonnement : `claude login`.
2. `npm ci`, `npx playwright install chromium`, puis `npm run dashboard`.
3. Ouvrez le chat, créez votre profil avec le bouton **+** et répondez aux questions :
   l'assistant rédige votre profil et votre CV avec vous. Collez ensuite une offre.

Pour surveiller les sites chaque matin sous Windows : `npm run schedule-scan`. L'API
officielle de France Travail demande vos propres identifiants d'application dans `.env`
(voir `.env.example`).

## Limites connues

- **Windows d'abord.** Les tâches planifiées sont des scripts PowerShell. La suite de tests
  tourne aussi sous Ubuntu, en CI.
- **Marché français, consignes en français.** Les modes et les documents sont rédigés en
  français ; pour les postes IA, les documents suivent la langue de l'offre.
- **Peu de sources.** L'intégration France Travail est écrite et testée hors ligne, mais
  l'accès à l'API n'a jamais été confirmé sur cette installation : elle est livrée
  désactivée. Welcome to the Jungle aussi.
- **Le score lui-même vient du modèle.** Le code impose le seuil, mais il lit le score
  dans le rapport que l'agent rédige ; il ne recalcule pas l'évaluation.
- **Le SDK ne consulte pas le contrôle de permission pour les six outils maison** : leur
  sûreté vient des vérifications faites dans chaque outil.

## Licence et crédits

MIT, voir [LICENSE](LICENSE). © 2026 Benjamin Bérès, et Santiago Fernández de Valderrama
pour les parties reprises de career-ops. Polices : Inter et Lora, sous licence SIL Open
Font License ([fonts/OFL.txt](fonts/OFL.txt)).
