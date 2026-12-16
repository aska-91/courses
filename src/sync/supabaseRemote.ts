import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';
import type { Row } from '@/data/db';
import type { Household, Member, SyncedTable } from '@/data/types';
import { RemoteError, type RemoteApi } from './remote';

/** Codes signifiant un refus définitif (droits, contraintes, données invalides). */
function classify(error: PostgrestError | { message: string; code?: string; status?: number }): RemoteError {
  const code = error.code ?? '';
  const message = error.message || 'Erreur serveur';
  if (code === 'PGRST301' || code === 'PGRST303' || /jwt/i.test(message)) {
    return new RemoteError('auth', 'Session expirée', code);
  }
  if (
    code === '42501' || // privilèges / RLS
    code.startsWith('23') || // contraintes d'intégrité
    code.startsWith('22') || // données invalides
    code === 'P0001' || // exception métier
    code.startsWith('PGRST')
  ) {
    return new RemoteError('rejected', message, code);
  }
  return new RemoteError('network', message, code);
}

async function run<T>(fn: () => PromiseLike<{ data: T; error: PostgrestError | null }>): Promise<T> {
  let result: { data: T; error: PostgrestError | null };
  try {
    result = await fn();
  } catch (e) {
    throw new RemoteError('network', e instanceof Error ? e.message : 'Réseau indisponible');
  }
  if (result.error) throw classify(result.error);
  return result.data;
}

export class SupabaseRemote implements RemoteApi {
  constructor(private readonly client: SupabaseClient) {}

  async insert(table: SyncedTable, row: Row): Promise<Row | null> {
    const data = await run(() =>
      this.client.from(table).upsert(row, { onConflict: 'id', ignoreDuplicates: true }).select('*'),
    );
    return (data as Row[] | null)?.[0] ?? null;
  }

  async updateIfVersion(table: SyncedTable, id: string, patch: Row, version: number): Promise<Row | null> {
    const data = await run(() => this.client.from(table).update(patch).eq('id', id).eq('version', version).select('*'));
    return (data as Row[] | null)?.[0] ?? null;
  }

  async fetchRow(table: SyncedTable, id: string): Promise<Row | null> {
    const data = await run(() => this.client.from(table).select('*').eq('id', id).maybeSingle());
    return (data as Row | null) ?? null;
  }

  async rpc(fn: string, args: Row): Promise<unknown> {
    return run(() => this.client.rpc(fn, args));
  }

  async pull(table: SyncedTable, householdId: string, since: string | null, offset: number, limit: number): Promise<Row[]> {
    const data = await run(() => {
      let q = this.client.from(table).select('*').eq('household_id', householdId);
      if (since) q = q.gt('updated_at', since);
      return q.order('updated_at').order('id').range(offset, offset + limit - 1);
    });
    return (data as Row[] | null) ?? [];
  }

  async fetchHousehold(householdId: string): Promise<{ household: Household | null; members: Member[] }> {
    const [household, members] = await Promise.all([
      run(() => this.client.from('households').select('*').eq('id', householdId).maybeSingle()),
      run(() => this.client.from('household_members').select('*').eq('household_id', householdId)),
    ]);
    return { household: (household as Household | null) ?? null, members: (members as Member[] | null) ?? [] };
  }
}
