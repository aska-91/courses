# Architecture technique

Ce document décrit les choix techniques de **Courses**, leurs justifications et
leurs limites. Il est la référence pour toute évolution du projet.

## 1. Vue d'ensemble

```
┌──────────────────────── Téléphone / ordinateur ────────────────────────┐
│  PWA React (Vite)                                                      │
│   ├─ Interface (src/features, src/ui) ── lit ──► IndexedDB (Dexie)     │
│   │        │ écrit (optimiste)                       ▲                 │
│   │        ▼                                         │ applique        │
│   ├─ LocalRepo : ligne locale + entrée « outbox » (même transaction)   │
│   └─ SyncEngine : PUSH outbox ──► Supabase ──► PULL depuis curseur ────┘
│   Service worker (Workbox) : coquille applicative en cache (hors ligne)│
└──────────────────────────────────┬─────────────────────────────────────┘
                                   │ HTTPS (REST PostgREST) + WebSocket (Realtime)
┌──────────────────────────────────▼─────────────────────────────────────┐
│  Supabase (offre gratuite)                                              │
│   ├─ Auth (e-mail + mot de passe, jetons JWT)                           │
│   ├─ PostgreSQL : schéma, contraintes, déclencheurs, RLS par foyer      │
│   ├─ Fonctions SQL : create_household, invitations, finalize_trip…      │
│   └─ Realtime : notifications de changement filtrées par RLS            │
└─────────────────────────────────────────────────────────────────────────┘
Hébergement statique : Vercel (ou Netlify), HTTPS automatique.
```

L'application est **local-first** : l'interface lit et écrit uniquement dans
la base locale du navigateur (IndexedDB). Le réseau ne sert qu'à synchroniser.
Conséquences : affichage instantané, fonctionnement identique en ligne et hors
ligne, aucune perte si l'application est fermée pendant une écriture.

## 2. Choix technologiques

| Besoin | Choix | Justification |
|---|---|---|
| Interface | React 19 + TypeScript strict | Écosystème mûr, typage fort (`strict`, `noUncheckedIndexedAccess`). |
| Outillage | Vite 8 | Build rapide, plugin PWA de référence. |
| Styles | Tailwind CSS 4 | Pas de CSS à maintenir, design cohérent, poids final faible (~6 Ko gzip). |
| Routage | React Router | Standard, URLs partageables (`/listes/:id`). |
| Base locale | Dexie 4 (IndexedDB) | Requêtes indexées, transactions, `useLiveQuery` pour une UI réactive. |
| Serveur | Supabase | Auth + PostgreSQL + RLS + temps réel dans une offre gratuite suffisante pour un foyer ; open source et auto-hébergeable (pas d'enfermement). |
| PWA | vite-plugin-pwa (Workbox) | Manifeste, service worker et mises à jour gérés de façon fiable. |
| Tests | Vitest, fake-indexeddb, psql, Playwright | Unitaires, scénarios de synchronisation, droits SQL, navigateur réel. |

Dépendances d'exécution : **6** (react, react-dom, react-router, supabase-js,
dexie, dexie-react-hooks). Aucune bibliothèque d'icônes ou de composants : les
icônes sont des tracés SVG inline (`src/ui/Icon.tsx`).

**Pourquoi pas une synchronisation « clé en main »** (PowerSync, ElectricSQL,
RxDB…) ? Elles ajoutent un service supplémentaire (souvent payant au-delà d'un
quota) ou une complexité importante. Le besoin (2 à quelques utilisateurs, des
milliers de lignes) est couvert par ~400 lignes de code de synchronisation
testées, lisibles et maîtrisées.

## 3. Structure des répertoires

```
courses/
├─ index.html, vite.config.ts, tsconfig.json
├─ public/                 icônes PWA (générées : npm run icons)
├─ src/
│  ├─ main.tsx             point d'entrée
│  ├─ app/                 session (auth, foyer actif), mise en page, routes, mises à jour PWA
│  ├─ domain/              logique métier PURE (aucune dépendance) : unités, montants,
│  │                       saisie rapide, catégories, recherche, prix — 100 % testée
│  ├─ data/                base locale (Dexie), écritures (LocalRepo), requêtes, catalogue,
│  │                       validation des courses, export
│  ├─ sync/                moteur de synchronisation, fusion, accès Supabase, temps réel
│  ├─ features/            écrans, par domaine (auth, lists, shopping, trips, products, settings…)
│  ├─ ui/                  composants réutilisables (boutons, champs, feuilles, notifications)
│  └─ lib/                 client Supabase, messages d'erreur
├─ supabase/
│  ├─ config.jsonc         configuration du Supabase local (CLI)
│  ├─ migrations/          migrations SQL versionnées (source de vérité du schéma)
│  └─ tests/               tests SQL des droits d'accès (npm run test:db)
├─ e2e/                    scénario navigateur complet (npm run test:e2e)
├─ scripts/                utilitaires (génération des icônes)
└─ .github/workflows/      intégration continue
```

