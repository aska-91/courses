-- =============================================================================
-- Courses — schéma initial (Phase 1 / MVP)
--
-- Principes :
--   * Toutes les données métier appartiennent à un foyer (household_id).
--   * Les clés étrangères entre tables métier sont COMPOSITES
--     (household_id, id) : une ligne ne peut jamais référencer une ligne
--     d'un autre foyer, même si un client malveillant fabrique la requête.
--   * Les lignes synchronisées portent : version (verrou optimiste),
--     updated_at (curseur de synchronisation), deleted_at (suppression logique
--     propagée aux autres appareils).
--   * Aucune contrainte d'unicité sur les noms (produits, catégories…) :
--     deux téléphones hors ligne doivent pouvoir créer « Tomates » sans
--     bloquer la synchronisation. Les doublons sont détectés côté application.
--   * Montants : numeric(12,2) ; prix unitaires : numeric(12,4) ;
--     quantités : numeric(12,3). Jamais de float pour l'argent.
--   * Dates : timestamptz (UTC en base), fuseau du foyer pour l'affichage.
-- =============================================================================

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- -----------------------------------------------------------------------------
-- Unités
-- -----------------------------------------------------------------------------
create domain public.unit_code as text
  check (value in (
    'piece', 'g', 'kg', 'ml', 'cl', 'l',
    'paquet', 'boite', 'bouteille', 'sachet', 'pot', 'lot', 'botte', 'tranche'
  ));

comment on domain public.unit_code is
  'Unités autorisées. Masse : g, kg. Volume : ml, cl, l. Comptage : piece et unités de conditionnement (non convertibles entre elles).';

-- -----------------------------------------------------------------------------
-- Fonctions utilitaires (schéma private, non exposé par l'API)
-- -----------------------------------------------------------------------------

-- Avant INSERT : horodatage serveur, version 1, auteur = utilisateur connecté.
create or replace function private.on_insert_row()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.created_at := coalesce(new.created_at, clock_timestamp());
  new.updated_at := clock_timestamp();
  new.version := 1;
  if auth.uid() is not null then
    new.created_by := auth.uid();
  end if;
  return new;
end;
$$;

-- Avant UPDATE : version + 1, updated_at serveur, champs immuables protégés.
create or replace function private.on_update_row()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
     or new.household_id is distinct from old.household_id then
    raise exception 'Champs immuables (id, household_id)' using errcode = '42501';
  end if;
  new.created_at := old.created_at;
  new.created_by := old.created_by;
  new.version := old.version + 1;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

revoke all on all functions in schema private from public;

-- -----------------------------------------------------------------------------
-- Foyers et membres
-- -----------------------------------------------------------------------------
create table public.households (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  currency    char(3) not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  timezone    text not null default 'Europe/Paris' check (char_length(timezone) between 1 and 64),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  version     integer not null default 1
);

create table public.household_members (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  role         text not null default 'member' check (role in ('owner', 'member')),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 60),
  joined_at    timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (household_id, user_id)
);
create index household_members_user_idx on public.household_members (user_id);

-- Appartenance au foyer : SECURITY DEFINER pour éviter la récursion RLS
-- sur household_members.
create or replace function private.is_member(p_household uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.household_members m
    where m.household_id = p_household
      and m.user_id = (select auth.uid())
  );
$$;

create or replace function private.is_owner(p_household uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.household_members m
    where m.household_id = p_household
      and m.user_id = (select auth.uid())
      and m.role = 'owner'
  );
$$;

revoke all on function private.is_member(uuid) from public;
revoke all on function private.is_owner(uuid) from public;
grant execute on function private.is_member(uuid) to authenticated;
grant execute on function private.is_owner(uuid) to authenticated;

create table public.household_invitations (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  code         text not null unique check (code ~ '^[A-Z0-9]{8}$'),
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default (now() + interval '7 days'),
  accepted_by  uuid references auth.users (id) on delete set null,
  accepted_at  timestamptz,
  revoked_at   timestamptz
);
create index household_invitations_household_idx on public.household_invitations (household_id);

-- -----------------------------------------------------------------------------
-- Macro : colonnes communes des tables synchronisées
--   id, household_id, created_by, created_at, updated_at, version, deleted_at
-- (écrites explicitement dans chaque table pour rester lisibles)
-- -----------------------------------------------------------------------------

