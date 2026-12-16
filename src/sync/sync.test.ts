import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CoursesDB } from '@/data/db';
import { LocalRepo } from '@/data/repo';
import { finalizeTrip } from '@/data/trips';
import type { ListItem } from '@/data/types';
import { SyncEngine } from './engine';
import { FakeRemote } from './fakeRemote';

const HOUSEHOLD = '00000000-0000-4000-8000-000000000001';
let counter = 0;

interface Client {
  db: CoursesDB;
  repo: LocalRepo;
  engine: SyncEngine;
}

function makeClient(remote: FakeRemote, userId: string): Client {
  const db = new CoursesDB(`test-${userId}-${++counter}`);
  return {
    db,
    repo: new LocalRepo(db, userId, HOUSEHOLD),
    engine: new SyncEngine(db, remote, HOUSEHOLD, { overlapMs: 0 }),
  };
}

let remote: FakeRemote;
let alice: Client;
let bob: Client;

async function addItem(c: Client, listId: string, name: string, quantity = 1): Promise<ListItem> {
  return c.repo.insert('list_items', {
    list_id: listId, product_id: null, name, category_id: null, quantity, unit: null, store_id: null,
    note: null, priority: 0, position: 0, checked: false, checked_at: null, checked_by: null,
  });
}

async function newList(c: Client): Promise<string> {
  const l = await c.repo.insert('shopping_lists', {
    name: 'Semaine', notes: null, store_id: null, kind: 'standard', position: 0, archived_at: null,
  });
  return l.id;
}

beforeEach(() => {
  remote = new FakeRemote(HOUSEHOLD);
  alice = makeClient(remote, 'alice');
  bob = makeClient(remote, 'bob');
});

afterEach(async () => {
  for (const c of [alice, bob]) {
    c.db.close();
    await c.db.delete();
  }
});

describe('synchronisation entre deux téléphones', () => {
  it('un ajout d’Alice apparaît chez Bob', async () => {
    const listId = await newList(alice);
    await addItem(alice, listId, 'Tomates');
    await alice.engine.sync();
    expect(await alice.db.outbox.count()).toBe(0);

    await bob.engine.sync();
    const items = await bob.db.list_items.toArray();
    expect(items.map((i) => i.name)).toEqual(['Tomates']);
    expect((await bob.db.shopping_lists.get(listId))?.name).toBe('Semaine');
  });

  it('Bob coche pendant qu’Alice, hors ligne, change la quantité : les deux sont conservés', async () => {
    const listId = await newList(alice);
    const item = await addItem(alice, listId, 'Lait', 6);
    await alice.engine.sync();
    await bob.engine.sync();

    remote.online = false;
    await alice.repo.update('list_items', item.id, { quantity: 8 });
    await alice.engine.sync();
    expect(alice.engine.getStatus().state).toBe('offline');
    expect(alice.engine.getStatus().pending).toBe(1);

    remote.online = true;
    await bob.repo.update('list_items', item.id, { checked: true });
    await bob.engine.sync();

    await alice.engine.sync();
    await bob.engine.sync();
    for (const c of [alice, bob]) {
      const local = await c.db.list_items.get(item.id);
      expect(local).toMatchObject({ quantity: 8, checked: true });
    }
    expect(await alice.db.conflicts.count()).toBe(0);
  });

  it('modification simultanée du même champ : conflit signalé, rien n’est écrasé en silence', async () => {
    const listId = await newList(alice);
    const item = await addItem(alice, listId, 'Pommes', 1);
    await alice.engine.sync();
    await bob.engine.sync();

    remote.online = false;
    await alice.repo.update('list_items', item.id, { quantity: 3 });
    remote.online = true;
    await bob.repo.update('list_items', item.id, { quantity: 2 });
    await bob.engine.sync();

    await alice.engine.sync();
    expect(remote.get('list_items', item.id)?.quantity).toBe(2);
    expect((await alice.db.list_items.get(item.id))?.quantity).toBe(2);
    const conflicts = await alice.db.conflicts.toArray();
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({ kind: 'field', field: 'quantity', localValue: 3, remoteValue: 2, label: 'Pommes' });
  });

  it('édition hors ligne complète puis synchronisation au retour du réseau', async () => {
    const listId = await newList(alice);
    await alice.engine.sync();

    remote.online = false;
    const a = await addItem(alice, listId, 'Beurre');
    const b = await addItem(alice, listId, 'Farine');
    const c = await addItem(alice, listId, 'Sucre');
    await alice.repo.update('list_items', a.id, { quantity: 2 });
    await alice.repo.update('list_items', a.id, { note: 'doux' });
    await alice.repo.remove('list_items', c.id);
    await alice.engine.sync();
    expect(await alice.db.outbox.count()).toBe(6);

    remote.online = true;
    await alice.engine.sync();
    expect(await alice.db.outbox.count()).toBe(0);
    expect(remote.get('list_items', a.id)).toMatchObject({ quantity: 2, note: 'doux', version: 3 });
    expect(remote.get('list_items', b.id)).toMatchObject({ name: 'Farine' });
    expect(remote.get('list_items', c.id)?.deleted_at).not.toBeNull();
    expect(await alice.db.conflicts.count()).toBe(0);

    await bob.engine.sync();
    const visible = (await bob.db.list_items.toArray()).filter((i) => !i.deleted_at).map((i) => i.name).sort();
    expect(visible).toEqual(['Beurre', 'Farine']);
  });

  it('réponse perdue après une insertion réussie : pas de doublon au renvoi', async () => {
    const listId = await newList(alice);
    await alice.engine.sync();
    const item = await addItem(alice, listId, 'Café');
    remote.dropNextResponse = true;
    await alice.engine.sync();
    expect(await alice.db.outbox.count()).toBe(1);
    await alice.engine.sync();
    expect(await alice.db.outbox.count()).toBe(0);
    expect([...remote.tables.get('list_items')!.values()].filter((r) => r.id === item.id)).toHaveLength(1);
  });

  it('modification d’un article supprimé par l’autre membre : signalée', async () => {
    const listId = await newList(alice);
    const item = await addItem(alice, listId, 'Jambon');
    await alice.engine.sync();
    await bob.engine.sync();

    remote.online = false;
    await alice.repo.update('list_items', item.id, { name: 'Jambon blanc' });
    remote.online = true;
    await bob.repo.remove('list_items', item.id);
    await bob.engine.sync();

    await alice.engine.sync();
    expect((await alice.db.list_items.get(item.id))?.deleted_at).not.toBeNull();
    expect(remote.get('list_items', item.id)?.name).toBe('Jambon');
    const conflicts = await alice.db.conflicts.toArray();
    expect(conflicts[0]).toMatchObject({ kind: 'deleted', label: 'Jambon' });
  });

  it('une synchronisation entrante ne masque pas une modification locale en attente', async () => {
    const listId = await newList(alice);
    const item = await addItem(alice, listId, 'Riz', 1);
    await alice.engine.sync();

    remote.online = false;
    await alice.repo.update('list_items', item.id, { quantity: 2 });
    remote.online = true;
    remote.serverUpdate('list_items', item.id, { note: 'basmati' });

    await alice.engine.pull(); // réception seule, l'envoi n'a pas encore eu lieu
    expect(await alice.db.list_items.get(item.id)).toMatchObject({ quantity: 2, note: 'basmati' });

    await alice.engine.sync();
    expect(remote.get('list_items', item.id)).toMatchObject({ quantity: 2, note: 'basmati' });
  });

  it('modifications successives en ligne : recalage de version sans conflit', async () => {
    const listId = await newList(alice);
    const item = await addItem(alice, listId, 'Oeufs', 6);
    await alice.repo.update('list_items', item.id, { quantity: 12 });
    await alice.repo.update('list_items', item.id, { checked: true });
    await alice.engine.sync();
    expect(remote.get('list_items', item.id)).toMatchObject({ quantity: 12, checked: true, version: 3 });
    expect(await alice.db.conflicts.count()).toBe(0);
  });

  it('modification refusée par le serveur : signalée et retirée de la file', async () => {
    remote.rejectTables.add('categories');
    await alice.repo.insert('categories', { name: 'Bio', icon: null, color: null, position: 0 });
    await alice.engine.sync();
    expect(await alice.db.outbox.count()).toBe(0);
    expect(await alice.db.categories.count()).toBe(0);
    expect((await alice.db.conflicts.toArray())[0]).toMatchObject({ kind: 'rejected', label: 'Bio' });
  });
});

