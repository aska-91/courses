import { describe, expect, it } from 'vitest';
import { areCompatible, convert, formatQuantity, normalizePrice } from './units';
import { formatMoney, parseDecimal, resolveLinePrice, roundMoney, sumMoney } from './money';
import { duplicateKey, matchScore, normalizeSearch } from './text';
import { parseQuickAdd } from './quickAdd';
import { guessCategoryName } from './categorize';

describe('unités', () => {
  it('convertit masses et volumes', () => {
    expect(convert(500, 'g', 'kg')).toBe(0.5);
    expect(convert(1.5, 'kg', 'g')).toBe(1500);
    expect(convert(75, 'cl', 'l')).toBe(0.75);
    expect(convert(330, 'ml', 'cl')).toBe(33);
  });
  it('refuse les conversions incompatibles', () => {
    expect(convert(1, 'kg', 'l')).toBeNull();
    expect(convert(1, 'paquet', 'piece')).toBeNull();
    expect(convert(1, 'paquet', 'boite')).toBeNull();
    expect(areCompatible('paquet', 'paquet')).toBe(true);
  });
  it('normalise les prix au kg, au litre, à l’unité', () => {
    expect(normalizePrice(2.49, 500, 'g')).toEqual({ value: 4.98, unit: 'kg' });
    expect(normalizePrice(1.19, 75, 'cl')).toEqual({ value: 1.5867, unit: 'l' });
    expect(normalizePrice(3, 6, 'piece')).toEqual({ value: 0.5, unit: 'piece' });
    expect(normalizePrice(2, 0, 'kg')).toBeNull();
    expect(normalizePrice(-1, 1, 'kg')).toBeNull();
  });
  it('formate les quantités en français', () => {
    expect(formatQuantity(1.5, 'kg')).toBe('1,5 kg');
    expect(formatQuantity(3, 'piece')).toBe('3 pièces');
    expect(formatQuantity(1, 'boite')).toBe('1 boîte');
    expect(formatQuantity(null, null)).toBe('');
  });
});

describe('montants', () => {
  it('analyse les saisies françaises', () => {
    expect(parseDecimal('2,49')).toBe(2.49);
    expect(parseDecimal(' 2.49 € ')).toBe(2.49);
    expect(parseDecimal('1 234,5')).toBe(1234.5);
    expect(parseDecimal('')).toBeNull();
    expect(parseDecimal('abc')).toBeNull();
    expect(parseDecimal('1,2,3')).toBeNull();
  });
  it('additionne sans erreur de flottant', () => {
    expect(sumMoney([0.1, 0.2])).toBe(0.3);
    expect(sumMoney([1.15, 2.3, null, 4.05])).toBe(7.5);
    expect(roundMoney(1.005)).toBe(1.01);
  });
  it('déduit le prix manquant d’une ligne', () => {
    expect(resolveLinePrice(3, 1.99, null)).toEqual({ unitPrice: 1.99, totalPrice: 5.97 });
    expect(resolveLinePrice(6, null, 5.94)).toEqual({ unitPrice: 0.99, totalPrice: 5.94 });
    expect(resolveLinePrice(2, 1.5, 2.5)).toEqual({ unitPrice: 1.5, totalPrice: 2.5 }); // le payé fait foi
    expect(resolveLinePrice(1, null, null)).toEqual({ unitPrice: null, totalPrice: null });
  });
  it('formate en euros', () => {
    expect(formatMoney(12.5).replace(/\s/g, ' ')).toBe('12,50 €');
    expect(formatMoney(null)).toBe('—');
  });
});

describe('texte', () => {
  it('normalise accents et casse', () => {
    expect(normalizeSearch('Crème Fraîche ÉPAISSE')).toBe('creme fraiche epaisse');
    expect(normalizeSearch('Œufs')).toBe('oeufs');
  });
  it('détecte les doublons simples', () => {
    expect(duplicateKey('Tomates')).toBe(duplicateKey('tomate'));
    expect(duplicateKey('Poireaux')).toBe(duplicateKey('poireau'));
    expect(duplicateKey('Lait')).not.toBe(duplicateKey('Lait de coco'));
  });
  it('classe les correspondances', () => {
    expect(matchScore('Tomates cerises', 'tom')).toBeGreaterThan(matchScore('Pâte de tomates', 'tom'));
    expect(matchScore('Pâte de tomates', 'tom')).toBeGreaterThan(0);
    expect(matchScore('Lait', 'xyz')).toBe(0);
    expect(matchScore('Crème fraîche', 'creme')).toBe(80);
  });
});

describe('saisie rapide', () => {
  it.each([
    ['tomates', { name: 'Tomates', quantity: null, unit: null }],
    ['2 kg tomates', { name: 'Tomates', quantity: 2, unit: 'kg' }],
    ['500g farine', { name: 'Farine', quantity: 500, unit: 'g' }],
    ['tomates 2kg', { name: 'Tomates', quantity: 2, unit: 'kg' }],
    ['6 lait', { name: 'Lait', quantity: 6, unit: null }],
    ['lait x6', { name: 'Lait', quantity: 6, unit: null }],
    ['3 bouteilles d’eau', { name: 'Eau', quantity: 3, unit: 'bouteille' }],
    ['1,5 l jus d\'orange', { name: 'Jus d\'orange', quantity: 1.5, unit: 'l' }],
    ['2 paquets de pâtes', { name: 'Pâtes', quantity: 2, unit: 'paquet' }],
    ['4 yaourts nature', { name: 'Yaourts nature', quantity: 4, unit: null }],
  ])('« %s »', (input, expected) => {
    expect(parseQuickAdd(input)).toEqual(expected);
  });
});

describe('catégorie proposée', () => {
  it.each([
    ['Tomates cerises', 'Fruits et légumes'],
    ['Pommes de terre', 'Fruits et légumes'],
    ['Lait demi-écrémé', 'Produits laitiers'],
    ['Œufs bio', 'Produits laitiers'],
    ['Steak haché', 'Viandes et poissons'],
    ['Vinaigre blanc', 'Entretien'],
    ['Vinaigre balsamique', 'Épicerie'],
    ['Eau gazeuse', 'Boissons'],
    ['Papier toilette', 'Hygiène'],
  ])('%s → %s', (name, cat) => {
    expect(guessCategoryName(name)).toBe(cat);
  });
  it('ne devine pas au hasard', () => {
    expect(guessCategoryName('Truc inconnu')).toBeNull();
  });
});
