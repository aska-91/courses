import { guessCategoryName } from '@/domain/categorize';
import { parseQuickAdd } from '@/domain/quickAdd';
import { duplicateKey, normalizeSearch, tidyName } from '@/domain/text';
import type { UnitCode } from '@/domain/units';
import type { LocalRepo } from './repo';
import type { Category, ListItem, Product } from './types';

/** Produit existant portant (à peu près) le même nom : détection de doublons. */
export function findSimilarProduct(products: readonly Product[], name: string): Product | undefined {
  const key = duplicateKey(name);
  if (!key) return undefined;
  return products.find((p) => !p.deleted_at && duplicateKey(p.name) === key);
}

export function guessCategoryId(categories: readonly Category[], productName: string): string | null {
  const guessed = guessCategoryName(productName);
  if (!guessed) return null;
  const key = normalizeSearch(guessed);
  return categories.find((c) => !c.deleted_at && normalizeSearch(c.name) === key)?.id ?? null;
}

/** Retrouve un produit du catalogue ou le crée (le catalogue s'enrichit tout seul). */
export async function findOrCreateProduct(
  repo: LocalRepo,
  name: string,
  opts: { categoryId?: string | null; unit?: UnitCode | null } = {},
): Promise<{ product: Product; created: boolean }> {
  const products = await repo.db.products.where('household_id').equals(repo.householdId).toArray();
  const existing = findSimilarProduct(products, name);
  if (existing) return { product: existing, created: false };
  const categories = await repo.db.categories.where('household_id').equals(repo.householdId).toArray();
  const clean = tidyName(name);
  const product = await repo.insert('products', {
    name: clean,
    search_name: normalizeSearch(clean),
    category_id: opts.categoryId !== undefined ? opts.categoryId : guessCategoryId(categories, clean),
    subcategory: null,
    default_unit: opts.unit ?? 'piece',
    default_quantity: null,
    is_favorite: false,
    suggestions_disabled: false,
    notes: null,
  });
  return { product, created: true };
}

export interface AddResult {
  item: ListItem;
  /** L'article était déjà dans la liste (non coché). */
  merged: boolean;
}

/**
 * Ajout rapide : « 2 kg tomates » ou un produit choisi dans les suggestions.
 * Si le produit est déjà dans la liste (non coché), on met à jour la quantité
 * au lieu de créer un doublon.
 */
export function addToList(
  repo: LocalRepo,
  listId: string,
  input: string | { product: Product; quantity?: number | null; unit?: UnitCode | null },
): Promise<AddResult | null> {
  // Une seule transaction : produit créé et article ajouté ensemble, ou rien
  // (fermer l'application au mauvais moment ne laisse pas d'état partiel).
  const { db } = repo;
  return db.transaction('rw', [db.products, db.categories, db.list_items, db.outbox], () => addToListTx(repo, listId, input));
}

async function addToListTx(
  repo: LocalRepo,
  listId: string,
  input: string | { product: Product; quantity?: number | null; unit?: UnitCode | null },
): Promise<AddResult | null> {
  let product: Product;
  let quantity: number | null;
  let unit: UnitCode | null;
  if (typeof input === 'string') {
    const parsed = parseQuickAdd(input);
    if (!parsed.name) return null;
    ({ product } = await findOrCreateProduct(repo, parsed.name, { unit: parsed.unit }));
    quantity = parsed.quantity;
    unit = parsed.unit;
  } else {
    product = input.product;
    quantity = input.quantity ?? product.default_quantity ?? null;
    unit = input.unit ?? (quantity != null ? product.default_unit : null);
  }

  const items = await repo.db.list_items.where('list_id').equals(listId).toArray();
  const existing = items.find((i) => !i.deleted_at && !i.checked && i.product_id === product.id);
  if (existing) {
    if (quantity != null) await repo.update('list_items', existing.id, { quantity, unit: unit ?? existing.unit });
    return { item: (await repo.db.list_items.get(existing.id))!, merged: true };
  }

  const maxPos = items.reduce((m, i) => Math.max(m, i.position), 0);
  const item = await repo.insert('list_items', {
    list_id: listId,
    product_id: product.id,
    name: product.name,
    category_id: product.category_id,
    quantity,
    unit: quantity != null ? (unit ?? product.default_unit) : unit,
    store_id: null,
    note: null,
    priority: 0,
    position: maxPos + 1,
    checked: false,
    checked_at: null,
    checked_by: null,
  });
  return { item, merged: false };
}

/** Copie les articles d'une liste (ou d'une session passée) dans une liste cible. */
export async function copyItemsToList(
  repo: LocalRepo,
  targetListId: string,
  items: ReadonlyArray<Pick<ListItem, 'name' | 'product_id' | 'category_id' | 'quantity' | 'unit' | 'note' | 'priority'>>,
): Promise<number> {
  const existing = await repo.db.list_items.where('list_id').equals(targetListId).toArray();
  const present = new Set(existing.filter((i) => !i.deleted_at && !i.checked).map((i) => i.product_id ?? duplicateKey(i.name)));
  let pos = existing.reduce((m, i) => Math.max(m, i.position), 0);
  let added = 0;
  for (const i of items) {
    const key = i.product_id ?? duplicateKey(i.name);
    if (present.has(key)) continue;
    present.add(key);
    await repo.insert('list_items', {
      list_id: targetListId,
      product_id: i.product_id,
      name: i.name,
      category_id: i.category_id,
      quantity: i.quantity,
      unit: i.unit,
      store_id: null,
      note: i.note,
      priority: i.priority,
      position: ++pos,
      checked: false,
      checked_at: null,
      checked_by: null,
    });
    added++;
  }
  return added;
}
