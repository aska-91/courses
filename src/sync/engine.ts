import type { ConflictRecord, CoursesDB, OutboxEntry, Row } from '@/data/db';
import { NUMERIC_FIELDS, SYNCED_TABLES, type SyncedTable } from '@/data/types';
import { overlayPending, threeWayMerge } from './merge';
import { RemoteError, type RemoteApi } from './remote';

export interface SyncStatus {
  state: 'idle' | 'syncing' | 'offline' | 'error';
  pending: number;
  conflicts: number;
  lastSyncAt: string | null;
  lastError: string | null;
}

export interface SyncOptions {
  /** Recouvrement du curseur de synchronisation (transactions concurrentes). */
  overlapMs?: number;
  pageSize?: number;
  now?: () => Date;
}

const FIELD_LABELS: Record<string, string> = {
  name: 'le nom',
  quantity: 'la quantité',
  unit: "l'unité",
  checked: "l'état coché",
  note: 'la note',
  priority: 'la priorité',
  category_id: 'la catégorie',
  store_id: "l'enseigne",
  total_price: 'le prix total',
  unit_price: 'le prix unitaire',
  total_amount: 'le montant payé',
  price: 'le prix',
};

/** Convertit les numeric renvoyés en texte par PostgREST. */
export function normalizeServerRow(table: SyncedTable, row: Row): Row {
  const fields = NUMERIC_FIELDS[table];
  if (!fields) return row;
  const out: Row = { ...row };
  for (const f of fields) {
    const v = out[f];
    if (typeof v === 'string') out[f] = Number(v);
  }
  return out;
}

function rowLabel(row: Row | undefined | null, fallback: string): string {
  const v = row?.name ?? row?.product_name ?? row?.store_name;
  return typeof v === 'string' && v ? v : fallback;
}

/**
 * Moteur de synchronisation :
 *  1. PUSH : envoie la file outbox dans l'ordre, avec verrou optimiste (version)
 *     et fusion à trois voies en cas de modification concurrente ;
 *  2. PULL : récupère les lignes modifiées depuis le dernier curseur
 *     (updated_at serveur), en réappliquant les modifications locales encore
 *     en attente par-dessus.
 * Les appels concurrents à sync() sont regroupés (jamais deux à la fois).
 */
export class SyncEngine {
  private running: Promise<void> | null = null;
  private rerun = false;
  private listeners = new Set<(s: SyncStatus) => void>();
  private status: SyncStatus = { state: 'idle', pending: 0, conflicts: 0, lastSyncAt: null, lastError: null };
  private readonly overlapMs: number;
  private readonly pageSize: number;
  private readonly now: () => Date;

  constructor(
    private readonly db: CoursesDB,
    private readonly remote: RemoteApi,
    private readonly householdId: string,
    options: SyncOptions = {},
  ) {
    this.overlapMs = options.overlapMs ?? 60_000;
    this.pageSize = options.pageSize ?? 500;
    this.now = options.now ?? (() => new Date());
  }

  getStatus(): SyncStatus {
    return this.status;
  }

  subscribe(listener: (s: SyncStatus) => void): () => void {
    this.listeners.add(listener);
    listener(this.status);
    return () => this.listeners.delete(listener);
  }

  private async setStatus(patch: Partial<SyncStatus>): Promise<void> {
    const [pending, conflicts] = await Promise.all([this.db.outbox.count(), this.db.conflicts.count()]);
    this.status = { ...this.status, ...patch, pending, conflicts };
    for (const l of this.listeners) l(this.status);
  }

  /** Met à jour le compteur de modifications en attente (après une écriture locale). */
  refreshCounts(): Promise<void> {
    return this.setStatus({});
  }

