import type { CoursesDB } from './db';
import { SYNCED_TABLES } from './types';

export const EXPORT_FORMAT = 'courses-export';
export const EXPORT_VERSION = 1;

/**
 * Export complet des données du foyer (copie locale synchronisée), dans un
 * format JSON documenté (voir DATABASE.md) : les colonnes sont celles de la
 * base PostgreSQL, ce qui permet une restauration ou une migration ailleurs.
 */
export async function exportHouseholdJson(db: CoursesDB, householdId: string): Promise<string> {
  const tables: Record<string, unknown[]> = {};
  for (const t of SYNCED_TABLES) {
    tables[t] = await db.syncedTable(t).where('household_id').equals(householdId).toArray();
  }
  const data = {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exported_at: new Date().toISOString(),
    household: await db.households.get(householdId),
    members: await db.members.where('household_id').equals(householdId).toArray(),
    tables,
  };
  return JSON.stringify(data, null, 2);
}

function csvCell(v: unknown): string {
  if (v == null) return '';
  const s = String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Achats au format CSV (séparateur « ; », décimales à la virgule : Excel FR). */
export async function exportPurchasesCsv(db: CoursesDB, householdId: string): Promise<string> {
  const trips = new Map(
    (await db.shopping_trips.where('household_id').equals(householdId).toArray()).map((t) => [t.id, t]),
  );
  const purchases = (await db.purchases.where('household_id').equals(householdId).toArray())
    .filter((p) => !p.deleted_at && trips.get(p.trip_id) && !trips.get(p.trip_id)!.deleted_at)
    .sort((a, b) => trips.get(a.trip_id)!.purchased_at.localeCompare(trips.get(b.trip_id)!.purchased_at));
  const num = (n: number | null) => (n == null ? '' : String(n).replace('.', ','));
  const header = ['date', 'enseigne', 'produit', 'categorie', 'quantite', 'unite', 'prix_unitaire', 'prix_total', 'promo', 'session'];
  const rows = purchases.map((p) => {
    const t = trips.get(p.trip_id)!;
    return [
      t.purchased_at, t.store_name, p.product_name, p.category_name, num(p.quantity), p.unit,
      num(p.unit_price), num(p.total_price), p.is_promo ? 'oui' : 'non', t.id,
    ].map(csvCell).join(';');
  });
  return '﻿' + [header.join(';'), ...rows].join('\r\n');
}

export function downloadText(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
