# Courses

Application web installable (PWA) pour gérer les courses d'un foyer : listes
partagées et synchronisées en temps réel, mode courses à une main, validation
des achats avec les prix réellement payés, historique, prix par enseigne.
Fonctionne hors ligne. Interface entièrement en français.

> Documentation : [ARCHITECTURE.md](ARCHITECTURE.md) · [DATABASE.md](DATABASE.md) ·
> [ROADMAP.md](ROADMAP.md) · [TODO.md](TODO.md)

## Fonctionnalités (phase 1)

- Comptes individuels, foyer partagé, invitation par code.
- Listes multiples, modèles réutilisables, ajout rapide en langage naturel
  (« 2 kg tomates »), autocomplétion, produits fréquents, regroupement par
  rayon ou par enseigne, priorités, notes.
- Synchronisation automatique entre téléphones ; modifications simultanées
  fusionnées champ par champ, conflits signalés (jamais d'écrasement silencieux).
- Mode courses plein écran, grandes cases, écran maintenu allumé.
- Validation des courses : quantités et prix payés, articles hors liste,
  montant du ticket ; historique consultable et corrigeable.
- Catalogue produits, détection de doublons, prix relevés et prix payés par
  enseigne, normalisés au kg / litre / unité.
- Hors ligne complet pour les listes et les courses ; envoi au retour du réseau.
- Export JSON (complet) et CSV (achats).

## Démarrage en local (développement)

Prérequis : Node.js 22+, Docker (pour le Supabase local).

```bash
npm install
```

```bash
npx supabase start
```

La commande affiche l'URL de l'API et la clé « Publishable ». Créez `.env.local` :

```bash
cp .env.example .env.local
```

puis renseignez `VITE_SUPABASE_URL=http://127.0.0.1:54321` et
`VITE_SUPABASE_PUBLISHABLE_KEY=<clé affichée>`.

```bash
npm run dev
```

Ouvrez http://localhost:5173. En local, les e-mails (confirmation, mot de
passe oublié) sont visibles sur http://127.0.0.1:54324.

### Tests

| Commande | Contenu | Prérequis |
|---|---|---|
| `npm test` | 57 tests unitaires et scénarios de synchronisation | — |
| `npm run typecheck` | TypeScript strict | — |
| `npm run test:db` | 48 tests SQL des droits d'accès (RLS, isolation des foyers) | Supabase local |
| `npm run test:integration` | synchronisation réelle à deux utilisateurs + temps réel | Supabase local, variables `SUPABASE_TEST_URL`, `SUPABASE_TEST_KEY` |
| `npm run test:e2e` | scénario complet dans Chromium (2 téléphones + 1 foyer étranger) | Supabase local, `npm run build` puis `npx vite preview --port 4173` |

```bash
SUPABASE_TEST_URL=http://127.0.0.1:54321 SUPABASE_TEST_KEY=<clé publishable> npm run test:integration
```

---

## Mise en service (production)

Tout est gratuit. Comptez 20 minutes. Rien n'a encore été déployé : les étapes
ci-dessous se font avec **vos** comptes.

### 1. Récupérer le code sur la branche principale

Le travail est sur la branche `claude/youthful-edison-a6zxfs`. Fusionnez-la dans
`main` (pull request sur GitHub), car Vercel déploie `main`.

### 2. Créer la base Supabase

1. Créez un compte sur https://supabase.com puis **New project** :
   nom `courses`, région **West EU (Paris)**, mot de passe de base de données
   robuste (conservez-le dans un gestionnaire de mots de passe).
2. **SQL Editor** › *New query* : collez tout le contenu de
   `supabase/migrations/20261216000100_init_schema.sql`, puis **Run**.
   (Alternative en ligne de commande : `npx supabase login`, `npx supabase link
   --project-ref <ref>`, `npx supabase db push`.)