  /** Lance une synchronisation (ou en programme une à la fin de celle en cours). */
  sync(): Promise<void> {
    if (this.running) {
      this.rerun = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        do {
          this.rerun = false;
          await this.runOnce();
        } while (this.rerun);
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  private async runOnce(): Promise<void> {
    await this.setStatus({ state: 'syncing' });
    try {
      const pushed = await this.push();
      await this.pull();
      await this.setStatus({
        state: pushed === 'done' ? 'idle' : 'offline',
        lastSyncAt: this.now().toISOString(),
        lastError: null,
      });
    } catch (e) {
      const offline = e instanceof RemoteError && e.kind !== 'rejected';
      await this.setStatus({
        state: offline ? 'offline' : 'error',
        lastError: e instanceof Error ? e.message : String(e),
      });
    }
  }

  // ---------------------------------------------------------------------------
  // PUSH
  // ---------------------------------------------------------------------------

  /** Envoie la file ; « blocked » si le réseau manque (on réessaiera). */
  async push(): Promise<'done' | 'blocked'> {
    for (;;) {
      const entry = await this.db.outbox.orderBy('seq').first();
      if (!entry) return 'done';
      try {
        await this.pushEntry(entry);
      } catch (e) {
        if (e instanceof RemoteError && e.kind === 'rejected') {
          await this.reject(entry, e);
          continue;
        }
        await this.db.outbox.update(entry.seq!, {
          attempts: entry.attempts + 1,
          lastError: e instanceof Error ? e.message : String(e),
        });
        if (e instanceof RemoteError) return 'blocked';
        throw e;
      }
    }
  }

  private async pushEntry(entry: OutboxEntry): Promise<void> {
    if (entry.kind === 'rpc') {
      await this.remote.rpc(entry.fn, entry.args);
      await this.db.outbox.delete(entry.seq!);
      return;
    }
    if (entry.kind === 'insert') {
      let server = await this.remote.insert(entry.table, entry.row);
      // Doublon ignoré : l'insertion a déjà réussi lors d'un envoi précédent.
      server ??= await this.remote.fetchRow(entry.table, entry.rowId);
      if (!server) throw new RemoteError('rejected', 'Insertion refusée par le serveur');
      await this.complete(entry, entry.table, server, true);
      return;
    }
    await this.pushUpdate(entry);
  }

  private async pushUpdate(entry: Extract<OutboxEntry, { kind: 'update' }>): Promise<void> {
    const { table, rowId } = entry;
    const isDelete = entry.patch.deleted_at != null;
    let patch = entry.patch;
    let version = entry.baseVersion;
    let clean = true;

    for (let attempt = 0; attempt < 5; attempt++) {
      const updated = await this.remote.updateIfVersion(table, rowId, patch, version);
      if (updated) {
        await this.complete(entry, table, updated, clean);
        return;
      }
      // La version a changé : quelqu'un d'autre a modifié la ligne.
      const remote = await this.remote.fetchRow(table, rowId);
      if (!remote) {
        await this.addConflict({
          table, rowId, kind: 'deleted', label: rowLabel(await this.db.syncedTable(table).get(rowId), table),
          message: "Cet élément n'existe plus sur le serveur : votre modification n'a pas été appliquée.",
        });
        await this.db.transaction('rw', [this.db.outbox, this.db.syncedTable(table)], async () => {
          await this.db.outbox.delete(entry.seq!);
          await this.db.syncedTable(table).delete(rowId);
        });
        return;
      }
      const remoteDeleted = remote.deleted_at != null;
      if (isDelete) {
        if (remoteDeleted) {
          await this.complete(entry, table, remote, clean);
          return;
        }
        // La suppression explicite l'emporte.
        patch = { deleted_at: entry.patch.deleted_at };
        version = Number(remote.version);
        continue;
      }
      if (remoteDeleted && !('deleted_at' in patch)) {
        await this.addConflict({
          table, rowId, kind: 'deleted', label: rowLabel(remote, table),
          message: 'Supprimé par un autre membre du foyer : votre modification n’a pas été appliquée.',
        });
        await this.complete(entry, table, remote, false);
        return;
      }
      const { toApply, conflicts } = threeWayMerge(patch, entry.base, remote);
      for (const c of conflicts) {
        clean = false;
        await this.addConflict({
          table, rowId, kind: 'field', field: c.field, localValue: c.local, remoteValue: c.remote,
          label: rowLabel(remote, table),
          message: `${FIELD_LABELS[c.field] ?? c.field} a été modifié(e) en même temps par un autre membre ; sa valeur a été conservée.`,
        });
      }
      if (Object.keys(toApply).length === 0) {
        await this.complete(entry, table, remote, clean);
        return;
      }
      patch = toApply;
      version = Number(remote.version);
    }
    throw new RemoteError('network', 'Trop de modifications concurrentes, nouvel essai plus tard');
  }

  /**
   * Termine un envoi : retire l'entrée de la file, applique la ligne serveur
   * et, si l'envoi s'est fait sans conflit, recale la version de base des
   * modifications suivantes de la même ligne (évite un aller-retour inutile).
   */
  private async complete(entry: OutboxEntry, table: SyncedTable, serverRow: Row, rebase: boolean): Promise<void> {
    const t = this.db.syncedTable(table);
    await this.db.transaction('rw', [this.db.outbox, t], async () => {
      await this.db.outbox.delete(entry.seq!);
      const newVersion = Number(serverRow.version);
      if (rebase && entry.kind === 'update') {
        await this.db.outbox
          .where('rowId')
          .equals(entry.rowId)
          .modify((e) => {
            if (e.kind === 'update' && e.table === table && e.baseVersion === entry.baseVersion) {
              e.baseVersion = newVersion;
            }
          });
      } else if (rebase && entry.kind === 'insert') {
        await this.db.outbox
          .where('rowId')
          .equals(entry.rowId)
          .modify((e) => {
            if (e.kind === 'update' && e.table === table && e.baseVersion < newVersion) e.baseVersion = newVersion;
          });
      }
      await this.applyServerRow(table, serverRow, true);
    });
  }

  private async reject(entry: OutboxEntry, error: RemoteError): Promise<void> {
    const table = entry.kind === 'rpc' ? 'rpc' : entry.table;
    const rowId = entry.kind === 'rpc' ? String(entry.args.p_trip && (entry.args.p_trip as Row).id) : entry.rowId;
    const local = entry.kind === 'rpc' ? null : await this.db.syncedTable(entry.table).get(entry.rowId);
    await this.addConflict({
      table, rowId, kind: 'rejected',
      label: entry.kind === 'rpc' ? 'Validation des courses' : rowLabel(local, entry.table),
      message: `Modification refusée par le serveur : ${error.message}`,
    });
    await this.db.outbox.delete(entry.seq!);
    // Rétablit l'état serveur de la ligne concernée.
    if (entry.kind !== 'rpc') {
      try {
        const server = await this.remote.fetchRow(entry.table, entry.rowId);
        await this.db.transaction('rw', [this.db.outbox, this.db.syncedTable(entry.table)], async () => {
          if (server) await this.applyServerRow(entry.table, server, true);
          else if (!(await this.hasPendingInsert(entry.table, entry.rowId))) {
            await this.db.syncedTable(entry.table).delete(entry.rowId);
          }
        });
      } catch {
        /* sera corrigé à la prochaine synchronisation */
      }
    }
  }

  private async hasPendingInsert(table: SyncedTable, rowId: string): Promise<boolean> {
    const entries = await this.db.outbox.where('rowId').equals(rowId).toArray();
    return entries.some((e) => e.kind === 'insert' && e.table === table);
  }

  private async addConflict(c: Omit<ConflictRecord, 'createdAt'>): Promise<void> {
    await this.db.conflicts.add({ ...c, createdAt: this.now().toISOString() });
  }

  // ---------------------------------------------------------------------------
  // PULL
  // ---------------------------------------------------------------------------

  async pull(): Promise<void> {
    const { household, members } = await this.remote.fetchHousehold(this.householdId);
    await this.db.transaction('rw', [this.db.households, this.db.members], async () => {
      if (household) await this.db.households.put(household);
      await this.db.members.where('household_id').equals(this.householdId).delete();
      await this.db.members.bulkPut(members);
    });

    for (const table of SYNCED_TABLES) {
      const key = `cursor:${this.householdId}:${table}`;
      const cursor = (await this.db.meta.get(key))?.value as string | undefined;
      const since = cursor ? new Date(Date.parse(cursor) - this.overlapMs).toISOString() : null;
      let maxSeen = cursor ?? null;
      for (let offset = 0; ; offset += this.pageSize) {
        const rows = await this.remote.pull(table, this.householdId, since, offset, this.pageSize);
        if (rows.length) {
          await this.db.transaction('rw', [this.db.outbox, this.db.syncedTable(table)], async () => {
            for (const r of rows) await this.applyServerRow(table, r, false);
          });
          for (const r of rows) {
            const u = String(r.updated_at);
            if (!maxSeen || Date.parse(u) > Date.parse(maxSeen)) maxSeen = u;
          }
        }
        if (rows.length < this.pageSize) break;
      }
      if (maxSeen && maxSeen !== cursor) await this.db.meta.put({ key, value: maxSeen });
    }
  }

  /** Oublie les curseurs : la prochaine synchronisation relit tout. */
  async resetCursors(): Promise<void> {
    await this.db.meta.where('key').startsWith(`cursor:${this.householdId}:`).delete();
  }

  /**
   * Écrit une ligne serveur en local en préservant les modifications locales
   * encore en attente (elles seront envoyées puis fusionnées côté serveur).
   * Doit être appelé dans une transaction couvrant outbox et la table.
   */
  private async applyServerRow(table: SyncedTable, raw: Row, force: boolean): Promise<void> {
    const server = normalizeServerRow(table, raw);
    const id = String(server.id);
    const t = this.db.syncedTable(table);
    if (!force) {
      const local = await t.get(id);
      if (local && Number(local.version) > Number(server.version)) return; // donnée plus ancienne
    }
    const pending = await this.db.outbox.toArray();
    const patches: Row[] = [];
    for (const e of pending) {
      if (e.kind === 'update' && e.table === table && e.rowId === id) patches.push(e.patch);
      if (e.kind === 'rpc') for (const o of e.overlays) if (o.table === table && o.rowId === id) patches.push(o.patch);
    }
    await t.put({ ...overlayPending(server, patches), version: server.version, updated_at: server.updated_at });
  }
}