-- Catégories (personnalisables)
create table public.categories (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 60),
  icon         text check (char_length(icon) <= 16),
  color        text check (color ~ '^#[0-9a-fA-F]{6}$'),
  position     integer not null default 0,
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  version      integer not null default 1,
  deleted_at   timestamptz,
  unique (household_id, id)
);

-- Enseignes (Carrefour, Lidl…)
create table public.stores (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 60),
  color        text check (color ~ '^#[0-9a-fA-F]{6}$'),
  position     integer not null default 0,
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  version      integer not null default 1,
  deleted_at   timestamptz,
  unique (household_id, id)
);

-- Magasins physiques d'une enseigne (facultatif)
create table public.store_locations (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  store_id     uuid not null,
  name         text not null check (char_length(btrim(name)) between 1 and 80),
  address      text check (char_length(address) <= 200),
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  version      integer not null default 1,
  deleted_at   timestamptz,
  unique (household_id, id),
  foreign key (household_id, store_id) references public.stores (household_id, id) on delete cascade
);

-- Produits génériques (« Lait demi-écrémé »)
create table public.products (
  id                   uuid primary key default gen_random_uuid(),
  household_id         uuid not null references public.households (id) on delete cascade,
  name                 text not null check (char_length(btrim(name)) between 1 and 120),
  search_name          text not null default '',
  category_id          uuid,
  subcategory          text check (char_length(subcategory) <= 60),
  default_unit         public.unit_code not null default 'piece',
  default_quantity     numeric(12,3) check (default_quantity > 0),
  is_favorite          boolean not null default false,
  suggestions_disabled boolean not null default false,
  notes                text check (char_length(notes) <= 1000),
  created_by           uuid references auth.users (id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  version              integer not null default 1,
  deleted_at           timestamptz,
  unique (household_id, id),
  foreign key (household_id, category_id) references public.categories (household_id, id) on delete set null (category_id)
);
create index products_search_idx on public.products (household_id, search_name);

-- Références commerciales (« Lait demi-écrémé marque A, 6 × 1 L »)
create table public.product_variants (
  id               uuid primary key default gen_random_uuid(),
  household_id     uuid not null references public.households (id) on delete cascade,
  product_id       uuid not null,
  brand            text check (char_length(brand) <= 80),
  label            text check (char_length(label) <= 120),
  package_count    integer not null default 1 check (package_count between 1 and 1000),
  package_quantity numeric(12,3) check (package_quantity > 0),
  package_unit     public.unit_code,
  barcode          text check (barcode ~ '^[0-9]{6,14}$'),
  notes            text check (char_length(notes) <= 1000),
  created_by       uuid references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  version          integer not null default 1,
  deleted_at       timestamptz,
  unique (household_id, id),
  foreign key (household_id, product_id) references public.products (household_id, id) on delete cascade,
  check ((package_quantity is null) = (package_unit is null))
);
create index product_variants_product_idx on public.product_variants (household_id, product_id);
create index product_variants_barcode_idx on public.product_variants (household_id, barcode) where barcode is not null;

-- -----------------------------------------------------------------------------
-- Listes de courses
-- -----------------------------------------------------------------------------
create table public.shopping_lists (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 80),
  notes        text check (char_length(notes) <= 1000),
  store_id     uuid,
  kind         text not null default 'standard' check (kind in ('standard', 'template')),
  position     integer not null default 0,
  archived_at  timestamptz,
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  version      integer not null default 1,
  deleted_at   timestamptz,
  unique (household_id, id),
  foreign key (household_id, store_id) references public.stores (household_id, id) on delete set null (store_id)
);

create table public.list_items (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  list_id      uuid not null,
  product_id   uuid,
  name         text not null check (char_length(btrim(name)) between 1 and 120),
  category_id  uuid,
  quantity     numeric(12,3) check (quantity > 0),
  unit         public.unit_code,
  store_id     uuid,
  note         text check (char_length(note) <= 500),
  priority     smallint not null default 0 check (priority between 0 and 2),
  position     double precision not null default 0,
  checked      boolean not null default false,
  checked_at   timestamptz,
  checked_by   uuid references auth.users (id) on delete set null,
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  version      integer not null default 1,
  deleted_at   timestamptz,
  unique (household_id, id),
  foreign key (household_id, list_id) references public.shopping_lists (household_id, id) on delete cascade,
  foreign key (household_id, product_id) references public.products (household_id, id) on delete set null (product_id),
  foreign key (household_id, category_id) references public.categories (household_id, id) on delete set null (category_id),
  foreign key (household_id, store_id) references public.stores (household_id, id) on delete set null (store_id)
);
create index list_items_list_idx on public.list_items (household_id, list_id) where deleted_at is null;