Règle de dépendance : `domain` ne dépend de rien ; `data`/`sync` dépendent de
`domain` ; `features` dépend de tout le reste ; `ui` ne dépend que de React.

## 4. Modèle de données

Voir [DATABASE.md](DATABASE.md). Points structurants :

- toutes les données appartiennent à un **foyer** (`household_id`) ;
- clés étrangères **composites** `(household_id, id)` : impossible de relier une
  ligne à celle d'un autre foyer, même avec une requête fabriquée ;
- colonnes de synchronisation sur chaque table : `version`, `updated_at`
  (horloge serveur), `deleted_at` (suppression logique) ;
- **prévu** (liste) ≠ **acheté** (`shopping_trips` + `purchases`) ; les achats
  conservent un instantané (nom, catégorie, enseigne) indépendant du catalogue.

## 5. Stratégie de synchronisation

### Écriture locale
`LocalRepo` écrit la ligne dans IndexedDB **et** ajoute une entrée à la file
`outbox` dans **la même transaction**. Une modification est donc soit
entièrement enregistrée, soit pas du tout. Chaque entrée de mise à jour
contient : les champs modifiés (`patch`), leur valeur précédente (`base`) et la
version serveur connue (`baseVersion`).

### Envoi (PUSH)
Les entrées sont envoyées **dans l'ordre** :
- **insertion** : `upsert … ON CONFLICT DO NOTHING` sur l'identifiant (UUID
  généré par le client) → un renvoi après une réponse perdue ne crée pas de
  doublon ;