describe('validation des courses', () => {
  it('hors ligne, puis envoi atomique et idempotent', async () => {
    const listId = await newList(alice);
    const lait = await addItem(alice, listId, 'Lait', 6);
    const pain = await addItem(alice, listId, 'Pain', 1);
    await alice.engine.sync();
    await bob.engine.sync();

    remote.online = false;
    const tripId = await finalizeTrip(alice.repo, {
      listId, storeId: null, storeName: 'Lidl', purchasedAt: '2026-01-02T10:00:00.000Z',
      totalAmount: null, notes: null, doneItemIds: [lait.id],
      lines: [{
        listItemId: lait.id, productId: null, name: 'Lait', categoryId: null, categoryName: null,
        quantity: 6, unit: 'l', unitPrice: 0.99, totalPrice: null, isPromo: false,
      }],
    });
    // Effets locaux immédiats
    expect((await alice.db.list_items.get(lait.id))?.deleted_at).not.toBeNull();
    expect((await alice.db.shopping_trips.get(tripId))?.total_amount).toBe(5.94);
    expect(await alice.db.purchases.where('trip_id').equals(tripId).count()).toBe(1);

    // Réseau revenu mais réponse perdue : le renvoi ne duplique rien
    remote.online = true;
    remote.dropNextResponse = true;
    await alice.engine.sync();
    await alice.engine.sync();
    expect(remote.rpcCalls).toHaveLength(1);
    expect(await alice.db.outbox.count()).toBe(0);

    await bob.engine.sync();
    expect((await bob.db.list_items.get(lait.id))?.deleted_at).not.toBeNull();
    expect((await bob.db.list_items.get(pain.id))?.deleted_at).toBeNull();
    const purchases = await bob.db.purchases.toArray();
    expect(purchases).toHaveLength(1);
    expect(purchases[0]).toMatchObject({ product_name: 'Lait', quantity: 6, unit_price: 0.99, total_price: 5.94 });
  });

  it('les numeric renvoyés en texte sont convertis en nombres', async () => {
    const listId = await newList(alice);
    const item = await addItem(alice, listId, 'Sel', 1);
    await alice.engine.sync();
    remote.serverUpdate('list_items', item.id, { quantity: '1.500' });
    await alice.engine.sync();
    expect((await alice.db.list_items.get(item.id))?.quantity).toBe(1.5);
  });
});
