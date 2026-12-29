/**
 * Unités de mesure et conversions.
 *
 * Trois dimensions :
 *  - masse   : g, kg            (base : kg)
 *  - volume  : ml, cl, l        (base : l)
 *  - comptage: piece            (base : piece)
 * Les unités de conditionnement (paquet, boîte…) sont des comptages qui ne se
 * convertissent ni entre elles ni en pièces : « 1 paquet » de pâtes n'est pas
 * comparable à « 1 boîte » sans connaître le contenu (voir product_variants).
 *
 * Doit rester aligné avec le domaine SQL public.unit_code.
 */

export const UNIT_CODES = [
  'piece', 'g', 'kg', 'ml', 'cl', 'l',
  'paquet', 'boite', 'bouteille', 'sachet', 'pot', 'lot', 'botte', 'tranche',
] as const;

export type UnitCode = (typeof UNIT_CODES)[number];
export type Dimension = 'mass' | 'volume' | 'count' | 'package';

interface UnitInfo {
  dimension: Dimension;
  /** Facteur vers l'unité de base de la dimension (kg, l, piece). */
  factor: number;
  short: string;
  singular: string;
  plural: string;
}

export const UNITS: Record<UnitCode, UnitInfo> = {
  piece:     { dimension: 'count',   factor: 1,     short: 'pce',  singular: 'pièce',     plural: 'pièces' },
  g:         { dimension: 'mass',    factor: 0.001, short: 'g',    singular: 'g',         plural: 'g' },
  kg:        { dimension: 'mass',    factor: 1,     short: 'kg',   singular: 'kg',        plural: 'kg' },
  ml:        { dimension: 'volume',  factor: 0.001, short: 'ml',   singular: 'ml',        plural: 'ml' },
  cl:        { dimension: 'volume',  factor: 0.01,  short: 'cl',   singular: 'cl',        plural: 'cl' },
  l:         { dimension: 'volume',  factor: 1,     short: 'L',    singular: 'litre',     plural: 'litres' },
  paquet:    { dimension: 'package', factor: 1,     short: 'paq.', singular: 'paquet',    plural: 'paquets' },
  boite:     { dimension: 'package', factor: 1,     short: 'bte',  singular: 'boîte',     plural: 'boîtes' },
  bouteille: { dimension: 'package', factor: 1,     short: 'btl',  singular: 'bouteille', plural: 'bouteilles' },
  sachet:    { dimension: 'package', factor: 1,     short: 'sach.',singular: 'sachet',    plural: 'sachets' },
  pot:       { dimension: 'package', factor: 1,     short: 'pot',  singular: 'pot',       plural: 'pots' },
  lot:       { dimension: 'package', factor: 1,     short: 'lot',  singular: 'lot',       plural: 'lots' },
  botte:     { dimension: 'package', factor: 1,     short: 'botte',singular: 'botte',     plural: 'bottes' },
  tranche:   { dimension: 'package', factor: 1,     short: 'tr.',  singular: 'tranche',   plural: 'tranches' },
};

export function isUnitCode(value: unknown): value is UnitCode {
  return typeof value === 'string' && (UNIT_CODES as readonly string[]).includes(value);
}

/** Unité de base utilisée pour les prix normalisés. */
export function baseUnit(unit: UnitCode): UnitCode {
  const d = UNITS[unit].dimension;
  if (d === 'mass') return 'kg';
  if (d === 'volume') return 'l';
  return unit; // piece et conditionnements : pas de conversion
}

/** Deux unités sont-elles convertibles l'une en l'autre ? */
export function areCompatible(a: UnitCode, b: UnitCode): boolean {
  if (a === b) return true;
  const da = UNITS[a].dimension;
  return (da === 'mass' || da === 'volume') && da === UNITS[b].dimension;
}

/** Convertit une quantité ; renvoie null si les unités sont incompatibles. */
export function convert(quantity: number, from: UnitCode, to: UnitCode): number | null {
  if (!areCompatible(from, to)) return null;
  if (from === to) return quantity;
  return roundTo((quantity * UNITS[from].factor) / UNITS[to].factor, 6);
}

export interface NormalizedPrice {
  /** Prix par unité de base (€/kg, €/l, €/pièce, €/paquet…). */
  value: number;
  unit: UnitCode;
}

/**
 * Prix normalisé : « 2,49 € les 500 g » → 4,98 €/kg.
 * Renvoie null si la quantité est nulle ou négative.
 */
export function normalizePrice(price: number, quantity: number, unit: UnitCode): NormalizedPrice | null {
  if (!(quantity > 0) || !(price >= 0)) return null;
  const target = baseUnit(unit);
  const qtyInBase = convert(quantity, unit, target);
  if (qtyInBase === null || qtyInBase <= 0) return null;
  return { value: roundTo(price / qtyInBase, 4), unit: target };
}

/** « 1,5 kg », « 3 pièces », « 2 paquets ». */
export function formatQuantity(quantity: number | null | undefined, unit: UnitCode | null | undefined): string {
  if (quantity == null && unit == null) return '';
  const q = quantity ?? 1;
  const u = unit ?? 'piece';
  const n = formatNumber(q);
  const info = UNITS[u];
  if (info.dimension === 'mass' || info.dimension === 'volume') return `${n} ${info.short}`;
  return `${n} ${q > 1 ? info.plural : info.singular}`;
}

export function unitPriceLabel(unit: UnitCode): string {
  const info = UNITS[unit];
  if (info.dimension === 'mass' || info.dimension === 'volume') return `/${info.short}`;
  return `/${info.singular}`;
}

export function formatNumber(n: number, maxDecimals = 3): string {
  return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: maxDecimals }).format(n);
}

export function roundTo(n: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round((n + Number.EPSILON) * f) / f;
}
