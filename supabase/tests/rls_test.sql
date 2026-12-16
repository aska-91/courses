-- =============================================================================
-- Tests des règles d'accès (RLS), des fonctions et de l'intégrité.
-- Exécution : npm run test:db (base Supabase locale démarrée).
-- Tout se déroule dans une transaction annulée à la fin : aucune trace.
-- =============================================================================
\set ON_ERROR_STOP on
\set QUIET on
begin;

-- Utilisateurs fictifs
\set alice   '''aaaaaaaa-0000-0000-0000-000000000001'''
\set bob     '''bbbbbbbb-0000-0000-0000-000000000002'''
\set mallory '''cccccccc-0000-0000-0000-000000000003'''

insert into auth.users (id, aud, role, email, instance_id)
values (:alice,   'authenticated', 'authenticated', 'alice@test.invalid',   '00000000-0000-0000-0000-000000000000'),
       (:bob,     'authenticated', 'authenticated', 'bob@test.invalid',     '00000000-0000-0000-0000-000000000000'),
       (:mallory, 'authenticated', 'authenticated', 'mallory@test.invalid', '00000000-0000-0000-0000-000000000000');

create temporary table ctx (k text primary key, v text);
grant all on ctx to authenticated, anon;

create or replace function pg_temp.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if not coalesce(cond, false) then raise exception 'ÉCHEC : %', label; end if;
  raise notice 'ok - %', label;
end $$;

-- ---------------------------------------------------------------------------
-- Alice crée son foyer
-- ---------------------------------------------------------------------------
set role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :alice, 'role', 'authenticated')::text, false);

insert into ctx values ('h_alice', public.create_household('Maison Alice', 'Alice'));
select pg_temp.ok((select count(*) from public.categories) = 10, 'catégories par défaut créées');
select pg_temp.ok((select count(*) from public.stores) = 6, 'enseignes par défaut créées');
select pg_temp.ok((select role from public.household_members where user_id = :alice) = 'owner', 'Alice est propriétaire');

insert into public.shopping_lists (id, household_id, name)
values ('11111111-0000-0000-0000-000000000001', (select v::uuid from ctx where k = 'h_alice'), 'Courses de la semaine');
insert into public.list_items (id, household_id, list_id, name, quantity, unit)
values ('22222222-0000-0000-0000-000000000001', (select v::uuid from ctx where k = 'h_alice'),
        '11111111-0000-0000-0000-000000000001', 'Tomates', 1, 'kg'),
       ('22222222-0000-0000-0000-000000000002', (select v::uuid from ctx where k = 'h_alice'),
        '11111111-0000-0000-0000-000000000001', 'Lait', 6, 'l');

select pg_temp.ok((select version from public.list_items where id = '22222222-0000-0000-0000-000000000001') = 1, 'version initiale = 1');
select pg_temp.ok((select created_by from public.list_items where id = '22222222-0000-0000-0000-000000000001') = :alice, 'created_by forcé à l''utilisateur');
update public.list_items set checked = true where id = '22222222-0000-0000-0000-000000000001';
select pg_temp.ok((select version from public.list_items where id = '22222222-0000-0000-0000-000000000001') = 2, 'version incrémentée à la modification');

do $$ begin
  update public.list_items set household_id = gen_random_uuid() where id = '22222222-0000-0000-0000-000000000001';
  raise exception 'ÉCHEC : household_id modifiable';
exception when insufficient_privilege or foreign_key_violation then raise notice 'ok - household_id immuable';
end $$;

do $$ begin
  delete from public.list_items where id = '22222222-0000-0000-0000-000000000001';
  raise exception 'ÉCHEC : suppression physique autorisée';
exception when insufficient_privilege then raise notice 'ok - suppression physique interdite (suppression logique uniquement)';
end $$;

do $$ begin
  insert into public.households (name) values ('Foyer pirate');
  raise exception 'ÉCHEC : insertion directe de foyer autorisée';
