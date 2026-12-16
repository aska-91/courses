import { isUnitCode, type UnitCode } from './units';
import { parseDecimal } from './money';
import { tidyName } from './text';

/**
 * Saisie rapide en langage naturel :
 *   « tomates »            → tomates
 *   « 2 kg tomates »       → tomates, 2 kg
 *   « tomates 2kg »        → tomates, 2 kg
 *   « 6 lait » / « lait x6 » → lait, 6
 *   « 3 bouteilles d'eau » → eau, 3 bouteilles
 *   « 1,5 l jus d'orange » → jus d'orange, 1,5 l
 */
export interface QuickAddResult {
  name: string;
  quantity: number | null;
  unit: UnitCode | null;
}

const UNIT_ALIASES: Record<string, UnitCode> = {
  g: 'g', gr: 'g', gramme: 'g', grammes: 'g',
  kg: 'kg', kilo: 'kg', kilos: 'kg', kilogramme: 'kg', kilogrammes: 'kg',
  ml: 'ml', cl: 'cl', l: 'l', litre: 'l', litres: 'l',
  piece: 'piece', pieces: 'piece', pièce: 'piece', pièces: 'piece', pc: 'piece', pcs: 'piece',
  paquet: 'paquet', paquets: 'paquet', pqt: 'paquet',
  boite: 'boite', boites: 'boite', boîte: 'boite', boîtes: 'boite',
  bouteille: 'bouteille', bouteilles: 'bouteille',
  sachet: 'sachet', sachets: 'sachet',
  pot: 'pot', pots: 'pot',
  lot: 'lot', lots: 'lot',
  botte: 'botte', bottes: 'botte',
  tranche: 'tranche', tranches: 'tranche',
};

const NUM = String.raw`(\d+(?:[.,]\d+)?)`;
const UNIT = String.raw`([a-zA-Zàâäéèêëïîôöùûüç]+)`;

function toUnit(token: string | undefined): UnitCode | null {
  if (!token) return null;
  const u = UNIT_ALIASES[token.toLowerCase()];
  return u ?? (isUnitCode(token) ? token : null);
}

function cleanName(raw: string): string {
  return tidyName(raw.replace(/^(de|des|du)\s+/i, '').replace(/^d['’]\s*/i, ''));
}

export function parseQuickAdd(input: string): QuickAddResult {
  const text = input.replace(/\s+/g, ' ').trim();
  if (!text) return { name: '', quantity: null, unit: null };

  // « 2 kg tomates », « 2kg tomates », « 3 bouteilles d'eau »
  let m = new RegExp(String.raw`^${NUM}\s*${UNIT}\s+(.+)$`, 'i').exec(text);
  if (m) {
    const unit = toUnit(m[2]);
    if (unit) return { name: cleanName(m[3]!), quantity: parseDecimal(m[1]!), unit };
  }
  // « 6 lait », « 6x lait », « 6 x lait »
  m = new RegExp(String.raw`^${NUM}\s*(?:x\s*)?(.+)$`, 'i').exec(text);
  if (m && !/^\d/.test(m[2]!)) {
    return { name: cleanName(m[2]!), quantity: parseDecimal(m[1]!), unit: null };
  }
  // « tomates 2kg », « tomates 2 kg »
  m = new RegExp(String.raw`^(.+?)\s+${NUM}\s*${UNIT}$`, 'i').exec(text);
  if (m) {
    const unit = toUnit(m[3]);
    if (unit) return { name: cleanName(m[1]!), quantity: parseDecimal(m[2]!), unit };
  }
  // « lait x6 », « lait 6 »
  m = new RegExp(String.raw`^(.+?)\s+(?:x\s*)?${NUM}$`, 'i').exec(text);
  if (m) {
    return { name: cleanName(m[1]!), quantity: parseDecimal(m[2]!), unit: null };
  }
  return { name: cleanName(text), quantity: null, unit: null };
}
