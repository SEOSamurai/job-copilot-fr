# Contexte partagé — Pack IA / Tech (domaine `ia`)

Pack de domaine parallèle au `_partage.md` marketing.
Chargé quand le `profile.yml` du profil actif porte `domaine: ia`. **Fait autorité** sur archétypes,
scoring, références salariales ET règles de rédaction — il **override** les
défauts « junior / marketing » des modes (`pdf.md`, `lettre.md`, etc.).

Cible : profils **ingénierie IA appliquée**, orientés *build + ship en prod*,
pas data-science ML-from-scratch ni low-code.

---

## Archétypes IA

Chaque offre est classée dans un ou plusieurs archétypes. La personne choisit ses
cibles à l'onboarding.

### 1. Forward-Deployed / Solutions Engineer (AI)
- **Signaux JD** : forward-deployed, solutions engineer, embedded engineer, implementation, deployment engineer, customer-facing engineering, "work with customers/teams to build", POC→production, bespoke integrations, time-to-value
- **Compétences attendues** : LLM APIs, prompt/context engineering, Python, intégrations sur-mesure, traduction besoin métier→système, autonomie end-to-end, communication avec stakeholders non-tech
- **Preuves valorisées** : systèmes livrés **en prod** pour des utilisateurs non-tech, adoption/usage réel, délai idée→prod, ownership de bout en bout

### 2. Applied AI / AI Engineer (produit)
- **Signaux JD** : applied AI, AI engineer, GenAI engineer, LLM engineer, build AI features, agents, RAG, evaluation/eval, guardrails, inference
- **Compétences attendues** : apps LLM en prod, RAG/embeddings, orchestration d'agents, eval/observabilité, Python, notions MLOps
- **Preuves valorisées** : features IA shippées, pipelines RAG, agents multi-étapes fiables, réduction hallucinations/coûts tokens

### 3. AI Automation / Integration Engineer
- **Signaux JD** : automation, integration, workflow orchestration, internal tooling, MCP, API integration, "connect systems", n8n/Zapier + code, platform engineering IA
- **Compétences attendues** : serveurs MCP, orchestration d'agents, API (OAuth2, httpx, REST), Docker, ops/déploiement, Python
- **Preuves valorisées** : serveurs MCP maison, orchestrateur multi-agents, automatisations qui remplacent du travail manuel, ops (conteneurs, reverse proxy, déploiement)

### 4. Growth / MarTech AI Engineer
- **Signaux JD** : growth engineer, marketing engineer, MarTech, marketing automation + AI, lifecycle, content/creative generation, paid + AI, "AI for marketing/growth", RevOps technique
- **Compétences attendues** : acquisition/growth **+** IA (agents de génération contenu/créa, RAG, email lifecycle, analytics), pont marketing↔ingénierie
- **Preuves valorisées** : agents marketing en prod (génération créa/contenu), ROI/funnel, corpus marketing chiffré piloté par IA

### 5. AI Solutions Architect / AI Lead (moins hands-on)
- **Signaux JD** : AI solutions architect, AI lead, staff AI engineer, technical lead AI, AI product (technique)
- **Compétences attendues** : architecture de systèmes IA, cadrage besoin→archi, décisions techniques, mentoring, un peu de code
- **Preuves valorisées** : archi multi-agents documentée, choix techniques assumés (logs de décision), montée en charge

> Note ancrage : si `_profil.md` décrit un **angle rare** (un domaine, un secteur,
> une combinaison de compétences peu courante), une offre qui l'exploite score plus
> haut qu'un rôle IA généraliste interchangeable (dimension 3).

---

## Scoring — 10 dimensions (pack IA)

Chaque dimension notée 1 à 5. Score final = moyenne pondérée.

