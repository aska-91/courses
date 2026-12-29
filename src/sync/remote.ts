import type { Row } from '@/data/db';
import type { Household, Member, SyncedTable } from '@/data/types';

/**
 * Erreur distante classée :
 *  - network  : pas de réseau / serveur indisponible → on réessaiera ;
 *  - auth     : session expirée → on réessaiera après rafraîchissement ;
 *  - rejected : refus définitif (droits, contrainte) → signalé à l'utilisateur.
 */
export class RemoteError extends Error {
  constructor(
    readonly kind: 'network' | 'auth' | 'rejected',
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'RemoteError';
  }
}

/** Accès au serveur utilisé par le moteur de synchronisation (remplaçable en test). */
export interface RemoteApi {
  /** Insertion idempotente (un doublon d'id est ignoré) ; renvoie la ligne serveur. */
  insert(table: SyncedTable, row: Row): Promise<Row | null>;
  /** Mise à jour conditionnelle : null si la version a changé ou si la ligne est absente. */
  updateIfVersion(table: SyncedTable, id: string, patch: Row, version: number): Promise<Row | null>;
  fetchRow(table: SyncedTable, id: string): Promise<Row | null>;
  rpc(fn: string, args: Row): Promise<unknown>;
  /** Lignes modifiées depuis `since` (exclu), triées par updated_at puis id. */
  pull(table: SyncedTable, householdId: string, since: string | null, offset: number, limit: number): Promise<Row[]>;
  fetchHousehold(householdId: string): Promise<{ household: Household | null; members: Member[] }>;
}
