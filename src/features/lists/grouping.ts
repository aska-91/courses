import type { Category, ListItem, Store } from '@/data/types';

export type GroupMode = 'category' | 'store';

export interface ItemGroup {
  key: string;
  title: string;
  icon: string | null;
  items: ListItem[];
}

const sortItems = (a: ListItem, b: ListItem) =>
  b.priority - a.priority || a.position - b.position || a.name.localeCompare(b.name, 'fr');

/**
 * Regroupe les articles par catégorie (dans l'ordre des rayons défini par le
 * foyer) ou par enseigne. Les articles sans catégorie/enseigne vont à la fin.
 */
export function groupItems(
  items: readonly ListItem[],
  categories: readonly Category[],
  stores: readonly Store[],
  mode: GroupMode,
): ItemGroup[] {
  const groups = new Map<string, ItemGroup>();
  const order: string[] = [];
  if (mode === 'category') {
    for (const c of categories) {
      groups.set(c.id, { key: c.id, title: c.name, icon: c.icon, items: [] });
      order.push(c.id);
    }
  } else {
    for (const s of stores) {
      groups.set(s.id, { key: s.id, title: s.name, icon: null, items: [] });
      order.push(s.id);
    }
  }
  const other: ItemGroup = {
    key: 'none',
    title: mode === 'category' ? 'Sans catégorie' : 'N’importe quelle enseigne',
    icon: null,
    items: [],
  };
  for (const item of items) {
    const key = mode === 'category' ? item.category_id : item.store_id;
    (key && groups.get(key)) ? groups.get(key)!.items.push(item) : other.items.push(item);
  }
  const result = order.map((k) => groups.get(k)!).filter((g) => g.items.length > 0);
  if (other.items.length) result.push(other);
  for (const g of result) g.items.sort(sortItems);
  return result;
}