exception when insufficient_privilege then raise notice 'ok - création de foyer uniquement via create_household';
end $$;

-- ---------------------------------------------------------------------------
-- Mallory (autre foyer) ne voit rien et ne peut rien modifier chez Alice
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', :mallory, 'role', 'authenticated')::text, false);
insert into ctx values ('h_mallory', public.create_household('Chez Mallory', 'Mallory'));

select pg_temp.ok((select count(*) from public.list_items) = 0, 'Mallory ne voit pas les articles d''Alice');
select pg_temp.ok((select count(*) from public.shopping_lists) = 0, 'Mallory ne voit pas les listes d''Alice');
select pg_temp.ok((select count(*) from public.households) = 1, 'Mallory ne voit que son foyer');
select pg_temp.ok((select count(*) from public.household_members) = 1, 'Mallory ne voit pas les membres d''Alice');
select pg_temp.ok((select count(*) from public.categories) = 10, 'Mallory ne voit que ses catégories');
select pg_temp.ok((select count(*) from public.price_history) = 0, 'vue price_history filtrée par foyer');

update public.list_items set name = 'piraté' where id = '22222222-0000-0000-0000-000000000001';
reset role;
select pg_temp.ok((select name from public.list_items where id = '22222222-0000-0000-0000-000000000001') = 'Tomates', 'Mallory ne peut pas modifier un article d''Alice');
set role authenticated;

do $$ begin
  insert into public.shopping_lists (household_id, name)
  values ((select v::uuid from ctx where k = 'h_alice'), 'intrusion');
  raise exception 'ÉCHEC : insertion dans le foyer d''Alice';
exception when insufficient_privilege then raise notice 'ok - insertion dans un autre foyer refusée';
end $$;

-- Référence croisée : article dans SON foyer pointant vers la liste d'Alice
do $$ begin
  insert into public.list_items (household_id, list_id, name)
  values ((select v::uuid from ctx where k = 'h_mallory'), '11111111-0000-0000-0000-000000000001', 'cheval de Troie');
  raise exception 'ÉCHEC : référence vers une liste d''un autre foyer';
exception when foreign_key_violation then raise notice 'ok - clé étrangère composite : pas de référence inter-foyers';
end $$;

do $$ begin
  perform public.create_invitation((select v::uuid from ctx where k = 'h_alice'));
  raise exception 'ÉCHEC : invitation pour un autre foyer';
exception when insufficient_privilege then raise notice 'ok - Mallory ne peut pas inviter dans le foyer d''Alice';
end $$;

do $$ begin
  perform public.finalize_trip(
    jsonb_build_object('id', gen_random_uuid(), 'household_id', (select v from ctx where k = 'h_alice')),
    '[]'::jsonb, '{}');
  raise exception 'ÉCHEC : finalize_trip dans un autre foyer';
exception when insufficient_privilege then raise notice 'ok - finalize_trip refusé hors de son foyer';
end $$;

do $$ begin
  perform public.delete_household((select v::uuid from ctx where k = 'h_alice'));
  raise exception 'ÉCHEC : suppression du foyer d''Alice';
exception when insufficient_privilege then raise notice 'ok - Mallory ne peut pas supprimer le foyer d''Alice';
end $$;

-- ---------------------------------------------------------------------------
-- Invitation : Alice invite Bob
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', :alice, 'role', 'authenticated')::text, false);
insert into ctx select 'code', code from public.create_invitation((select v::uuid from ctx where k = 'h_alice'));
select pg_temp.ok((select v ~ '^[A-Z0-9]{8}$' from ctx where k = 'code'), 'code d''invitation à 8 caractères');

