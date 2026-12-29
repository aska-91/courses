import Dexie from 'dexie';
import type { CoursesDB, OutboxEntry, Row } from './db';
import { SERVER_FIELDS, type SyncedRow, type SyncedTable, type SyncedTables } from './types';
import { valuesEqual } from '@/sync/merge';

export function newId(): string {
  return crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}

/**
 * Écritures locales « optimistes » : la donnée est écrite immédiatement dans
 * IndexedDB (l'interface se met à jour sans attendre le réseau) et la
 * modification est ajoutée à la file d'envoi (outbox) dans la MÊME
 * transaction. Fermer l'application à tout moment ne perd donc rien.
 */
export class LocalRepo {
  constructor(
    readonly db: CoursesDB,
    readonly userId: string,
    readonly householdId: string,
    private readonly onLocalChange: () => void = () => {},
  ) {}

  /**
   * Prévient l'application (compteurs, envoi différé) HORS de toute
   * transaction en cours : l'écouteur peut lire d'autres tables.
   */
  private notify(): void {
    Dexie.ignoreTransaction(() => this.onLocalChange());
  }

  async insert<T extends SyncedTable>(
    table: T,
    values: Omit<SyncedTables[T], keyof SyncedRow> & Partial<Pick<SyncedRow, 'id'>>,
  ): Promise<SyncedTables[T]> {
    const now = nowIso();
    const row = {
      ...values,
      id: values.id ?? newId(),
      household_id: this.householdId,
      created_by: this.userId,
      created_at: now,
      updated_at: now,
      version: 1,
      deleted_at: null,
    } as unknown as SyncedTables[T];
    await this.db.transaction('rw', [this.db.syncedTable(table), this.db.outbox], async () => {
      await this.db.syncedTable(table).add(row as unknown as Row);
      const entry: OutboxEntry = {
        kind: 'insert',
        table,
        rowId: row.id,
        row: row as unknown as Row,
        createdAt: now,
        attempts: 0,
      };
      await this.db.outbox.add(entry);
    });
    this.notify();
    return row;
  }

  /** Modifie des champs ; renvoie false si la ligne n'existe pas localement. */
  async update<T extends SyncedTable>(
    table: T,
    id: string,
    changes: Partial<Omit<SyncedTables[T], (typeof SERVER_FIELDS)[number]>>,
  ): Promise<boolean> {
    const t = this.db.syncedTable(table);
    const changed = await this.db.transaction('rw', [t, this.db.outbox], async () => {
      const current = await t.get(id);
      if (!current) return false;
      const patch: Row = {};
      const base: Row = {};
      for (const [k, v] of Object.entries(changes)) {
        if ((SERVER_FIELDS as readonly string[]).includes(k)) continue;
        if (valuesEqual(current[k], v)) continue;
        patch[k] = v;
        base[k] = current[k] ?? null;
      }
      if (Object.keys(patch).length === 0) return false;
      await t.put({ ...current, ...patch });
      const entry: OutboxEntry = {
        kind: 'update',
        table,
        rowId: id,
        patch,
        base,
        baseVersion: Number(current.version ?? 1),
        createdAt: nowIso(),
        attempts: 0,
      };
      await this.db.outbox.add(entry);
      return true;
    });
    if (changed) this.notify();
    return changed;
  }

  /** Suppression logique : propagée aux autres appareils via deleted_at. */
  remove(table: SyncedTable, id: string): Promise<boolean> {
    return this.update(table, id, { deleted_at: nowIso() } as never);
  }

  /** Restaure une ligne supprimée logiquement (annulation). */
  restore(table: SyncedTable, id: string): Promise<boolean> {
    return this.update(table, id, { deleted_at: null } as never);
  }

  /**
   * Appel de fonction serveur mis en file. `applyLocally` écrit les effets
   * attendus en local ; `overlays` les décrit pour qu'une synchronisation
   * entrante ne les efface pas avant confirmation par le serveur.
   */
  async enqueueRpc(
    fn: 'finalize_trip',
    args: Row,
    overlays: Array<{ table: SyncedTable; rowId: string; patch: Row }>,
    tables: SyncedTable[],
    applyLocally: () => Promise<void>,
  ): Promise<void> {
    await this.db.transaction(
      'rw',
      [this.db.outbox, ...tables.map((t) => this.db.syncedTable(t))],
      async () => {
        await applyLocally();
        const entry: OutboxEntry = { kind: 'rpc', fn, args, overlays, createdAt: nowIso(), attempts: 0 };
        await this.db.outbox.add(entry);
      },
    );
    this.notify();
  }
}
