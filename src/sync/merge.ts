/**
 * Fusion à trois voies d'une modification locale avec l'état serveur.
 *
 * Une modification locale est un « patch » (champs modifiés) accompagné de la
 * valeur de ces champs AVANT modification (« base »). Au moment de l'envoi :
 *  - si le serveur a toujours la valeur de base pour un champ → on applique ;
 *  - si le serveur a déjà la même valeur que le patch → rien à faire ;
 *  - sinon quelqu'un d'autre a modifié CE MÊME champ → conflit.
 * Des modifications concurrentes sur des champs différents (ex. l'un coche,
 * l'autre change la quantité) fusionnent donc sans perte.
 *
 * Résolution d'un conflit : la valeur du serveur est conservée (elle est déjà
 * visible par les autres membres) et le conflit est enregistré pour être
 * montré à l'utilisateur, qui peut réappliquer sa valeur. Exception : les
 * champs « sans importance » (ordre d'affichage) où le dernier écrit gagne.
 */

export type Row = Record<string, unknown>;

export interface FieldConflict {
  field: string;
  base: unknown;
  local: unknown;
  remote: unknown;
}

export interface MergeResult {
  /** Champs à envoyer au serveur (peut être vide). */
  toApply: Row;
  conflicts: FieldConflict[];
}

/** Champs pour lesquels la dernière écriture gagne silencieusement. */
export const LAST_WRITE_WINS_FIELDS = new Set(['position', 'updated_at']);

export function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null && b == null) return true;
  // Les numeric Postgres peuvent revenir en nombre ou en texte selon la voie.
  if ((typeof a === 'number' || typeof a === 'string') && (typeof b === 'number' || typeof b === 'string')) {
    const na = Number(a);
    const nb = Number(b);
    if (a !== '' && b !== '' && Number.isFinite(na) && Number.isFinite(nb)) return na === nb;
  }
  // Horodatages ISO : comparer les instants
  if (typeof a === 'string' && typeof b === 'string') {
    const ta = Date.parse(a);
    const tb = Date.parse(b);
    if (/^\d{4}-\d{2}-\d{2}T/.test(a) && /^\d{4}-\d{2}-\d{2}T/.test(b) && !Number.isNaN(ta)) return ta === tb;
  }
  if (typeof a === 'object' && typeof b === 'object' && a && b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }
  return false;
}

export function threeWayMerge(patch: Row, base: Row, remote: Row): MergeResult {
  const toApply: Row = {};
  const conflicts: FieldConflict[] = [];
  for (const [field, local] of Object.entries(patch)) {
    const remoteValue = remote[field];
    if (valuesEqual(remoteValue, local)) continue; // déjà à jour
    if (LAST_WRITE_WINS_FIELDS.has(field) || valuesEqual(remoteValue, base[field])) {
      toApply[field] = local;
    } else {
      conflicts.push({ field, base: base[field], local, remote: remoteValue });
    }
  }
  return { toApply, conflicts };
}

/**
 * Combine deux patchs successifs sur la même ligne (file d'attente hors ligne) :
 * la base la plus ancienne est conservée pour chaque champ.
 */
export function coalescePatches(
  first: { patch: Row; base: Row },
  second: { patch: Row; base: Row },
): { patch: Row; base: Row } {
  const base: Row = { ...second.base, ...first.base };
  return { patch: { ...first.patch, ...second.patch }, base };
}

/** Applique les patchs locaux en attente par-dessus une ligne serveur. */
export function overlayPending<T extends Row>(serverRow: T, pending: ReadonlyArray<Row>): T {
  return pending.reduce<T>((acc, p) => ({ ...acc, ...p }), serverRow);
}
