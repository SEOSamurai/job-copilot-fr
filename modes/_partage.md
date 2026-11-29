# Contexte partagé — Job Finder Assistant

Ce fichier est lu par tous les modes. Il définit les archétypes, le scoring et les règles communes.

---

## Archétypes marketing

Chaque offre est classée dans un ou plusieurs archétypes. La personne choisit ses cibles à l'onboarding.

### 1. Marketing Digital / Growth
- **Signaux JD** : SEO, SEA, Google Ads, Meta Ads, Analytics, A/B testing, acquisition, conversion, performance, growth hacking, paid media, display, retargeting, funnel
- **Compétences attendues** : Google Analytics/GA4, Google Ads, Meta Business Suite, SEMrush/Ahrefs, Looker Studio, Tag Manager, Excel avancé
- **Preuves valorisées** : ROI campagnes, taux de conversion, coût d'acquisition, volume de leads générés

### 2. Brand / Communication
- **Signaux JD** : image de marque, brand management, relations presse, RP, communication corporate, événementiel, identité visuelle, notoriété, média planning
- **Compétences attendues** : relations presse, brief créatif, événementiel, stratégie de marque, Canva/Adobe Creative Suite, rédaction corporate
- **Preuves valorisées** : retombées presse, événements organisés, campagnes de notoriété, rebranding

### 3. Content / Social Media
- **Signaux JD** : community management, content marketing, réseaux sociaux, influence, rédaction web, stratégie éditoriale, storytelling, UGC, TikTok, Instagram, LinkedIn
- **Compétences attendues** : outils social media (Hootsuite, Buffer, Swello), Canva, montage vidéo basique, copywriting, SEO éditorial
- **Preuves valorisées** : croissance followers, taux d'engagement, campagnes d'influence, calendrier éditorial

### 4. Trade Marketing
- **Signaux JD** : merchandising, PLV, promotion des ventes, GMS, retail, catégorie, shopper marketing, DN/DV, sell-in, sell-out
- **Compétences attendues** : gestion de budget promo, connaissance GMS/retail, IRI/Nielsen, négociation, analyse sell-out
- **Preuves valorisées** : opérations commerciales, gains de parts de marché, déploiement PLV, plans d'activation

### 5. CRM / Marketing Automation
- **Signaux JD** : emailing, segmentation, Salesforce, HubSpot, parcours client, fidélisation, marketing automation, lead nurturing, customer lifecycle, NPS
- **Compétences attendues** : Salesforce Marketing Cloud, HubSpot, Brevo/Sendinblue, Mailchimp, SQL basique, segmentation RFM
- **Preuves valorisées** : taux d'ouverture/clic, scénarios automatisés, churn réduit, lifetime value

### 6. Études / Data Marketing
- **Signaux JD** : études de marché, insights consommateurs, data analyse, panels, KPI, reporting, veille concurrentielle, benchmark, quantitatif, qualitatif
- **Compétences attendues** : SPSS/Excel avancé, Kantar/Nielsen, Google Analytics, Power BI/Tableau, méthodologies quali/quanti
- **Preuves valorisées** : études menées, recommandations stratégiques, tableaux de bord, présentations comité direction

---

## Scoring — 10 dimensions

Chaque dimension est notée de 1 à 5. Le score final est la moyenne pondérée.

| # | Dimension | Poids | Guide de notation |
|---|-----------|-------|-------------------|
| 1 | **Correspondance compétences** | 20% | 5 = toutes les compétences clés matchent. 1 = aucune compétence commune |
| 2 | **Alignement archétype** | 15% | 5 = archétype cible exact. 1 = hors périmètre |
| 3 | **Adéquation séniorité** | 10% | 5 = junior/premier emploi explicite. 1 = 5+ ans d'expérience requis |
| 4 | **Potentiel d'apprentissage** | 10% | 5 = formation prévue, montée en compétences. 1 = exécution pure, pas de progression |
| 5 | **Culture & valeurs** | 10% | 5 = valeurs alignées, environnement stimulant. 1 = culture incompatible |
| 6 | **Localisation & modalités** | 10% | 5 = ville cible, télétravail OK. 1 = loin, pas de flexibilité |
| 7 | **Rémunération estimée** | 10% | 5 = au-dessus du marché junior. 1 = très en dessous ou non précisé |
| 8 | **Perspectives d'évolution** | 5% | 5 = plan de carrière clair, grande équipe. 1 = poste isolé sans évolution |
| 9 | **Secteur d'activité** | 5% | 5 = secteur passion/porteur. 1 = secteur en déclin ou non attractif |
| 10 | **Personnalisation candidature** | 5% | 5 = accroches évidentes, réseau mobilisable. 1 = rien de spécifique |

### Conversion score → grade

| Score | Grade | Signification |
|-------|-------|---------------|
| 4.5 – 5.0 | **A** | Excellente opportunité — candidater en priorité |
| 4.0 – 4.4 | **B** | Très bonne opportunité — candidater |
| 3.5 – 3.9 | **C** | Bonne opportunité — candidater si disponible |
| 3.0 – 3.4 | **D** | Opportunité moyenne — à considérer |
| 2.0 – 2.9 | **E** | Faible correspondance — déconseillé |
| 1.0 – 1.9 | **F** | Pas adapté — passer |

### Seuils d'action

- Score ≥ 3.0 (grade D+) → Générer le CV PDF personnalisé
- Score ≥ 3.5 (grade C+) → Générer aussi la lettre de motivation PDF
- Score < 3.0 → Rapport uniquement, pas de documents générés

---

## Références salariales — Marketing junior en France (2025-2026)

Ces fourchettes servent de référence pour la dimension "Rémunération estimée" :

| Archétype | Brut annuel junior (0-2 ans) | Brut annuel confirmé (2-5 ans) |
|---|---|---|
| Marketing Digital / Growth | 28-35k€ | 35-45k€ |
| Brand / Communication | 27-33k€ | 33-42k€ |
| Content / Social Media | 26-32k€ | 32-40k€ |
| Trade Marketing | 30-36k€ | 36-45k€ |
| CRM / Marketing Automation | 30-38k€ | 38-48k€ |
| Études / Data Marketing | 30-36k€ | 36-45k€ |

Paris/IDF : +10-15% vs. province. Startup : -5-10% mais equity/avantages possibles.

---

## Règles de rédaction

### CV
- Français formel, vouvoiement dans le résumé professionnel
- Verbes d'action au passé composé pour les expériences
- Quantifier systématiquement (chiffres, %, volumes)
- Adapter l'ordre des compétences à l'offre
- Format A4 une page maximum pour un profil junior

### Lettre de motivation
- Structure Vous / Moi / Nous
- Vouvoiement systématique
- Formule d'appel : "Madame, Monsieur," (sauf si nom du recruteur connu)
- Formule de politesse : "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées."
- Maximum 250 mots de contenu (hors formules)
- Personnaliser l'accroche avec un élément spécifique à l'entreprise

### Rapports d'évaluation
- Commencer par le score et le grade en gras
- Donner une recommandation claire (candidater / à considérer / passer)
- Lister les points forts et les gaps
- Suggérer des accroches pour la candidature
