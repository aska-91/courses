import type { Row } from './db';
import { newId, nowIso, type LocalRepo } from './repo';
import type { Purchase, ShoppingTrip } from './types';
import type { UnitCode } from '@/domain/units';
import { resolveLinePrice, roundMoney, sumMoney } from '@/domain/money';

export interface TripLineInput {
  listItemId: string | null;
  productId: string | null;
  name: string;
  categoryId: string | null;
  categoryName: string | null;
  quantity: number;
  unit: UnitCode;
  unitPrice: number | null;
  totalPrice: number | null;
  isPromo: boolean;
}

export interface FinalizeTripInput {
  listId: string | null;
  storeId: string | null;
  storeName: string | null;
  purchasedAt: string;
  /** Montant réellement payé ; à défaut, somme des lignes connues. */
  totalAmount: number | null;
  notes: string | null;
  lines: TripLineInput[];
  /** Articles de la liste à retirer (achetés). */
  doneItemIds: string[];
}

/** Total des lignes dont le prix est connu, et nombre de lignes sans prix. */
export function summarizeLines(lines: ReadonlyArray<Pick<TripLineInput, 'quantity' | 'unitPrice' | 'totalPrice'>>): {
  total: number;
  missing: number;
} {
  let missing = 0;
  const totals = lines.map((l) => {
    const r = resolveLinePrice(l.quantity, l.unitPrice, l.totalPrice);
    if (r.totalPrice == null) missing++;
    return r.totalPrice;
  });
  return { total: sumMoney(totals), missing };
}

/**
 * Valide une session de courses. Fonctionne hors ligne : la session et les
 * achats sont écrits localement, l'appel serveur finalize_trip (atomique et
 * idempotent) est mis en file et sera rejoué jusqu'à confirmation.
 */
export async function finalizeTrip(repo: LocalRepo, input: FinalizeTripInput): Promise<string> {
  const now = nowIso();
  const tripId = newId();
  const meta = {
    household_id: repo.householdId,
    created_by: repo.userId,
    created_at: now,
    updated_at: now,
    version: 1,
    deleted_at: null,
  };
  const lines = input.lines.filter((l) => l.name.trim() && l.quantity > 0);
  const purchases: Purchase[] = lines.map((l, i) => {
    const price = resolveLinePrice(l.quantity, l.unitPrice, l.totalPrice);
    return {
      ...meta,
      id: newId(),
      trip_id: tripId,
      list_item_id: l.listItemId,
      product_id: l.productId,
      variant_id: null,
      product_name: l.name.trim(),
      category_id: l.categoryId,
      category_name: l.categoryName,
      quantity: l.quantity,
      unit: l.unit,
      unit_price: price.unitPrice,
      total_price: price.totalPrice,
      is_promo: l.isPromo,
      promo_note: null,
      position: i,
    };
  });
  const total = input.totalAmount != null ? roundMoney(input.totalAmount) : summarizeLines(lines).total || null;
  const trip: ShoppingTrip = {
    ...meta,
    id: tripId,
    list_id: input.listId,
    store_id: input.storeId,
    store_location_id: null,
    store_name: input.storeName,
    purchased_at: input.purchasedAt,
    total_amount: total,
    currency: 'EUR',
    shopper_id: repo.userId,
    notes: input.notes,
  };

  const deletedAt = now;
  await repo.enqueueRpc(
    'finalize_trip',
    {
      p_trip: {
        id: trip.id,
        household_id: trip.household_id,
        list_id: trip.list_id,
        store_id: trip.store_id,
        store_name: trip.store_name,
        purchased_at: trip.purchased_at,
        total_amount: trip.total_amount,
        currency: trip.currency,
        shopper_id: trip.shopper_id,
        notes: trip.notes,
      },
      p_purchases: purchases.map<Row>((p) => ({
        id: p.id,
        list_item_id: p.list_item_id,
        product_id: p.product_id,
        variant_id: p.variant_id,
        product_name: p.product_name,
        category_id: p.category_id,
        category_name: p.category_name,
        quantity: p.quantity,
        unit: p.unit,
        unit_price: p.unit_price,
        total_price: p.total_price,
        is_promo: p.is_promo,
        promo_note: p.promo_note,
        position: p.position,
      })),
      p_done_item_ids: input.doneItemIds,
    },
    input.doneItemIds.map((id) => ({ table: 'list_items' as const, rowId: id, patch: { deleted_at: deletedAt } })),
    ['shopping_trips', 'purchases', 'list_items'],
    async () => {
      await repo.db.shopping_trips.add(trip);
      await repo.db.purchases.bulkAdd(purchases);
      for (const id of input.doneItemIds) {
        await repo.db.list_items.update(id, { deleted_at: deletedAt });
      }
    },
  );
  return tripId;
}
