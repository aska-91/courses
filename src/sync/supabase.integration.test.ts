// @vitest-environment node
/**
 * Test d'intégration de bout en bout contre un Supabase réel (local) :
 * comptes, foyer, invitation, synchronisation à deux, temps réel, isolation.
 *
 *   npx supabase start
 *   SUPABASE_TEST_URL=http://127.0.0.1:54321 SUPABASE_TEST_KEY=<clé publishable> npm run test:integration
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, describe, expect, it } from 'vitest';
import { CoursesDB } from '@/data/db';
import { LocalRepo } from '@/data/repo';
import { finalizeTrip } from '@/data/trips';
import { SyncEngine } from './engine';
import { SupabaseRemote } from './supabaseRemote';
import { subscribeHousehold } from './realtime';

const URL_ = process.env.SUPABASE_TEST_URL;
const KEY = process.env.SUPABASE_TEST_KEY;

function client(name: string): SupabaseClient {
  return createClient(URL_!, KEY!, { auth: { storageKey: `test-${name}`, persistSession: false, autoRefreshToken: false } });
}

async function signUp(c: SupabaseClient, name: string): Promise<string> {
  const email = `${name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const { data, error } = await c.auth.signUp({ email, password: 'motdepasse-test-123' });
  if (error) throw error;
  return data.user!.id;
}

const dbs: CoursesDB[] = [];
const clients: SupabaseClient[] = [];
afterAll(async () => {
  for (const c of clients) await c.removeAllChannels();
  for (const db of dbs) {
    db.close();
    await db.delete();
  }
});

async function waitFor(cond: () => Promise<boolean>, timeoutMs = 8000): Promise<void> {
  const start = Date.now();
  while (!(await cond())) {
    if (Date.now() - start > timeoutMs) throw new Error('délai dépassé');
    await new Promise((r) => setTimeout(r, 100));
  }
}

describe.skipIf(!URL_ || !KEY)('Supabase de bout en bout', () => {
  it('deux membres synchronisent la même liste ; un autre foyer ne voit rien', async () => {
    const ca = client('alice');
    const cb = client('bob');
    const cm = client('mallory');
    clients.push(ca, cb, cm);
    const aliceId = await signUp(ca, 'alice');
    const bobId = await signUp(cb, 'bob');
    await signUp(cm, 'mallory');

    // Alice crée le foyer et invite Bob
    const { data: householdId, error: e1 } = await ca.rpc('create_household', { p_name: 'Maison', p_display_name: 'Alice' });
    expect(e1).toBeNull();
    const { data: inv, error: e2 } = await ca.rpc('create_invitation', { p_household: householdId });
    expect(e2).toBeNull();
    const code = (inv as Array<{ code: string }>)[0]!.code;
    const { error: e3 } = await cb.rpc('accept_invitation', { p_code: code, p_display_name: 'Bob' });
    expect(e3).toBeNull();

    const dbA = new CoursesDB(`it-a-${Date.now()}`);
    const dbB = new CoursesDB(`it-b-${Date.now()}`);
    dbs.push(dbA, dbB);
    const engineA = new SyncEngine(dbA, new SupabaseRemote(ca), householdId as string);
    const engineB = new SyncEngine(dbB, new SupabaseRemote(cb), householdId as string);
    const repoA = new LocalRepo(dbA, aliceId, householdId as string, () => void engineA.sync());
    const repoB = new LocalRepo(dbB, bobId, householdId as string, () => void engineB.sync());

    await engineA.sync();
    expect(await dbA.categories.count()).toBe(10);
    expect(await dbA.members.count()).toBe(2);

    // Bob écoute en temps réel
    let events = 0;
    const unsubscribe = subscribeHousehold(cb, householdId as string, () => {
      events++;
      void engineB.sync();
    });
    await engineB.sync();

    // Alice ajoute une liste et des tomates
    const list = await repoA.insert('shopping_lists', { name: 'Semaine', notes: null, store_id: null, kind: 'standard', position: 0, archived_at: null });
    const tomates = await repoA.insert('list_items', {
      list_id: list.id, product_id: null, name: 'Tomates', category_id: null, quantity: 1.5, unit: 'kg', store_id: null,
      note: null, priority: 0, position: 0, checked: false, checked_at: null, checked_by: null,
    });
    await engineA.sync();
    expect(engineA.getStatus()).toMatchObject({ state: 'idle', pending: 0 });

    // … et elles apparaissent chez Bob grâce au temps réel
    await waitFor(async () => (await dbB.list_items.get(tomates.id)) != null);
    expect(events).toBeGreaterThan(0);
    expect((await dbB.list_items.get(tomates.id))?.quantity).toBe(1.5);

    // Bob coche, Alice voit le changement
    await repoB.update('list_items', tomates.id, { checked: true, checked_by: bobId });
    await engineB.sync();
    await engineA.sync();
    expect((await dbA.list_items.get(tomates.id))?.checked).toBe(true);

    // Modification simultanée du même champ : les deux téléphones convergent
    // vers la même valeur et le perdant est prévenu (un seul conflit).
    await Promise.all([
      repoA.update('list_items', tomates.id, { quantity: 2 }),
      repoB.update('list_items', tomates.id, { quantity: 3 }),
    ]);
    await Promise.all([engineA.sync(), engineB.sync()]);
    await engineA.sync();
    await engineB.sync();
    const qa = (await dbA.list_items.get(tomates.id))?.quantity;
    const qb = (await dbB.list_items.get(tomates.id))?.quantity;
    expect(qa).toBe(qb);
    expect([2, 3]).toContain(qa);
    expect((await dbA.conflicts.count()) + (await dbB.conflicts.count())).toBe(1);

    // Bob valide ses courses
    const tripId = await finalizeTrip(repoB, {
      listId: list.id, storeId: null, storeName: 'Lidl', purchasedAt: new Date().toISOString(), totalAmount: 4.47, notes: null,
      doneItemIds: [tomates.id],
      lines: [{ listItemId: tomates.id, productId: null, name: 'Tomates', categoryId: null, categoryName: null, quantity: 3, unit: 'kg', unitPrice: 1.49, totalPrice: null, isPromo: false }],
    });
    await engineB.sync();
    await engineA.sync();
    expect((await dbA.shopping_trips.get(tripId))?.total_amount).toBe(4.47);
    expect((await dbA.purchases.where('trip_id').equals(tripId).first())?.total_price).toBe(4.47);
    expect((await dbA.list_items.get(tomates.id))?.deleted_at).not.toBeNull();

    // Isolation : Mallory ne voit rien et ne peut rien écrire
    const { data: seen } = await cm.from('list_items').select('*');
    expect(seen).toEqual([]);
    const { error: e4 } = await cm.from('list_items').insert({ household_id: householdId, list_id: list.id, name: 'intrus' });
    expect(e4?.code).toBe('42501');
    const { data: trips } = await cm.from('shopping_trips').select('*');
    expect(trips).toEqual([]);

    unsubscribe();
  }, 30_000);
});
