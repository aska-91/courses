/**
 * Montants. Les calculs se font en centimes entiers pour éviter les erreurs
 * d'arrondi des flottants (0,1 + 0,2 ≠ 0,3).
 */

/** Convertit « 2,49 », « 2.49 », « 2 € », « 1 234,5 » en nombre. null si invalide. */
export function parseDecimal(input: string | null | undefined): number | null {
  if (input == null) return null;
  const cleaned = input
    .trim()
    .replace(/[€\s  ]/g, '')
    .replace(',', '.');
  if (cleaned === '' || !/^-?\d*(\.\d+)?$/.test(cleaned) || cleaned === '-' || cleaned === '.') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function toCents(amount: number): number {
  return Math.round((amount + Math.sign(amount) * Number.EPSILON) * 100);
}

export function fromCents(cents: number): number {
  return cents / 100;
}

/** Arrondi commercial au centime. */
export function roundMoney(amount: number): number {
  return fromCents(toCents(amount));
}

export function sumMoney(amounts: ReadonlyArray<number | null | undefined>): number {
  return fromCents(amounts.reduce<number>((acc, a) => acc + (a == null ? 0 : toCents(a)), 0));
}

const euroFormatter = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });

export function formatMoney(amount: number | null | undefined, currency = 'EUR'): string {
  if (amount == null) return '—';
  if (currency === 'EUR') return euroFormatter.format(amount);
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency }).format(amount);
}

/**
 * Ligne d'achat : à partir de deux valeurs parmi (quantité, prix unitaire,
 * prix total), déduit la troisième. Le total saisi fait foi s'il est fourni
 * (c'est ce qui a été réellement payé).
 */
export function resolveLinePrice(
  quantity: number,
  unitPrice: number | null,
  totalPrice: number | null,
): { unitPrice: number | null; totalPrice: number | null } {
  if (!(quantity > 0)) return { unitPrice, totalPrice };
  if (totalPrice != null) {
    return { unitPrice: unitPrice ?? Math.round((totalPrice / quantity) * 10000) / 10000, totalPrice: roundMoney(totalPrice) };
  }
  if (unitPrice != null) {
    return { unitPrice, totalPrice: roundMoney(unitPrice * quantity) };
  }
  return { unitPrice: null, totalPrice: null };
}
