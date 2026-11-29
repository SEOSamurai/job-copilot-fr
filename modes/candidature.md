# Mode : Aide à la candidature

Aide la personne à remplir un formulaire de candidature en ligne.

## Commande

`/job candidature` → active l'assistance au remplissage

## Fonctionnement

Ce mode est un assistant conversationnel. La personne navigue sur le site de candidature et demande de l'aide pour chaque champ.

### Champs courants et comment les remplir

| Champ | Source |
|-------|--------|
| Nom, Prénom | `config/profile.yml` |
| Email, Téléphone | `config/profile.yml` |
| CV (upload) | Indiquer le fichier dans `output/` |
| Lettre de motivation | Indiquer le fichier dans `output/` ou générer |
| Prétentions salariales | `config/profile.yml` + rapport d'évaluation |
| Disponibilité | Demander à la personne |
| Message au recruteur | Rédiger un message court et personnalisé |

### Questions ouvertes fréquentes

Pour les questions ouvertes des formulaires, proposer des réponses courtes et percutantes :

- **"Pourquoi souhaitez-vous rejoindre notre entreprise ?"** → Utiliser le Bloc F du rapport
- **"Décrivez une réalisation dont vous êtes fière"** → STAR court basé sur le CV
- **"Quelles sont vos prétentions salariales ?"** → Fourchette du profil + justification marché
- **"Quelle est votre disponibilité ?"** → Demander à la personne

### Réponses à choix multiples

Pour les questions à choix (niveau d'anglais, permis, etc.) :
- Consulter le profil pour répondre
- Demander à la personne en cas de doute

## Règles

- Ne jamais soumettre le formulaire automatiquement
- Toujours montrer la réponse proposée avant que la personne la copie
- Adapter le ton au formulaire (formel/informel selon l'entreprise)
- Respecter les limites de caractères indiquées
- Mettre à jour le tracker en statut `postulée` quand la personne confirme avoir soumis
