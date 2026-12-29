/** Normalisation pour la recherche : minuscules, sans accents ni ponctuation. */
export function normalizeSearch(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Forme « clé » d'un nom pour détecter les doublons (pluriels simples ignorés). */
export function duplicateKey(input: string): string {
  return normalizeSearch(input)
    .split(' ')
    .filter(Boolean)
    .map((w) => (w.length > 3 ? w.replace(/(s|x)$/, '') : w))
    .join(' ');
}

/** Première lettre en majuscule, espaces superflus retirés. */
export function tidyName(input: string): string {
  const t = input.replace(/\s+/g, ' ').trim();
  return t.charAt(0).toLocaleUpperCase('fr-FR') + t.slice(1);
}

export interface Searchable {
  name: string;
}

/**
 * Score de pertinence d'un nom pour une requête (0 = aucune correspondance).
 * Préfixe > début de mot > sous-chaîne. Simple, rapide, explicable.
 */
export function matchScore(name: string, query: string): number {
  const n = normalizeSearch(name);
  const q = normalizeSearch(query);
  if (!q) return 0;
  if (n === q) return 100;
  if (n.startsWith(q)) return 80;
  if (n.split(' ').some((w) => w.startsWith(q))) return 60;
  if (n.includes(q)) return 40;
  // Tous les mots de la requête présents en début de mot
  const words = q.split(' ');
  if (words.length > 1 && words.every((w) => n.split(' ').some((nw) => nw.startsWith(w)))) return 30;
  return 0;
}
