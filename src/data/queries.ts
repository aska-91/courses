import { useLiveQuery } from 'dexie-react-hooks';
import { useHousehold } from '@/app/session';
import type { ConflictRecord } from './db';
import type {
  Category,
  Household,
  ListItem,
  Member,
  PriceObservation,
  Product,
  Purchase,
  ShoppingList,
  ShoppingTrip,
  Store,
} from './types';

const alive = <T extends { deleted_at: string | null }>(r: T) => r.deleted_at == null;
const byPosition = <T extends { position: number; name: string }>(a: T, b: T) =>
  a.position - b.position || a.name.localeCompare(b.name, 'fr');

export function useHouseholdRow(): Household | undefined {
  const { db, householdId } = useHousehold();
  return useLiveQuery(() => db.households.get(householdId), [db, householdId]);
}

export function useMembers(): Member[] {
  const { db, householdId } = useHousehold();
  return useLiveQuery(() => db.members.where('household_id').equals(householdId).toArray(), [db, householdId]) ?? [];
}

export function useCategories(): Category[] | undefined {
  const { db, householdId } = useHousehold();
  return useLiveQuery(
    async () => (await db.categories.where('household_id').equals(householdId).toArray()).filter(alive).sort(byPosition),
    [db, householdId],
  );
}

export function useStores(): Store[] | undefined {
  const { db, householdId } = useHousehold();
  return useLiveQuery(
    async () => (await db.stores.where('household_id').equals(householdId).toArray()).filter(alive).sort(byPosition),
    [db, householdId],
  );
}

export function useLists(): ShoppingList[] | undefined {
  const { db, householdId } = useHousehold();
  return useLiveQuery(
    async () =>
      (await db.shopping_lists.where('household_id').equals(householdId).toArray())
        .filter(alive)
        .sort((a, b) => a.position - b.position || b.created_at.localeCompare(a.created_at)),
    [db, householdId],
  );
}

export function useList(listId: string | undefined): ShoppingList | null | undefined {
  const { db } = useHousehold();
  return useLiveQuery(async () => (listId ? ((await db.shopping_lists.get(listId)) ?? null) : null), [db, listId]);
}

export function useListItems(listId: string | undefined): ListItem[] | undefined {
  const { db } = useHousehold();
  return useLiveQuery(
    async () => (listId ? (await db.list_items.where('list_id').equals(listId).toArray()).filter(alive) : []),
    [db, listId],
  );
}

/** Nombre d'articles restants par liste. */
export function useListCounts(): Map<string, { remaining: number; checked: number }> {
  const { db, householdId } = useHousehold();
  return (
    useLiveQuery(async () => {
      const m = new Map<string, { remaining: number; checked: number }>();
      const items = await db.list_items.where('household_id').equals(householdId).toArray();
      for (const i of items) {
        if (i.deleted_at) continue;
        const c = m.get(i.list_id) ?? { remaining: 0, checked: 0 };
        if (i.checked) c.checked++;
        else c.remaining++;
        m.set(i.list_id, c);
      }
      return m;
    }, [db, householdId]) ?? new Map()
  );
}

export function useProducts(): Product[] | undefined {
  const { db, householdId } = useHousehold();
  return useLiveQuery(
    async () =>
      (await db.products.where('household_id').equals(householdId).toArray())
        .filter(alive)
        .sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    [db, householdId],
  );
}

export function useProduct(id: string | undefined): Product | null | undefined {
  const { db } = useHousehold();
  return useLiveQuery(async () => (id ? ((await db.products.get(id)) ?? null) : null), [db, id]);
}

/**
 * Fréquence d'utilisation des produits (achats et ajouts aux listes) :
 * base des « produits fréquents » et de l'ordre des suggestions.
 */
export function useProductUsage(): Map<string, number> {
  const { db, householdId } = useHousehold();
  return (
    useLiveQuery(async () => {
      const m = new Map<string, number>();
      const [purchases, items] = await Promise.all([
        db.purchases.where('household_id').equals(householdId).toArray(),
        db.list_items.where('household_id').equals(householdId).toArray(),
      ]);
      for (const p of purchases) if (p.product_id && !p.deleted_at) m.set(p.product_id, (m.get(p.product_id) ?? 0) + 2);
      for (const i of items) if (i.product_id) m.set(i.product_id, (m.get(i.product_id) ?? 0) + 1);
      return m;
    }, [db, householdId]) ?? new Map()
  );
}

export function useTrips(): ShoppingTrip[] | undefined {
  const { db, householdId } = useHousehold();
  return useLiveQuery(
    async () =>
      (await db.shopping_trips.where('household_id').equals(householdId).toArray())
        .filter(alive)
        .sort((a, b) => b.purchased_at.localeCompare(a.purchased_at)),
    [db, householdId],
  );
}

export function useTrip(id: string | undefined): ShoppingTrip | null | undefined {
  const { db } = useHousehold();
  return useLiveQuery(async () => (id ? ((await db.shopping_trips.get(id)) ?? null) : null), [db, id]);
}

export function useTripPurchases(tripId: string | undefined): Purchase[] | undefined {
  const { db } = useHousehold();
  return useLiveQuery(
    async () =>
      tripId
        ? (await db.purchases.where('trip_id').equals(tripId).toArray()).filter(alive).sort((a, b) => a.position - b.position)
        : [],
    [db, tripId],
  );
}

export function useProductPurchases(productId: string | undefined): Array<Purchase & { trip?: ShoppingTrip }> | undefined {
  const { db } = useHousehold();
  return useLiveQuery(async () => {
    if (!productId) return [];
    const ps = (await db.purchases.where('product_id').equals(productId).toArray()).filter(alive);
    const trips = await db.shopping_trips.bulkGet(ps.map((p) => p.trip_id));
    return ps
      .map((p, i) => ({ ...p, trip: trips[i] }))
      .filter((p) => p.trip && !p.trip.deleted_at)
      .sort((a, b) => b.trip!.purchased_at.localeCompare(a.trip!.purchased_at));
  }, [db, productId]);
}

export function usePriceObservations(productId: string | undefined): PriceObservation[] | undefined {
  const { db } = useHousehold();
  return useLiveQuery(
    async () =>
      productId
        ? (await db.price_observations.where('product_id').equals(productId).toArray())
            .filter(alive)
            .sort((a, b) => b.observed_at.localeCompare(a.observed_at))
        : [],
    [db, productId],
  );
}

export function useConflicts(): ConflictRecord[] {
  const { db } = useHousehold();
  return useLiveQuery(() => db.conflicts.orderBy('id').reverse().toArray(), [db]) ?? [];
}