select set_config('request.jwt.claims', json_build_object('sub', :bob, 'role', 'authenticated')::text, false);
select pg_temp.ok((select count(*) from public.list_items) = 0, 'Bob ne voit rien avant d''avoir rejoint');
select pg_temp.ok(public.accept_invitation(lower((select v from ctx where k = 'code')), 'Bob') = (select v::uuid from ctx where k = 'h_alice'), 'Bob rejoint le foyer (code insensible à la casse)');
select pg_temp.ok((select count(*) from public.list_items) = 2, 'Bob voit les articles du foyer');
select pg_temp.ok((select count(*) from public.household_members) = 2, 'Bob voit les deux membres');
select pg_temp.ok(public.accept_invitation((select v from ctx where k = 'code'), 'Bob') = (select v::uuid from ctx where k = 'h_alice'), 'accept_invitation idempotent pour un membre');

-- Bob coche les tomates pendant les courses
update public.list_items set checked = true, checked_by = :bob where id = '22222222-0000-0000-0000-000000000002';
select pg_temp.ok((select checked from public.list_items where id = '22222222-0000-0000-0000-000000000002'), 'Bob peut cocher un article');

do $$ begin
  update public.household_members set role = 'owner' where user_id = auth.uid();
  raise exception 'ÉCHEC : élévation de rôle';
exception when insufficient_privilege then raise notice 'ok - un membre ne peut pas se promouvoir propriétaire';
end $$;

update public.household_members set display_name = 'Bobby' where user_id = :bob;
select pg_temp.ok((select display_name from public.household_members where user_id = :bob) = 'Bobby', 'un membre peut modifier son nom');
update public.household_members set display_name = 'Pirate' where user_id = :alice;
select pg_temp.ok((select display_name from public.household_members where user_id = :alice) = 'Alice', 'un membre ne peut pas renommer un autre membre');

do $$ begin
  perform public.remove_member((select v::uuid from ctx where k = 'h_alice'), 'aaaaaaaa-0000-0000-0000-000000000001');
  raise exception 'ÉCHEC : un membre retire le propriétaire';
exception when insufficient_privilege then raise notice 'ok - seul le propriétaire retire des membres';
end $$;

-- Code déjà utilisé : Mallory ne peut pas le réutiliser
select set_config('request.jwt.claims', json_build_object('sub', :mallory, 'role', 'authenticated')::text, false);
do $$ begin
  perform public.accept_invitation((select v from ctx where k = 'code'), 'Mallory');
  raise exception 'ÉCHEC : code réutilisé';
exception when raise_exception then
  if sqlerrm like 'ÉCHEC%' then raise; end if;
  raise notice 'ok - code d''invitation à usage unique';
end $$;
do $$ begin
  perform public.accept_invitation('ZZZZZZZZ', 'Mallory');
  raise exception 'ÉCHEC : code inexistant accepté';
exception when raise_exception then
  if sqlerrm like 'ÉCHEC%' then raise; end if;
  raise notice 'ok - code inexistant refusé';
end $$;

-- ---------------------------------------------------------------------------
-- Validation des courses (Bob)
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', :bob, 'role', 'authenticated')::text, false);
insert into ctx values ('trip', gen_random_uuid()::text);
insert into public.products (id, household_id, name, search_name)
values ('33333333-0000-0000-0000-000000000001', (select v::uuid from ctx where k = 'h_alice'), 'Lait demi-écrémé', 'lait demi ecreme');

select public.finalize_trip(
  jsonb_build_object(
    'id', (select v from ctx where k = 'trip'),
    'household_id', (select v from ctx where k = 'h_alice'),
    'list_id', '11111111-0000-0000-0000-000000000001',
    'store_id', (select id from public.stores where name = 'Lidl'),
    'store_name', 'Lidl',
    'total_amount', 12.34),
  jsonb_build_array(
    jsonb_build_object('product_name', 'Lait demi-écrémé', 'product_id', '33333333-0000-0000-0000-000000000001',
                       'quantity', 6, 'unit', 'l', 'unit_price', 0.99, 'total_price', 5.94,
                       'list_item_id', '22222222-0000-0000-0000-000000000002'),
    jsonb_build_object('product_name', 'Pain', 'quantity', 1, 'total_price', 1.2)),
  array['22222222-0000-0000-0000-000000000002']::uuid[]);

