import { normalizePrice, type UnitCode } from './units';

/** Un prix connu : saisi manuellement ou payé lors de courses. */
export interface PricePoint {
  storeId: string | null;
  storeName: string | null;
  date: string;
  price: number;
  quantity: number;
  unit: UnitCode;
  isPromo: boolean;
  source: 'manual' | 'purchase' | 'receipt' | 'barcode' | 'import' | 'external';
}

export interface StorePriceSummary {
  storeId: string | null;
  storeName: string | null;
  last: PricePoint & { normalized: number; normalizedUnit: UnitCode };
  lowest: PricePoint & { normalized: number; normalizedUnit: UnitCode };
  count: number;
}

/**
 * Résumé par enseigne : dernier prix connu et prix le plus bas (normalisés
 * au kg / litre / unité). Les prix d'unités non comparables entre elles
 * (ex. « paquet » et « kg ») ne sont jamais mélangés : seule l'unité
 * normalisée la plus fréquente est retenue.
 */
export function summarizeByStore(points: readonly PricePoint[]): StorePriceSummary[] {
  const normalized = points
    .map((p) => ({ p, n: normalizePrice(p.price, p.quantity, p.unit) }))
    .filter((x): x is { p: PricePoint; n: NonNullable<ReturnType<typeof normalizePrice>> } => x.n != null);
  if (normalized.length === 0) return [];

  const unitCounts = new Map<UnitCode, number>();
  for (const x of normalized) unitCounts.set(x.n.unit, (unitCounts.get(x.n.unit) ?? 0) + 1);
  const mainUnit = [...unitCounts.entries()].sort((a, b) => b[1] - a[1])[0]![0];

  const groups = new Map<string, Array<{ p: PricePoint; value: number }>>();
  for (const x of normalized) {
    if (x.n.unit !== mainUnit) continue;
    const key = x.p.storeId ?? `name:${x.p.storeName ?? '?'}`;
    const arr = groups.get(key) ?? [];
    arr.push({ p: x.p, value: x.n.value });
    groups.set(key, arr);
  }

  return [...groups.values()]
    .map((arr) => {
      const sorted = [...arr].sort((a, b) => b.p.date.localeCompare(a.p.date));
      const last = sorted[0]!;
      const lowest = [...arr].sort((a, b) => a.value - b.value || b.p.date.localeCompare(a.p.date))[0]!;
      return {
        storeId: last.p.storeId,
        storeName: last.p.storeName,
        last: { ...last.p, normalized: last.value, normalizedUnit: mainUnit },
        lowest: { ...lowest.p, normalized: lowest.value, normalizedUnit: mainUnit },
        count: arr.length,
      };
    })
    .sort((a, b) => a.last.normalized - b.last.normalized);
}
