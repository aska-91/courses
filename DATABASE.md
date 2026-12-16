# Modèle de données

Source de vérité : les migrations SQL de `supabase/migrations/`. Ce document les
explique. Toute modification du schéma passe par une **nouvelle** migration
(jamais de modification d'une migration déjà appliquée).

## Conventions

| Sujet | Règle |
|---|---|
| Identifiants | `uuid`, générés **par le client** (création hors ligne possible) ou par `gen_random_uuid()` |
| Appartenance | chaque table métier a `household_id` ; clés étrangères composites `(household_id, x_id)` |
| Synchronisation | `version int` (+1 à chaque modification), `updated_at timestamptz` (horloge serveur), `deleted_at` (suppression logique) — gérés par déclencheurs |
| Auteur | `created_by` = utilisateur connecté (forcé par déclencheur) |
| Montants | `numeric(12,2)` (centimes exacts) ; prix unitaires `numeric(12,4)` ; quantités `numeric(12,3)` |
| Dates | `timestamptz` (stockage UTC) ; fuseau d'affichage du foyer : `households.timezone` (défaut `Europe/Paris`) |
| Unités | domaine `unit_code` : `piece, g, kg, ml, cl, l, paquet, boite, bouteille, sachet, pot, lot, botte, tranche` |
| Noms | pas d'unicité en base (création hors ligne concurrente) ; doublons détectés par l'application |

## Diagramme des relations

```
auth.users ─┬─< household_members >── households ──< household_invitations
            │                            │
            │      ┌─────────────────────┼──────────────────────────────┐
            │      ▼                     ▼                              ▼
            │  categories            stores ──< store_locations     shopping_lists
            │      │                     │                              │
            │      ▼                     │                              ▼
            │  products ──< product_variants                        list_items
            │      │                     │                     (→ product, category, store)
            │      │                     │
            │      ├──< price_observations (→ store, variant)
            │      │
            └──────┴── shopping_trips (→ list, store, shopper) ──< purchases (→ product, variant, category)
```

## Tables (Phase 1)

### `households` — foyers
`id, name, currency (EUR), timezone (Europe/Paris), created_by, created_at, updated_at, version`.
Création/suppression uniquement via `create_household` / `delete_household`.

### `household_members` — membres
Clé `(household_id, user_id)`, `role` (`owner` | `member`), `display_name`, `joined_at`.
Un membre ne peut modifier que son propre nom ; le rôle ne change que via
`transfer_ownership`.

### `household_invitations` — invitations
`code` (8 caractères, unique), `expires_at` (+7 jours), `accepted_by/at`, `revoked_at`.
Lecture par les membres ; écriture uniquement via fonctions.

### `categories` — catégories (rayons)
`name, icon (émoji), color, position`. Dix catégories créées par défaut, modifiables.

### `stores` / `store_locations` — enseignes et magasins
Enseigne (`Lidl`) et, facultativement, magasin précis (`Lidl Montreuil`).
Six enseignes proposées par défaut.

### `products` — produits génériques
`name, search_name (normalisé), category_id, subcategory, default_unit,
default_quantity, is_favorite, suggestions_disabled, notes`.

### `product_variants` — références commerciales
`product_id, brand, label, package_count, package_quantity, package_unit, barcode`.
Ex. *Lait demi-écrémé* → *Marque A, 6 × 1 L* (`package_count=6, package_quantity=1, package_unit=l`).
Permet de comparer des prix sans mélanger des produits différents. Table
créée dès le MVP, interface en phase 2.

### `shopping_lists` — listes
`name, notes, store_id (enseigne habituelle), kind (standard | template), position, archived_at`.

### `list_items` — articles **prévus**
`list_id, product_id, name (affiché), category_id, quantity, unit, store_id,
note, priority (0-2), position, checked, checked_at, checked_by`.
Cocher un article **n'enregistre pas** un achat.

### `shopping_trips` — sessions de courses **réalisées**
`list_id, store_id, store_location_id, store_name (instantané), purchased_at,
total_amount (montant réellement payé), currency, shopper_id, notes`.

### `purchases` — achats **réels**
`trip_id, list_item_id (trace), product_id, variant_id, product_name
(instantané), category_id, category_name (instantané), quantity, unit,
unit_price, total_price, is_promo, promo_note, position`.
Les instantanés garantissent qu'un historique reste exact même si le produit
est renommé, recatégorisé ou supprimé du catalogue.

### `price_observations` — prix relevés
`product_id, variant_id, store_id, store_location_id, observed_at, price,
quantity, unit, is_promo, source (manual | receipt | barcode | import | external), notes`.
Le prix porte sur « quantité × unité » (2,49 € pour 500 g) ; le prix normalisé
(€/kg, €/l, €/unité) est calculé à la lecture (`src/domain/units.ts`).

### Vue `price_history`
Union des prix relevés et des prix payés (`purchases` avec enseigne connue),
`security_invoker` : soumise aux mêmes règles RLS.

## Fonctions (RPC)

| Fonction | Rôle | Droits |
|---|---|---|
| `create_household(name, display_name)` | crée le foyer, le propriétaire, les catégories et enseignes par défaut | utilisateur connecté (5 foyers max) |
| `create_invitation(household)` | génère un code | membre (10 invitations actives max) |
| `accept_invitation(code, display_name)` | rejoint le foyer (idempotent pour un membre) | utilisateur connecté, code valide |
| `revoke_invitation(id)` | annule un code | membre |
| `remove_member(household, user)` | retire un membre | propriétaire |
| `transfer_ownership(household, user)` | transmet la propriété | propriétaire |
| `leave_household(household)` | quitte ; foyer supprimé s'il devient vide | membre |
| `delete_household(household)` | suppression définitive (cascade) | propriétaire |
| `finalize_trip(trip, purchases, done_item_ids)` | valide des courses : atomique et idempotent | membre (RLS appliquée) |

## Sécurité (RLS)

Toutes les tables : RLS **activée et forcée**. Lecture/création/modification
autorisées si `private.is_member(household_id)` ; aucune suppression physique
par le client (`REVOKE DELETE`) ; aucun accès pour le rôle `anon`.
Détails et preuves : `supabase/tests/rls_test.sql` (48 vérifications).

## Index

- synchronisation : `(household_id, updated_at)` sur chaque table synchronisée ;
- listes : `list_items (household_id, list_id) WHERE deleted_at IS NULL` ;
- historique : `shopping_trips (household_id, purchased_at DESC)`, `purchases (household_id, trip_id)`, `(household_id, product_id)` ;
- prix : `price_observations (household_id, product_id, observed_at DESC)` ;
- recherche : `products (household_id, search_name)` ; codes-barres : `product_variants (household_id, barcode)`.

## Tables prévues (phases suivantes)

Ajoutées par de nouvelles migrations, sans modifier les données existantes.

| Table | Phase | Contenu |
|---|---|---|
| `budgets` | 2 | `household_id, month (date), amount numeric(12,2), category_id null` |
| `suggestion_states` | 2 | `product_id, status (snoozed/dismissed), until` — état des suggestions par produit |
| `list_recurrences` | 2 | `list_id (template), rule (hebdomadaire…), next_run_at` |
| `stock_items` | 3 | `product_id, quantity, unit, location (frigo, congélateur, placard), purchased_at, best_before, min_quantity` |
| `stock_movements` | 3 | `stock_item_id, delta, reason (achat, consommation, perte, correction), is_estimate, occurred_at` — distingue confirmé / estimé |
| `receipts` | 4 | photo du ticket (Supabase Storage), texte extrait, statut de vérification |
| `recipes`, `recipe_ingredients`, `meal_plans` | 4 | recettes, ingrédients (→ produits), planning |

## Format d'export

Réglages › Mes données › *Tout exporter (JSON)* :

```json
{
  "format": "courses-export",
  "version": 1,
  "exported_at": "2026-12-16T10:00:00.000Z",
  "household": { "id": "…", "name": "…" },
  "members": [ … ],
  "tables": { "categories": [ … ], "products": [ … ], "purchases": [ … ], … }
}
```

Les objets ont exactement les colonnes de la base : l'import (prévu, TODO)
et la migration vers un autre PostgreSQL sont directs. Un export CSV des achats
(séparateur `;`, décimales à la virgule) est aussi proposé pour les tableurs.
