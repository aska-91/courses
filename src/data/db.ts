import Dexie, { type EntityTable, type Table } from 'dexie';
import type {
  Category,
  Household,
  ListItem,
  Member,
  PriceObservation,
  Product,
  ProductVariant,
  Purchase,
  ShoppingList,
  ShoppingTrip,
  Store,
  StoreLocation,
  SyncedTable,
} from './types';

export type Row = Record<string, unknown>;

/** Modification locale en attente d'envoi au serveur (file « outbox »). */
export type OutboxEntry =
  | {
      seq?: number;
      kind: 'insert';
      table: SyncedTable;
      rowId: string;
      row: Row;
      createdAt: string;
      attempts: number;
      lastError?: string;
    }
  | {
      seq?: number;
      kind: 'update';
      table: SyncedTable;
      rowId: string;
      patch: Row;
      /** Valeurs des champs modifiés avant la modification. */
      base: Row;
      /** Version serveur sur laquelle la modification a été faite. */
      baseVersion: number;
      createdAt: string;
      attempts: number;
      lastError?: string;
    }
  | {
      seq?: number;
      kind: 'rpc';
      fn: 'finalize_trip';
      args: Row;
      /** Effets locaux de l'appel, à préserver tant qu'il n'est pas confirmé. */
      overlays: Array<{ table: SyncedTable; rowId: string; patch: Row }>;
      table?: undefined;
      rowId?: undefined;
      createdAt: string;
      attempts: number;
      lastError?: string;
    };

/** Conflit ou rejet à montrer à l'utilisateur (jamais d'écrasement silencieux). */
export interface ConflictRecord {
  id?: number;
  table: SyncedTable | 'rpc';
  rowId: string;
  kind: 'field' | 'deleted' | 'rejected';
  field?: string;
  localValue?: unknown;
  remoteValue?: unknown;
  /** Libellé lisible de l'élément concerné (ex. « Tomates »). */
  label: string;
  message: string;
  createdAt: string;
}

export interface MetaRecord {
  key: string;
  value: unknown;
}

export class CoursesDB extends Dexie {
  households!: EntityTable<Household, 'id'>;
  members!: Table<Member, [string, string]>;
  categories!: EntityTable<Category, 'id'>;
  stores!: EntityTable<Store, 'id'>;
  store_locations!: EntityTable<StoreLocation, 'id'>;
  products!: EntityTable<Product, 'id'>;
  product_variants!: EntityTable<ProductVariant, 'id'>;
  shopping_lists!: EntityTable<ShoppingList, 'id'>;
  list_items!: EntityTable<ListItem, 'id'>;
  shopping_trips!: EntityTable<ShoppingTrip, 'id'>;
  purchases!: EntityTable<Purchase, 'id'>;
  price_observations!: EntityTable<PriceObservation, 'id'>;
  outbox!: EntityTable<OutboxEntry, 'seq'>;
  conflicts!: EntityTable<ConflictRecord, 'id'>;
  meta!: EntityTable<MetaRecord, 'key'>;

  constructor(name: string) {
    super(name);
    // Toute évolution du schéma local = nouvelle version Dexie (jamais modifier
    // une version existante). Le cache local peut toujours être reconstruit
    // depuis le serveur, sauf la file outbox qui doit être préservée.
    this.version(1).stores({
      households: 'id',
      members: '[household_id+user_id], household_id',
      categories: 'id, household_id',
      stores: 'id, household_id',
      store_locations: 'id, household_id, store_id',
      products: 'id, household_id, search_name, category_id',
      product_variants: 'id, household_id, product_id, barcode',
      shopping_lists: 'id, household_id',
      list_items: 'id, household_id, list_id, product_id',
      shopping_trips: 'id, household_id, purchased_at, list_id',
      purchases: 'id, household_id, trip_id, product_id',
      price_observations: 'id, household_id, product_id, store_id',
      outbox: '++seq, table, rowId',
      conflicts: '++id, rowId',
      meta: 'key',
    });
  }

  syncedTable(table: SyncedTable): Table<Row, string> {
    return this.table(table) as unknown as Table<Row, string>;
  }
}

/** Une base locale par utilisateur : aucun mélange si l'on change de compte. */
export function dbNameFor(userId: string): string {
  return `courses-${userId}`;
}

let current: CoursesDB | null = null;

export function openDb(userId: string): CoursesDB {
  if (current && current.name === dbNameFor(userId)) return current;
  current?.close();
  current = new CoursesDB(dbNameFor(userId));
  return current;
}

export function getDb(): CoursesDB {
  if (!current) throw new Error('Base locale non ouverte');
  return current;
}

export function closeDb(): void {
  current?.close();
  current = null;
}