- **mise à jour** : `UPDATE … WHERE id = ? AND version = ?` (verrou
  optimiste). Si la version a changé, la ligne serveur est relue et une
  **fusion à trois voies par champ** est faite (`src/sync/merge.ts`) :
  - champ non modifié par l'autre → appliqué ;
  - même valeur des deux côtés → rien à faire ;
  - même champ modifié différemment → **conflit** : la valeur serveur (déjà vue
    par l'autre membre) est conservée et le conflit est **enregistré et montré**
    (Réglages › Synchronisation) avec l'option « Réappliquer ma valeur » ;
- **suppression** : suppression logique (`deleted_at`), elle l'emporte sur une
  modification concurrente ; une modification d'un élément supprimé par l'autre
  membre est signalée ;
- **validation des courses** : appel de `finalize_trip`, **atomique** (session +
  achats + retrait des articles en une transaction) et **idempotent** (rejouable
  sans doublon).

Erreurs : réseau/session expirée → on réessaie plus tard ; refus définitif
(droits, contrainte) → l'entrée est retirée, l'état serveur rétabli et un
message est affiché. Rien n'est jamais écrasé en silence.

Exemple : Alice (hors ligne) passe le lait de 6 à 8 pendant que Bob le coche →
les deux modifications portent sur des champs différents, le résultat est
« 8, coché » sur les deux téléphones, sans conflit.

### Réception (PULL)
Pour chaque table : lignes dont `updated_at` (horloge **serveur**) est
postérieur au dernier curseur, moins une marge de 60 s (transactions
concurrentes), paginées. Les modifications locales encore en attente sont
réappliquées par-dessus les lignes reçues : une synchronisation entrante ne
masque jamais une saisie non encore envoyée.

### Déclencheurs
Écriture locale (regroupée sur 400 ms), retour du réseau, retour au premier
plan, événement **Realtime** (Supabase diffuse les changements du foyer, filtrés
par RLS ; l'événement déclenche simplement un PULL), et toutes les 60 s par
sécurité.

## 6. Stratégie hors ligne

| Élément | Hors ligne |
|---|---|
| Ouverture de l'application | ✅ coquille en cache (service worker), session conservée |
| Listes, articles, cocher, mode courses | ✅ lecture et écriture complètes |
| Validation des courses, historique, prix, catalogue | ✅ (envoyés au retour du réseau) |
| Catégories, enseignes | ✅ |
| Création de compte, connexion, invitations, gestion des membres, renommer le foyer | ❌ nécessite le réseau |

La base locale est **propre à chaque utilisateur** (`courses-<id>`) : aucun
mélange si deux comptes utilisent le même appareil. L'application demande un
**stockage persistant** (`navigator.storage.persist()`).

## 7. Sécurité

- Authentification Supabase (mots de passe hachés côté serveur, JWT courts
  rafraîchis automatiquement).
- **Row Level Security** activée et **forcée** sur toutes les tables : un
  utilisateur ne voit et ne modifie que les données des foyers dont il est
  membre (`private.is_member`). Aucun accès anonyme.
- Opérations sensibles (créer un foyer, inviter, rejoindre, retirer un membre,
  supprimer un foyer) uniquement via des fonctions SQL qui vérifient les droits.
- Suppression physique interdite au client ; `household_id`, `id`,
  `created_by`, `version` protégés par déclencheurs.
- Validation des entrées en base (contraintes `CHECK` : longueurs, montants
  positifs, unités autorisées, formats) et dans l'interface.
- Le client ne contient que l'URL et la clé **publique** Supabase. Aucune clé
  secrète dans le code ni dans Git (`.env*` ignorés).
- Codes d'invitation : 8 caractères aléatoires (CSPRNG), usage unique,
  expiration 7 jours, révocables.
- En-têtes HTTP de sécurité (`vercel.json`, `netlify.toml`).
- 48 tests SQL vérifient ces règles (`supabase/tests/rls_test.sql`), dont
  l'isolation entre foyers.

## 8. Hébergement et coûts

| Service | Offre | Remarques |
|---|---|---|
| Vercel (ou Netlify) | Gratuite (usage personnel) | HTTPS, déploiement automatique à chaque push. |
| Supabase | Gratuite | 500 Mo de base, 50 000 utilisateurs actifs/mois, temps réel inclus. Largement suffisant pour des années d'historique d'un foyer (quelques Mo par an). |

Aucun service payant obligatoire.

## 9. Limitations importantes

**iPhone (iOS/Safari)**
- Installation uniquement via *Partager › Sur l'écran d'accueil* (pas de bouton
  d'installation automatique). Depuis iOS 16.4, Chrome et Edge le permettent aussi.
- L'application installée a un **stockage séparé** de Safari : il faut se
  reconnecter une fois dans l'application installée. C'est aussi pourquoi
  l'invitation passe par un **code** saisi dans l'application, et la connexion
  par mot de passe (un lien magique s'ouvrirait dans Safari, pas dans l'app).
- Pas de synchronisation en arrière-plan : les changements sont envoyés quand
  l'application est ouverte (au premier plan).
- Safari peut effacer les données d'un site **non installé** inutilisé
  pendant 7 jours ; l'installation sur l'écran d'accueil évite ce cas. Les
  données du serveur ne sont jamais affectées : seules des modifications hors
  ligne non encore envoyées pourraient l'être.
- Notifications push : possibles seulement pour une PWA installée (iOS 16.4+),
  non utilisées dans le MVP.

**Hors ligne**
- Le premier lancement et la connexion nécessitent le réseau.
- Une session expirée depuis longtemps (plusieurs semaines sans réseau) devra
  être renouvelée ; les modifications locales restent conservées en attendant.

**Supabase gratuit**
- Un projet **sans aucune activité pendant 7 jours est mis en pause** ; il se
  réactive en un clic depuis le tableau de bord (données conservées). Un usage
  hebdomadaire suffit à l'éviter.
- Pas de sauvegarde automatique téléchargeable sur l'offre gratuite →
  utilisez l'export JSON de l'application (Réglages › Mes données) et/ou
  `pg_dump` (voir README).
- E-mails d'authentification limités (quelques envois par heure) avec le
  service intégré : suffisant pour un foyer.

**Synchronisation**
- Les horodatages `updated_at` utilisent l'horloge serveur : l'heure des
  téléphones n'influe pas sur l'ordre. La marge de 60 s couvre les transactions
  concurrentes ; « Tout relire depuis le serveur » permet une resynchronisation
  complète.
- Deux créations hors ligne d'un même produit (« Tomates ») donnent deux
  fiches ; la fusion de doublons est prévue (TODO).

## 10. Évolutivité

- Nouvelles tables : nouvelle migration SQL + ajout à `SYNCED_TABLES` +
  nouvelle version du schéma Dexie. Le moteur de synchronisation est générique.
- Les phases 2 à 4 (statistiques, suggestions, stocks, budget…) reposent sur
  les données déjà collectées (`purchases`, `price_observations`) : aucune
  refonte nécessaire.
- Sources de prix externes : la colonne `price_observations.source` les
  distingue déjà (`external`, `import`, `receipt`, `barcode`).
