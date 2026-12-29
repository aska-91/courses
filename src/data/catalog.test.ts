import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CoursesDB } from './db';
import { LocalRepo } from './repo';
import { addToList, copyItemsToList } from './catalog';
import { summarizeByStore } from '@/domain/prices';

let db: CoursesDB;
let repo: LocalRepo;
let listId: string;
let n = 0;

beforeEach(async () => {
  db = new CoursesDB(`catalog-${++n}`);
  repo = new LocalRepo(db, 'u1', 'h1');
  await repo.insert('categories', { name: 'Fruits et légumes', icon: null, color: null, position: 10 });
  await repo.insert('categories', { name: 'Produits laitiers', icon: null, color: null, position: 20 });
  listId = (await repo.insert('shopping_lists', { name: 'L', notes: null, store_id: null, kind: 'standard', position: 0, archived_at: null })).id;
});

afterEach(async () => {
  db.close();
  await db.delete();
});

describe('ajout rapide', () => {
  it('crée le produit au catalogue avec une catégorie proposée', async () => {
    const r = await addToList(repo, listId, '2 kg tomates');
    expect(r?.item).toMatchObject({ name: 'Tomates', quantity: 2, unit: 'kg' });
    const products = await db.products.toArray();
    expect(products).toHaveLength(1);
    const cat = await db.categories.get(products[0]!.category_id!);
    expect(cat?.name).toBe('Fruits et légumes');
    expect(r?.item.category_id).toBe(cat?.id);
  });

  it('réutilise le produit existant (pluriel / casse) sans doublon', async () => {
    await addToList(repo, listId, 'Tomates');
    const r = await addToList(repo, listId, '3 tomate');
    expect(r?.merged).toBe(true);
    expect(await db.products.count()).toBe(1);
    const items = await db.list_items.toArray();
    expect(items).toHaveLength(1);
    expect(items[0]?.quantity).toBe(3);
  });

  it('ignore une saisie vide', async () => {
    expect(await addToList(repo, listId, '   ')).toBeNull();
  });

  it('chaque ajout est mis en file pour la synchronisation', async () => {
    await addToList(repo, listId, 'lait');
    const kinds = (await db.outbox.toArray()).map((e) => `${e.kind}:${e.table}`);
    expect(kinds).toContain('insert:products');
    expect(kinds).toContain('insert:list_items');
  });
});

describe('réutilisation d’une liste', () => {
  it('copie les articles sans doublon', async () => {
    await addToList(repo, listId, 'Pain');
    const pain = (await db.products.toArray())[0]!;
    const added = await copyItemsToList(repo, listId, [
      { name: 'Pain', product_id: pain.id, category_id: null, quantity: null, unit: null, note: null, priority: 0 },
      { name: 'Beurre', product_id: null, category_id: null, quantity: 1, unit: 'piece', note: null, priority: 0 },
    ]);
    expect(added).toBe(1);
    expect(await db.list_items.count()).toBe(2);
  });
});

describe('résumé des prix par enseigne', () => {
  it('compare au prix normalisé et ne mélange pas les unités', () => {
    const s = summarizeByStore([
      { storeId: 'lidl', storeName: 'Lidl', date: '2026-01-01', price: 2.49, quantity: 500, unit: 'g', isPromo: false, source: 'manual' },
      { storeId: 'lidl', storeName: 'Lidl', date: '2026-02-01', price: 2.69, quantity: 500, unit: 'g', isPromo: false, source: 'purchase' },
      { storeId: 'carrefour', storeName: 'Carrefour', date: '2026-01-15', price: 5.2, quantity: 1, unit: 'kg', isPromo: false, source: 'manual' },
      { storeId: 'carrefour', storeName: 'Carrefour', date: '2026-01-20', price: 1, quantity: 1, unit: 'paquet', isPromo: false, source: 'manual' },
    ]);
    expect(s).toHaveLength(2);
    expect(s[0]).toMatchObject({ storeId: 'carrefour', count: 1 });
    expect(s[0]!.last.normalized).toBe(5.2);
    expect(s[1]).toMatchObject({ storeId: 'lidl', count: 2 });
    expect(s[1]!.last.normalized).toBe(5.38);
    expect(s[1]!.lowest.normalized).toBe(4.98);
  });
  it('renvoie une liste vide sans données', () => {
    expect(summarizeByStore([])).toEqual([]);
  });
});
