import type { Row } from '@/data/db';
import type { Household, Member, SyncedTable } from '@/data/types';
import { RemoteError, type RemoteApi } from './remote';

/**
 * Serveur simulé en mémoire reproduisant la sémantique de la base :
 * version incrémentée et updated_at serveur à chaque écriture,
 * insertion idempotente, mise à jour conditionnelle à la version.
 * Sert aux tests des scénarios de synchronisation.
 */
export class FakeRemote implements RemoteApi {
  tables = new Map<SyncedTable, Map<string, Row>>();
  household: Household;
  members: Member[] = [];
  online = true;
  /** Simule une coupure APRÈS l'écriture serveur (réponse perdue). */
  dropNextResponse = false;
  private clock = Date.parse('2026-01-01T10:00:00Z');
  rpcCalls: Array<{ fn: string; args: Row }> = [];
  rejectTables = new Set<SyncedTable>();

  constructor(readonly householdId: string) {
    this.household = {
      id: householdId, name: 'Foyer test', currency: 'EUR', timezone: 'Europe/Paris',
      created_by: null, created_at: this.tick(), updated_at: this.tick(), version: 1,
    };
  }

  private tick(): string {
    this.clock += 1000;
    return new Date(this.clock).toISOString();
  }

  private t(table: SyncedTable): Map<string, Row> {
    let m = this.tables.get(table);
    if (!m) this.tables.set(table, (m = new Map()));
    return m;
  }

  private check(): void {
    if (!this.online) throw new RemoteError('network', 'Hors ligne');
  }

  private respond<T>(value: T): T {
    if (this.dropNextResponse) {
      this.dropNextResponse = false;
      throw new RemoteError('network', 'Connexion perdue');
    }
    return structuredClone(value);
  }

  /** Écriture directe « par un autre client » (sans passer par un moteur). */
  serverUpdate(table: SyncedTable, id: string, patch: Row): Row {
    const row = this.t(table).get(id);
    if (!row) throw new Error('absent');
    const next = { ...row, ...patch, version: Number(row.version) + 1, updated_at: this.tick() };
    this.t(table).set(id, next);
    return next;
  }

  get(table: SyncedTable, id: string): Row | undefined {
    return this.t(table).get(id);
  }

  async insert(table: SyncedTable, row: Row): Promise<Row | null> {
    this.check();
    if (this.rejectTables.has(table)) throw new RemoteError('rejected', 'violation de contrainte', '23514');
    const m = this.t(table);
    if (m.has(String(row.id))) return this.respond(null);
    const now = this.tick();
    const stored = { ...row, version: 1, created_at: now, updated_at: now };
    m.set(String(row.id), stored);
    return this.respond(stored);
  }

  async updateIfVersion(table: SyncedTable, id: string, patch: Row, version: number): Promise<Row | null> {
    this.check();
    const row = this.t(table).get(id);
    if (!row || Number(row.version) !== version) return this.respond(null);
    return this.respond(this.serverUpdate(table, id, patch));
  }

  async fetchRow(table: SyncedTable, id: string): Promise<Row | null> {
    this.check();
    return this.respond(this.t(table).get(id) ?? null);
  }

  async rpc(fn: string, args: Row): Promise<unknown> {
    this.check();
    if (fn === 'finalize_trip') {
      const trip = args.p_trip as Row;
      if (!this.t('shopping_trips').has(String(trip.id))) {
        this.rpcCalls.push({ fn, args });
        const now = this.tick();
        this.t('shopping_trips').set(String(trip.id), { ...trip, version: 1, created_at: now, updated_at: now, deleted_at: null });
        for (const p of args.p_purchases as Row[]) {
          this.t('purchases').set(String(p.id), { ...p, household_id: trip.household_id, trip_id: trip.id, version: 1, created_at: now, updated_at: now, deleted_at: null });
        }
        for (const itemId of args.p_done_item_ids as string[]) {
          if (this.t('list_items').get(itemId)?.deleted_at == null) this.serverUpdate('list_items', itemId, { deleted_at: now });
        }
      }
      return this.respond(trip.id);
    }
    throw new RemoteError('rejected', `fonction inconnue ${fn}`);
  }

  async pull(table: SyncedTable, householdId: string, since: string | null, offset: number, limit: number): Promise<Row[]> {
    this.check();
    const rows = [...this.t(table).values()]
      .filter((r) => r.household_id === householdId && (since == null || Date.parse(String(r.updated_at)) > Date.parse(since)))
      .sort((a, b) => Date.parse(String(a.updated_at)) - Date.parse(String(b.updated_at)) || String(a.id).localeCompare(String(b.id)));
    return structuredClone(rows.slice(offset, offset + limit));
  }

  async fetchHousehold(): Promise<{ household: Household | null; members: Member[] }> {
    this.check();
    return structuredClone({ household: this.household, members: this.members });
  }
}