select pg_temp.ok((select count(*) from public.purchases where trip_id = (select v::uuid from ctx where k = 'trip')) = 2, 'achats enregistrés');
select pg_temp.ok((select shopper_id from public.shopping_trips where id = (select v::uuid from ctx where k = 'trip')) = :bob, 'acheteur = Bob');
select pg_temp.ok((select deleted_at is not null from public.list_items where id = '22222222-0000-0000-0000-000000000002'), 'article acheté retiré de la liste');
select pg_temp.ok((select deleted_at is null from public.list_items where id = '22222222-0000-0000-0000-000000000001'), 'article non validé conservé');
select pg_temp.ok((select count(*) from public.price_history where source = 'purchase') = 1, 'prix payé visible dans l''historique des prix');

-- Renvoi (réseau coupé après succès) : aucune duplication
select public.finalize_trip(
  jsonb_build_object('id', (select v from ctx where k = 'trip'), 'household_id', (select v from ctx where k = 'h_alice')),
  jsonb_build_array(jsonb_build_object('product_name', 'Doublon', 'quantity', 1)), '{}');
select pg_temp.ok((select count(*) from public.purchases where trip_id = (select v::uuid from ctx where k = 'trip')) = 2, 'finalize_trip idempotent');

-- Correction après validation
update public.purchases set total_price = 6.10 where product_name = 'Lait demi-écrémé';
select pg_temp.ok((select price from public.price_history where source = 'purchase') = 6.10, 'correction répercutée dans l''historique des prix');

-- Prix invalides refusés
do $$ begin
  insert into public.price_observations (household_id, product_id, store_id, price)
  values ((select v::uuid from ctx where k = 'h_alice'), '33333333-0000-0000-0000-000000000001',
          (select id from public.stores where name = 'Lidl'), -1);
  raise exception 'ÉCHEC : prix négatif accepté';
exception when check_violation then raise notice 'ok - prix négatif refusé';
end $$;
do $$ begin
  insert into public.list_items (household_id, list_id, name, unit)
  values ((select v::uuid from ctx where k = 'h_alice'), '11111111-0000-0000-0000-000000000001', 'x', 'brouette');
  raise exception 'ÉCHEC : unité inconnue acceptée';
exception when check_violation then raise notice 'ok - unité inconnue refusée';
end $$;

-- ---------------------------------------------------------------------------
-- Anonyme : aucun accès
-- ---------------------------------------------------------------------------
set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);
do $$ begin
  perform count(*) from public.list_items;
  raise exception 'ÉCHEC : accès anonyme';
exception when insufficient_privilege then raise notice 'ok - aucun accès anonyme aux données';
end $$;
do $$ begin
  perform public.create_household('x', 'y');
  raise exception 'ÉCHEC : RPC anonyme';
exception when insufficient_privilege then raise notice 'ok - aucune fonction accessible anonymement';
end $$;

-- ---------------------------------------------------------------------------
-- Bob quitte le foyer : il perd l'accès
-- ---------------------------------------------------------------------------
set role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :bob, 'role', 'authenticated')::text, false);
select public.leave_household((select v::uuid from ctx where k = 'h_alice'));
select pg_temp.ok((select count(*) from public.list_items) = 0, 'Bob n''accède plus aux données après départ');

-- Alice supprime son foyer : toutes les données disparaissent
select set_config('request.jwt.claims', json_build_object('sub', :alice, 'role', 'authenticated')::text, false);
select public.delete_household((select v::uuid from ctx where k = 'h_alice'));
reset role;
select pg_temp.ok((select count(*) from public.list_items where household_id = (select v::uuid from ctx where k = 'h_alice')) = 0, 'suppression du foyer en cascade');
select pg_temp.ok((select count(*) from public.purchases where household_id = (select v::uuid from ctx where k = 'h_alice')) = 0, 'historique supprimé avec le foyer');

\warn 'Tous les tests de base de données sont passés.'
rollback;