3. **Authentication › Sign In / Providers › Email** : laissez *Email* activé.
   *Confirm email* : activé (recommandé) ou désactivé pour simplifier.
4. **Project Settings › API Keys** : notez l'**URL du projet** et la clé
   **Publishable** (`sb_publishable_…`, ou l'ancienne clé `anon`).
   ⚠️ Ne copiez jamais la clé *secret* / *service_role* dans l'application.

### 3. Déployer sur Vercel

1. Créez un compte sur https://vercel.com avec votre compte GitHub.
2. **Add New › Project** › importez le dépôt `courses`. Le framework *Vite*
   est détecté (la configuration est dans `vercel.json`).
3. **Environment Variables** :
   - `VITE_SUPABASE_URL` = URL du projet Supabase
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = clé Publishable
4. **Deploy**. Notez l'adresse obtenue, par ex. `https://courses-xxx.vercel.app`.
5. Retour dans Supabase › **Authentication › URL Configuration** :
   - *Site URL* : `https://courses-xxx.vercel.app`
   - *Redirect URLs* : ajoutez `https://courses-xxx.vercel.app/**`
6. Vérifiez : ouvrez l'adresse, créez votre compte, créez le foyer, ajoutez un
   article. (Netlify fonctionne aussi : `netlify.toml` est fourni.)

### 4. Ouvrir et installer sur le téléphone

- **iPhone** : ouvrez l'adresse dans Safari › bouton **Partager** › **Sur l'écran
  d'accueil** › Ajouter. Ouvrez l'icône et **connectez-vous à nouveau** (l'app
  installée a son propre stockage).
- **Android** : ouvrez l'adresse dans Chrome › **Installer** (bannière ou menu ⋮ ›
  *Installer l'application*).
- L'application rappelle ces étapes dans **Réglages › Installer sur le téléphone**.

### 5. Inviter la deuxième personne

1. **Réglages › Foyer et membres › Générer un code d'invitation**, puis
   l'icône de partage (SMS, WhatsApp…). Le code est valable 7 jours, une fois.
2. L'autre personne ouvre l'adresse, installe l'application, crée son compte,
   choisit **Rejoindre un foyer** et saisit le code.
3. Les listes apparaissent sur les deux téléphones et se synchronisent en
   temps réel.

### 6. Mettre à jour l'application

Chaque modification fusionnée dans `main` est redéployée automatiquement par
Vercel. Sur les téléphones, un bandeau « Une nouvelle version est disponible ›
Mettre à jour » apparaît ; les données ne sont pas touchées.
Évolution du schéma : appliquer la nouvelle migration de `supabase/migrations/`
dans Supabase **avant** de fusionner le code qui l'utilise.

### 7. Sauvegardes

- Depuis l'application : **Réglages › Mes données › Tout exporter (JSON)**.
- Copie complète de la base (avec la chaîne de connexion du bouton *Connect*
  de Supabase) :

```bash
pg_dump "postgresql://postgres.[ref]:[mot-de-passe]@[hôte]:5432/postgres" --schema=public --no-owner -f courses-sauvegarde.sql
```

L'offre gratuite de Supabase met en pause un projet inactif pendant 7 jours :
il se réactive en un clic depuis le tableau de bord, sans perte de données.

## Sécurité et confidentialité

- Données isolées par foyer au niveau de la base (Row Level Security), testées.
- Seules l'URL et la clé publique Supabase sont dans l'application ; aucun
  secret dans le dépôt (`.env*` ignorés par Git).
- Suppression : quitter le foyer, ou le supprimer (propriétaire) depuis
  **Réglages › Foyer et membres**. La suppression d'un compte de connexion se fait
  dans Supabase › *Authentication › Users*.

## Données de démonstration

Aucune donnée fictive n'est insérée en production. Les tests utilisent des
utilisateurs clairement fictifs (`alice@test.invalid`, `…@example.com`) dans des
transactions annulées ou une base locale jetable.
