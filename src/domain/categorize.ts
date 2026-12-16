import { normalizeSearch } from './text';

/**
 * Proposition de catégorie à partir du nom d'un produit nouveau.
 * Règle explicable : premier mot-clé reconnu. Dès qu'un produit existe dans
 * le catalogue, c'est SA catégorie (choisie par le foyer) qui est utilisée.
 *
 * Les clés correspondent aux noms des catégories créées par défaut ;
 * si le foyer les a renommées, aucune proposition n'est faite.
 */
const KEYWORDS: Record<string, string[]> = {
  'Fruits et légumes': [
    'tomate', 'pomme', 'poire', 'banane', 'orange', 'citron', 'clementine', 'mandarine', 'kiwi', 'raisin',
    'fraise', 'framboise', 'myrtille', 'cerise', 'abricot', 'peche', 'nectarine', 'prune', 'melon', 'pasteque',
    'ananas', 'mangue', 'avocat', 'salade', 'laitue', 'mache', 'roquette', 'epinard', 'carotte', 'courgette',
    'aubergine', 'poivron', 'concombre', 'oignon', 'echalote', 'ail', 'poireau', 'chou', 'brocoli',
    'champignon', 'haricot vert', 'petits pois', 'radis', 'navet', 'betterave', 'celeri', 'fenouil',
    'patate', 'pomme de terre', 'pommes de terre', 'potiron', 'courge', 'persil', 'coriandre', 'basilic',
    'ciboulette', 'menthe', 'gingembre', 'fruit', 'legume',
  ],
  'Produits laitiers': [
    'lait', 'yaourt', 'yogourt', 'fromage', 'beurre', 'creme', 'emmental', 'comte', 'camembert', 'brie',
    'mozzarella', 'parmesan', 'chevre', 'feta', 'ricotta', 'mascarpone', 'skyr', 'petit suisse',
    'fromage blanc', 'oeuf', 'oeufs', 'raclette',
  ],
  'Viandes et poissons': [
    'poulet', 'dinde', 'boeuf', 'steak', 'hache', 'porc', 'jambon', 'lardon', 'saucisse', 'merguez', 'veau',
    'agneau', 'canard', 'roti', 'escalope', 'cote', 'filet', 'saumon', 'thon', 'cabillaud', 'colin',
    'crevette', 'moule', 'poisson', 'viande', 'chorizo', 'saucisson', 'bacon',
  ],
  'Boulangerie': ['pain', 'baguette', 'brioche', 'croissant', 'viennoiserie', 'pain de mie', 'biscotte'],
  'Épicerie': [
    'pates', 'spaghetti', 'riz', 'farine', 'sucre', 'sel', 'poivre', 'huile', 'vinaigre', 'moutarde',
    'ketchup', 'mayonnaise', 'sauce', 'conserve', 'cafe', 'the', 'chocolat', 'cereales', 'biscuit',
    'confiture', 'miel', 'lentille', 'pois chiche', 'semoule', 'quinoa', 'epice', 'bouillon', 'levure',
    'compote', 'gateau', 'chips', 'noix', 'amande', 'olive', 'thon en boite', 'mais',
  ],
  'Surgelés': ['surgele', 'glace', 'pizza surgelee', 'frites', 'congele', 'sorbet', 'poelee'],
  'Boissons': [
    'eau', 'jus', 'soda', 'coca', 'limonade', 'sirop', 'biere', 'vin', 'cidre', 'champagne', 'boisson',
    'perrier', 'tisane',
  ],
  'Hygiène': [
    'shampoing', 'shampooing', 'gel douche', 'savon', 'dentifrice', 'brosse a dents', 'deodorant',
    'papier toilette', 'mouchoir', 'coton', 'rasoir', 'creme solaire', 'couche', 'serviette hygienique',
    'tampon', 'lingette',
  ],
  'Entretien': [
    'lessive', 'liquide vaisselle', 'pastille lave', 'eponge', 'javel', 'nettoyant', 'sac poubelle',
    'essuie tout', 'sopalin', 'adoucissant', 'vinaigre blanc', 'film alimentaire', 'aluminium', 'detartrant',
  ],
};

const ENTRIES: Array<[string, string]> = Object.entries(KEYWORDS).flatMap(([cat, words]) =>
  words.map((w) => [normalizeSearch(w), cat] as [string, string]),
);
// Mots-clés longs d'abord : « vinaigre blanc » (Entretien) avant « vinaigre » (Épicerie).
ENTRIES.sort((a, b) => b[0].length - a[0].length);

export function guessCategoryName(productName: string): string | null {
  const n = ` ${normalizeSearch(productName)} `;
  for (const [kw, cat] of ENTRIES) {
    // correspondance au début d'un mot ; pluriels simples tolérés
    const re = new RegExp(String.raw` ${kw.replace(/ /g, ' ')}(s|x)? `);
    if (re.test(n)) return cat;
  }
  return null;
}