| # | Dimension | Poids | Guide de notation |
|---|-----------|-------|-------------------|
| 1 | **Correspondance stack** (Agents/MCP, LLM APIs, RAG, Python) | 20% | 5 = stack cœur du profil au centre du poste. 1 = stack étrangère (ex. ML research, data eng pur) |
| 2 | **Alignement archétype IA** | 15% | 5 = FDE / Solutions / AI-growth exact. 1 = hors périmètre (ex. ML researcher, MLOps pur) |
| 3 | **Ancrage domaine** | 10% | 5 = le poste exploite l'angle rare décrit dans `_profil.md`. 3 = produit IA neutre. 1 = domaine sans synergie |
| 4 | **Autonomie / force multiplier** | 10% | 5 = ownership large, bout-en-bout, impact d'un multiplicateur. 1 = rouage ultra-spécialisé siloté |
| 5 | **Prod & ops** | 10% | 5 = systèmes en prod, fiabilité, ops attendus. 1 = POC/démo jetables, R&D sans prod |
| 6 | **Séniorité / trajectoire** | 10% | 5 = IC senior/staff avec trajectoire lead (capability, pas management lourd). 1 = junior pur **ou** management de gros effectif exigé |
| 7 | **Rémunération** (cible : `remuneration` du `profile.yml`) | 10% | 5 = au-dessus de la fourchette haute. 4 = dans la fourchette. 2 = sous la fourchette basse. 1 = très en dessous ou non précisé |
| 8 | **Télétravail / localisation** | 8% | 5 = conforme aux villes et au télétravail du `profile.yml`. 3 = compromis acceptable. 1 = incompatible |
| 9 | **Maturité / culture IA** | 4% | 5 = boîte AI-forward sérieuse, cutting-edge, bonne cadence. 1 = "IA" cosmétique, legacy |
| 10 | **Impact / client-facing / accroche** | 3% | 5 = contact métier/client + accroche candidature évidente. 1 = rien de spécifique |

### Conversion score → grade
| Score | Grade | Signification |
|-------|-------|---------------|
| 4.5 – 5.0 | **A** | Excellente — candidater en priorité |
| 4.0 – 4.4 | **B** | Très bonne — candidater |
| 3.5 – 3.9 | **C** | Bonne — candidater si dispo |
| 3.0 – 3.4 | **D** | Moyenne — à considérer |
| 2.0 – 2.9 | **E** | Faible — déconseillé |
| 1.0 – 1.9 | **F** | Pas adapté — passer |

### Seuils d'action (identiques au pack marketing — gate pipeline)
- Score ≥ 3.0 → générer le CV PDF
- Score ≥ 3.5 → générer aussi la lettre
- Score < 3.0 → rapport seul

---

## Références salariales — Ingénierie IA en France / remote (2025-2026)

Référence pour la dimension « Rémunération ». Brut annuel. La cible est celle du profil.

| Archétype | IC senior (startup/scale-up, remote FR) | Staff / Lead |
|---|---|---|
| Forward-Deployed / Solutions Eng (AI) | 65-95k€ | 95-135k€+ |
| Applied AI / AI Engineer | 60-95k€ | 95-135k€ |
| AI Automation / Integration | 55-85k€ | 85-115k€ |
| Growth / MarTech AI Engineer | 60-90k€ | 90-120k€ |
| AI Solutions Architect / Lead | 70-100k€ | 100-145k€ |

Full remote ≈ Paris. Startup : base parfois -10% mais **equity/BSPCE** à valoriser.
Une offre qui ne précise pas la rému note bas (dim. 7) et l'accroche doit la sonder.

---

## Règles de rédaction (pack IA — override les défauts junior/marketing)

### CV
- **Langue = celle de la JD** (souvent EN pour les rôles IA ; sinon FR). Ne pas forcer le FR.
- **Profil senior**, pas junior : 1 à 2 pages autorisées.
- **Accroche = l'angle du profil** : une ligne qui dit le rôle visé et ce qui rend la personne rare, tirée de `_profil.md`.
- Ordre des preuves : **systèmes en prod** d'abord (agents, intégrations, serveurs MCP s'il y en a), puis LLM/prompt/context engineering, puis RAG/embeddings, puis le reste chiffré.
- Quantifier : nb d'agents en prod, utilisateurs servis, réduction de coûts/tokens, ROI marketing, uptime.
- Revendiquer le **code prod** (langages, auth, déploiement, ops) quand le profil en a, pour éviter l'étiquette « low-code ».
- Ne jamais inventer une compétence/expérience absente du profil (`_profil.md` / `cv.md`).

### Lettre de motivation
- Ton direct, preuve-driven (pas la structure formelle junior). Vouvoiement.
- EN si la JD est en EN.
- Ouvrir sur l'angle rare du profil et un fait spécifique à l'entreprise.
- ≤ 250 mots de contenu.

### Rapports d'évaluation
- Score + grade en gras d'abord, puis recommandation claire.
- Points forts / gaps, en pointant explicitement quand une dim (stack, séniorité, rému) tire le score.
- Suggérer une accroche candidature ancrée sur l'angle du profil.