-- -----------------------------------------------------------------------------
-- Courses effectuées (sessions d'achat) et achats réels
-- -----------------------------------------------------------------------------
create table public.shopping_trips (
  id                uuid primary key default gen_random_uuid(),
  household_id      uuid not null references public.households (id) on delete cascade,
  list_id           uuid,
  store_id          uuid,
  store_location_id uuid,
  store_name        text check (char_length(store_name) <= 60),  -- instantané
  purchased_at      timestamptz not null default now(),
  total_amount      numeric(12,2) check (total_amount >= 0),     -- montant réellement payé
  currency          char(3) not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  shopper_id        uuid references auth.users (id) on delete set null,
  notes             text check (char_length(notes) <= 1000),
  created_by        uuid references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  version           integer not null default 1,
  deleted_at        timestamptz,
  unique (household_id, id),
  foreign key (household_id, list_id) references public.shopping_lists (household_id, id) on delete set null (list_id),
  foreign key (household_id, store_id) references public.stores (household_id, id) on delete set null (store_id),
  foreign key (household_id, store_location_id) references public.store_locations (household_id, id) on delete set null (store_location_id)
);
create index shopping_trips_date_idx on public.shopping_trips (household_id, purchased_at desc);

create table public.purchases (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households (id) on delete cascade,
  trip_id       uuid not null,
  list_item_id  uuid,               -- trace, sans clé étrangère (l'élément peut disparaître)
  product_id    uuid,
  variant_id    uuid,
  product_name  text not null check (char_length(btrim(product_name)) between 1 and 120), -- instantané
  category_id   uuid,
  category_name text check (char_length(category_name) <= 60),                           -- instantané
  quantity      numeric(12,3) not null check (quantity > 0),
  unit          public.unit_code not null default 'piece',
  unit_price    numeric(12,4) check (unit_price >= 0),
  total_price   numeric(12,2) check (total_price >= 0),
  is_promo      boolean not null default false,
  promo_note    text check (char_length(promo_note) <= 200),
  position      integer not null default 0,
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       integer not null default 1,
  deleted_at    timestamptz,
  unique (household_id, id),
  foreign key (household_id, trip_id) references public.shopping_trips (household_id, id) on delete cascade,
  foreign key (household_id, product_id) references public.products (household_id, id) on delete set null (product_id),
  foreign key (household_id, variant_id) references public.product_variants (household_id, id) on delete set null (variant_id),
  foreign key (household_id, category_id) references public.categories (household_id, id) on delete set null (category_id)
);
create index purchases_trip_idx on public.purchases (household_id, trip_id);
create index purchases_product_idx on public.purchases (household_id, product_id) where product_id is not null;

-- -----------------------------------------------------------------------------
-- Prix observés (saisie manuelle, ticket, import…)
-- Le prix porte sur « quantity unit » : 2,49 € pour 500 g, 1,20 € pour 1 pièce.
-- Le prix normalisé (€/kg, €/l, €/unité) est calculé à la lecture.
-- -----------------------------------------------------------------------------
create table public.price_observations (
  id                uuid primary key default gen_random_uuid(),
  household_id      uuid not null references public.households (id) on delete cascade,
  product_id        uuid not null,
  variant_id        uuid,
  store_id          uuid not null,
  store_location_id uuid,
  observed_at       timestamptz not null default now(),
  price             numeric(12,2) not null check (price >= 0),
  quantity          numeric(12,3) not null default 1 check (quantity > 0),
  unit              public.unit_code not null default 'piece',
  is_promo          boolean not null default false,
  source            text not null default 'manual'
                      check (source in ('manual', 'receipt', 'barcode', 'import', 'external')),
  notes             text check (char_length(notes) <= 500),
  created_by        uuid references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  version           integer not null default 1,
  deleted_at        timestamptz,
  unique (household_id, id),
  foreign key (household_id, product_id) references public.products (household_id, id) on delete cascade,
  foreign key (household_id, variant_id) references public.product_variants (household_id, id) on delete set null (variant_id),
  foreign key (household_id, store_id) references public.stores (household_id, id) on delete cascade,
  foreign key (household_id, store_location_id) references public.store_locations (household_id, id) on delete set null (store_location_id)
);
create index price_observations_product_idx on public.price_observations (household_id, product_id, observed_at desc);

-- Historique de prix unifié : prix saisis + prix payés lors des courses.
-- security_invoker : la vue applique les règles RLS de l'utilisateur.
create view public.price_history
with (security_invoker = true) as
  select o.id, o.household_id, o.product_id, o.variant_id, o.store_id,
         o.observed_at, o.price, o.quantity, o.unit, o.is_promo,
         o.source, null::uuid as purchase_id
  from public.price_observations o
  where o.deleted_at is null
  union all
  select p.id, p.household_id, p.product_id, p.variant_id, t.store_id,
         t.purchased_at, p.total_price, p.quantity, p.unit, p.is_promo,
         'purchase'::text, p.id
  from public.purchases p
  join public.shopping_trips t on t.household_id = p.household_id and t.id = p.trip_id
  where p.deleted_at is null and t.deleted_at is null
    and p.product_id is not null and t.store_id is not null
    and p.total_price is not null;

-- -----------------------------------------------------------------------------
-- Index de synchronisation (curseur updated_at par foyer)
-- -----------------------------------------------------------------------------
create index categories_sync_idx         on public.categories         (household_id, updated_at);
create index stores_sync_idx             on public.stores             (household_id, updated_at);
create index store_locations_sync_idx    on public.store_locations    (household_id, updated_at);
create index products_sync_idx           on public.products           (household_id, updated_at);
create index product_variants_sync_idx   on public.product_variants   (household_id, updated_at);
create index shopping_lists_sync_idx     on public.shopping_lists     (household_id, updated_at);
create index list_items_sync_idx         on public.list_items         (household_id, updated_at);
create index shopping_trips_sync_idx     on public.shopping_trips     (household_id, updated_at);
create index purchases_sync_idx          on public.purchases          (household_id, updated_at);
create index price_observations_sync_idx on public.price_observations (household_id, updated_at);

-- -----------------------------------------------------------------------------
-- Déclencheurs version / updated_at et règles RLS des tables synchronisées
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'categories', 'stores', 'store_locations', 'products', 'product_variants',
    'shopping_lists', 'list_items', 'shopping_trips', 'purchases', 'price_observations'
  ] loop
    execute format('create trigger %1$s_on_insert before insert on public.%1$I for each row execute function private.on_insert_row()', t);
    execute format('create trigger %1$s_on_update before update on public.%1$I for each row execute function private.on_update_row()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('create policy "membres : lecture" on public.%I for select to authenticated using (private.is_member(household_id))', t);
    execute format('create policy "membres : création" on public.%I for insert to authenticated with check (private.is_member(household_id))', t);
    execute format('create policy "membres : modification" on public.%I for update to authenticated using (private.is_member(household_id)) with check (private.is_member(household_id))', t);
    -- Pas de DELETE physique depuis le client : suppression logique (deleted_at)
    -- pour que l'information se propage aux autres appareils.
    execute format('revoke delete, truncate on public.%I from anon, authenticated', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end;
$$;

-- updated_at des membres
create or replace function private.touch_member()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.household_id is distinct from old.household_id or new.user_id is distinct from old.user_id then
    raise exception 'Champs immuables' using errcode = '42501';
  end if;
  -- Le rôle ne se modifie pas directement (voir fonctions dédiées).
  if new.role is distinct from old.role and current_setting('courses.allow_role_change', true) is distinct from 'on' then
    raise exception 'Le rôle ne peut pas être modifié directement' using errcode = '42501';
  end if;
  new.joined_at := old.joined_at;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;
create trigger household_members_on_update before update on public.household_members
  for each row execute function private.touch_member();

create or replace function private.touch_household()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id then
    raise exception 'Champ immuable' using errcode = '42501';
  end if;
  new.created_at := old.created_at;
  new.created_by := old.created_by;
  new.version := old.version + 1;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;
create trigger households_on_update before update on public.households
  for each row execute function private.touch_household();

-- RLS : foyers
alter table public.households enable row level security;
alter table public.households force row level security;
create policy "membres : lecture" on public.households
  for select to authenticated using (private.is_member(id));
create policy "membres : modification" on public.households
  for update to authenticated using (private.is_member(id)) with check (private.is_member(id));
-- Création / suppression : uniquement via fonctions (create_household, delete_household).
revoke insert, delete, truncate on public.households from anon, authenticated;
revoke all on public.households from anon;

-- RLS : membres
alter table public.household_members enable row level security;
alter table public.household_members force row level security;
create policy "membres : lecture" on public.household_members
  for select to authenticated using (private.is_member(household_id));
create policy "membre : son propre nom" on public.household_members
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- Ajout via accept_invitation ; retrait via leave_household / remove_member.
revoke insert, delete, truncate on public.household_members from anon, authenticated;
revoke all on public.household_members from anon;

-- RLS : invitations (lecture seule pour les membres, le reste via fonctions)
alter table public.household_invitations enable row level security;
alter table public.household_invitations force row level security;
create policy "membres : lecture" on public.household_invitations
  for select to authenticated using (private.is_member(household_id));
revoke insert, update, delete, truncate on public.household_invitations from anon, authenticated;
revoke all on public.household_invitations from anon;

revoke all on public.price_history from anon;
grant select on public.price_history to authenticated;

-- =============================================================================
-- Fonctions RPC (exposées à l'API pour les utilisateurs connectés)
-- =============================================================================

-- Crée un foyer, son propriétaire, les catégories et enseignes par défaut.
create or replace function public.create_household(p_name text, p_display_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_household uuid;
begin
  if v_user is null then
    raise exception 'Authentification requise' using errcode = '42501';
  end if;
  if (select count(*) from public.household_members where user_id = v_user) >= 5 then
    raise exception 'Nombre maximal de foyers atteint' using errcode = 'P0001';
  end if;

  insert into public.households (name, created_by)
  values (btrim(p_name), v_user)
  returning id into v_household;

  insert into public.household_members (household_id, user_id, role, display_name)
  values (v_household, v_user, 'owner', btrim(p_display_name));

  insert into public.categories (household_id, name, icon, position, created_by)
  select v_household, c.name, c.icon, c.pos, v_user
  from (values
    ('Fruits et légumes',   '🥕', 10),
    ('Produits laitiers',   '🧀', 20),
    ('Viandes et poissons', '🥩', 30),
    ('Boulangerie',         '🥖', 40),
    ('Épicerie',            '🥫', 50),
    ('Surgelés',            '🧊', 60),
    ('Boissons',            '🧃', 70),
    ('Hygiène',             '🧴', 80),
    ('Entretien',           '🧽', 90),
    ('Autres',              '📦', 100)
  ) as c(name, icon, pos);

  insert into public.stores (household_id, name, position, created_by)
  select v_household, s.name, s.pos, v_user
  from (values
    ('Carrefour', 10), ('E.Leclerc', 20), ('Intermarché', 30),
    ('Lidl', 40), ('Aldi', 50), ('Auchan', 60)
  ) as s(name, pos);

  return v_household;
end;
$$;

-- Génère un code d'invitation (8 caractères, valable 7 jours, usage unique).
create or replace function public.create_invitation(p_household uuid)
returns table (code text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_code text;
  v_bytes bytea;
  v_expires timestamptz;
  i int;
begin
  if not private.is_member(p_household) then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  if (select count(*) from public.household_invitations i2
      where i2.household_id = p_household and i2.accepted_at is null
        and i2.revoked_at is null and i2.expires_at > now()) >= 10 then
    raise exception 'Trop d''invitations actives' using errcode = 'P0001';
  end if;

  loop
    -- Octets aléatoires issus de gen_random_uuid() (CSPRNG, sans extension).
    -- Les octets 6 et 8 portent les bits de version/variante : on les évite.
    v_bytes := uuid_send(gen_random_uuid());
    v_code := '';
    foreach i in array array[0, 1, 2, 3, 4, 5, 10, 11] loop
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % length(v_alphabet)) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.household_invitations i3 where i3.code = v_code);
  end loop;

  insert into public.household_invitations (household_id, code, created_by)
  values (p_household, v_code, auth.uid())
  returning household_invitations.expires_at into v_expires;

  code := v_code;
  expires_at := v_expires;
  return next;
end;
$$;

-- Rejoint un foyer avec un code d'invitation.
create or replace function public.accept_invitation(p_code text, p_display_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_inv public.household_invitations%rowtype;
begin
  if v_user is null then
    raise exception 'Authentification requise' using errcode = '42501';
  end if;

  select * into v_inv
  from public.household_invitations
  where code = upper(btrim(p_code))
  for update;

  if not found or v_inv.revoked_at is not null or v_inv.expires_at <= now() then
    raise exception 'Code d''invitation invalide ou expiré' using errcode = 'P0001';
  end if;

  if exists (select 1 from public.household_members
             where household_id = v_inv.household_id and user_id = v_user) then
    return v_inv.household_id;  -- déjà membre : idempotent
  end if;

  if v_inv.accepted_at is not null then
    raise exception 'Code d''invitation déjà utilisé' using errcode = 'P0001';
  end if;

  insert into public.household_members (household_id, user_id, role, display_name)
  values (v_inv.household_id, v_user, 'member', btrim(p_display_name));

  update public.household_invitations
  set accepted_by = v_user, accepted_at = now()
  where id = v_inv.id;

  return v_inv.household_id;
end;
$$;

create or replace function public.revoke_invitation(p_invitation uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_household uuid;
begin
  select household_id into v_household from public.household_invitations where id = p_invitation;
  if v_household is null or not private.is_member(v_household) then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  update public.household_invitations set revoked_at = now()
  where id = p_invitation and accepted_at is null and revoked_at is null;
end;
$$;

-- Retire un membre (propriétaire uniquement, ne peut pas se retirer lui-même).
create or replace function public.remove_member(p_household uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_owner(p_household) then
    raise exception 'Réservé au propriétaire du foyer' using errcode = '42501';
  end if;
  if p_user = auth.uid() then
    raise exception 'Utilisez « quitter le foyer »' using errcode = 'P0001';
  end if;
  delete from public.household_members where household_id = p_household and user_id = p_user;
end;
$$;

-- Quitter un foyer. Le dernier propriétaire doit d'abord transmettre son rôle
-- ou supprimer le foyer.
create or replace function public.leave_household(p_household uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if not private.is_member(p_household) then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  if private.is_owner(p_household)
     and (select count(*) from public.household_members where household_id = p_household and role = 'owner') = 1
     and (select count(*) from public.household_members where household_id = p_household) > 1 then
    raise exception 'Transmettez d''abord le rôle de propriétaire' using errcode = 'P0001';
  end if;
  delete from public.household_members where household_id = p_household and user_id = v_user;
  -- Foyer sans membre : suppression de toutes ses données.
  if not exists (select 1 from public.household_members where household_id = p_household) then
    delete from public.households where id = p_household;
  end if;
end;
$$;

create or replace function public.transfer_ownership(p_household uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_owner(p_household) then
    raise exception 'Réservé au propriétaire du foyer' using errcode = '42501';
  end if;
  if not exists (select 1 from public.household_members where household_id = p_household and user_id = p_user) then
    raise exception 'Membre introuvable' using errcode = 'P0001';
  end if;
  perform set_config('courses.allow_role_change', 'on', true);
  update public.household_members set role = 'owner' where household_id = p_household and user_id = p_user;
  update public.household_members set role = 'member' where household_id = p_household and user_id = auth.uid();
  perform set_config('courses.allow_role_change', 'off', true);
end;
$$;

-- Suppression définitive d'un foyer et de toutes ses données (propriétaire).
create or replace function public.delete_household(p_household uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_owner(p_household) then
    raise exception 'Réservé au propriétaire du foyer' using errcode = '42501';
  end if;
  delete from public.households where id = p_household;
end;
$$;

-- Valide une session de courses de façon atomique et idempotente :
--   1. crée la session (shopping_trips),
--   2. enregistre les achats réels (purchases),
--   3. retire de la liste les éléments achetés (suppression logique).
-- SECURITY INVOKER : les règles RLS s'appliquent normalement.
create or replace function public.finalize_trip(
  p_trip jsonb,
  p_purchases jsonb,
  p_done_item_ids uuid[] default '{}'
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid := (p_trip ->> 'id')::uuid;
  v_household uuid := (p_trip ->> 'household_id')::uuid;
begin
  if v_id is null or v_household is null then
    raise exception 'Session invalide' using errcode = '22023';
  end if;
  if not private.is_member(v_household) then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  -- Idempotence : un renvoi (réseau coupé après succès) ne duplique rien.
  if exists (select 1 from public.shopping_trips where id = v_id) then
    return v_id;
  end if;

  insert into public.shopping_trips (
    id, household_id, list_id, store_id, store_location_id, store_name,
    purchased_at, total_amount, currency, shopper_id, notes
  ) values (
    v_id, v_household,
    (p_trip ->> 'list_id')::uuid,
    (p_trip ->> 'store_id')::uuid,
    (p_trip ->> 'store_location_id')::uuid,
    p_trip ->> 'store_name',
    coalesce((p_trip ->> 'purchased_at')::timestamptz, now()),
    (p_trip ->> 'total_amount')::numeric,
    coalesce(p_trip ->> 'currency', 'EUR'),
    coalesce((p_trip ->> 'shopper_id')::uuid, auth.uid()),
    p_trip ->> 'notes'
  );

  insert into public.purchases (
    id, household_id, trip_id, list_item_id, product_id, variant_id,
    product_name, category_id, category_name, quantity, unit,
    unit_price, total_price, is_promo, promo_note, position
  )
  select
    coalesce(x.id, gen_random_uuid()), v_household, v_id, x.list_item_id, x.product_id, x.variant_id,
    x.product_name, x.category_id, x.category_name, x.quantity, coalesce(x.unit, 'piece'),
    x.unit_price, x.total_price, coalesce(x.is_promo, false), x.promo_note,
    coalesce(x.position, 0)
  from jsonb_to_recordset(coalesce(p_purchases, '[]'::jsonb)) as x (
    id uuid, list_item_id uuid, product_id uuid, variant_id uuid,
    product_name text, category_id uuid, category_name text,
    quantity numeric, unit text, unit_price numeric, total_price numeric,
    is_promo boolean, promo_note text, position integer
  );

  update public.list_items
  set deleted_at = clock_timestamp()
  where household_id = v_household
    and id = any (coalesce(p_done_item_ids, '{}'))
    and deleted_at is null;

  return v_id;
end;
$$;

revoke all on function public.create_household(text, text) from public, anon;
revoke all on function public.create_invitation(uuid) from public, anon;
revoke all on function public.accept_invitation(text, text) from public, anon;
revoke all on function public.revoke_invitation(uuid) from public, anon;
revoke all on function public.remove_member(uuid, uuid) from public, anon;
revoke all on function public.leave_household(uuid) from public, anon;
revoke all on function public.transfer_ownership(uuid, uuid) from public, anon;
revoke all on function public.delete_household(uuid) from public, anon;
revoke all on function public.finalize_trip(jsonb, jsonb, uuid[]) from public, anon;
grant execute on function public.create_household(text, text) to authenticated;
grant execute on function public.create_invitation(uuid) to authenticated;
grant execute on function public.accept_invitation(text, text) to authenticated;
grant execute on function public.revoke_invitation(uuid) to authenticated;
grant execute on function public.remove_member(uuid, uuid) to authenticated;
grant execute on function public.leave_household(uuid) to authenticated;
grant execute on function public.transfer_ownership(uuid, uuid) to authenticated;
grant execute on function public.delete_household(uuid) to authenticated;
grant execute on function public.finalize_trip(jsonb, jsonb, uuid[]) to authenticated;

-- =============================================================================
-- Temps réel : diffusion des modifications (filtrées par RLS)
-- =============================================================================
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array[
      'households', 'household_members', 'categories', 'stores', 'store_locations',
      'products', 'product_variants', 'shopping_lists', 'list_items',
      'shopping_trips', 'purchases', 'price_observations'
    ] loop
      execute format('alter publication supabase_realtime add table public.%I', t);
    end loop;
  end if;
end;
$$;
