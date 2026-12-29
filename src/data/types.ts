import type { UnitCode } from '@/domain/units';

/** Colonnes communes à toutes les tables synchronisées. */
export interface SyncedRow {
  id: string;
  household_id: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  version: number;
  deleted_at: string | null;
}

export interface Household {
  id: string;
  name: string;
  currency: string;
  timezone: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  version: number;
}

export interface Member {
  household_id: string;
  user_id: string;
  role: 'owner' | 'member';
  display_name: string;
  joined_at: string;
  updated_at: string;
}

export interface Invitation {
  id: string;
  household_id: string;
  code: string;
  created_by: string | null;
  created_at: string;
  expires_at: string;
  accepted_by: string | null;
  accepted_at: string | null;
  revoked_at: string | null;
}

export interface Category extends SyncedRow {
  name: string;
  icon: string | null;
  color: string | null;
  position: number;
}

export interface Store extends SyncedRow {
  name: string;
  color: string | null;
  position: number;
}

export interface StoreLocation extends SyncedRow {
  store_id: string;
  name: string;
  address: string | null;
}

export interface Product extends SyncedRow {
  name: string;
  search_name: string;
  category_id: string | null;
  subcategory: string | null;
  default_unit: UnitCode;
  default_quantity: number | null;
  is_favorite: boolean;
  suggestions_disabled: boolean;
  notes: string | null;
}

export interface ProductVariant extends SyncedRow {
  product_id: string;
  brand: string | null;
  label: string | null;
  package_count: number;
  package_quantity: number | null;
  package_unit: UnitCode | null;
  barcode: string | null;
  notes: string | null;
}

export interface ShoppingList extends SyncedRow {
  name: string;
  notes: string | null;
  store_id: string | null;
  kind: 'standard' | 'template';
  position: number;
  archived_at: string | null;
}

export interface ListItem extends SyncedRow {
  list_id: string;
  product_id: string | null;
  name: string;
  category_id: string | null;
  quantity: number | null;
  unit: UnitCode | null;
  store_id: string | null;
  note: string | null;
  /** 0 normale, 1 importante, 2 urgente */
  priority: number;
  position: number;
  checked: boolean;
  checked_at: string | null;
  checked_by: string | null;
}

export interface ShoppingTrip extends SyncedRow {
  list_id: string | null;
  store_id: string | null;
  store_location_id: string | null;
  store_name: string | null;
  purchased_at: string;
  total_amount: number | null;
  currency: string;
  shopper_id: string | null;
  notes: string | null;
}

export interface Purchase extends SyncedRow {
  trip_id: string;
  list_item_id: string | null;
  product_id: string | null;
  variant_id: string | null;
  product_name: string;
  category_id: string | null;
  category_name: string | null;
  quantity: number;
  unit: UnitCode;
  unit_price: number | null;
  total_price: number | null;
  is_promo: boolean;
  promo_note: string | null;
  position: number;
}

export interface PriceObservation extends SyncedRow {
  product_id: string;
  variant_id: string | null;
  store_id: string;
  store_location_id: string | null;
  observed_at: string;
  price: number;
  quantity: number;
  unit: UnitCode;
  is_promo: boolean;
  source: 'manual' | 'receipt' | 'barcode' | 'import' | 'external';
  notes: string | null;
}

/** Tables synchronisées et type de leurs lignes. */
export interface SyncedTables {
  categories: Category;
  stores: Store;
  store_locations: StoreLocation;
  products: Product;
  product_variants: ProductVariant;
  shopping_lists: ShoppingList;
  list_items: ListItem;
  shopping_trips: ShoppingTrip;
  purchases: Purchase;
  price_observations: PriceObservation;
}

export type SyncedTable = keyof SyncedTables;

/** Ordre d'envoi/réception : parents avant enfants (clés étrangères). */
export const SYNCED_TABLES: readonly SyncedTable[] = [
  'categories',
  'stores',
  'store_locations',
  'products',
  'product_variants',
  'shopping_lists',
  'list_items',
  'shopping_trips',
  'purchases',
  'price_observations',
];

/** Champs gérés par le serveur, jamais modifiés par un patch client. */
export const SERVER_FIELDS = ['id', 'household_id', 'created_by', 'created_at', 'updated_at', 'version'] as const;

/** Colonnes numeric Postgres (renvoyées parfois en texte) à convertir en nombre. */
export const NUMERIC_FIELDS: Partial<Record<SyncedTable, readonly string[]>> = {
  products: ['default_quantity'],
  product_variants: ['package_quantity'],
  list_items: ['quantity', 'position'],
  shopping_trips: ['total_amount'],
  purchases: ['quantity', 'unit_price', 'total_price'],
  price_observations: ['price', 'quantity'],
};
