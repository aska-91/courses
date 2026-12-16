import { describe, expect, it } from 'vitest';
import { coalescePatches, overlayPending, threeWayMerge, valuesEqual } from './merge';

describe('fusion à trois voies', () => {
  it('applique un champ que personne d’autre n’a modifié', () => {
    const r = threeWayMerge({ quantity: 3 }, { quantity: 1 }, { quantity: 1, checked: true });
    expect(r).toEqual({ toApply: { quantity: 3 }, conflicts: [] });
  });

  it('fusionne des modifications de champs différents (cocher + quantité)', () => {
    // A a changé la quantité hors ligne ; B a coché entre-temps.
    const r = threeWayMerge({ quantity: 3 }, { quantity: 1 }, { quantity: 1, checked: true });
    expect(r.toApply).toEqual({ quantity: 3 });
    expect(r.conflicts).toHaveLength(0);
  });

  it('ignore une modification identique déjà présente', () => {
    const r = threeWayMerge({ checked: true }, { checked: false }, { checked: true });
    expect(r).toEqual({ toApply: {}, conflicts: [] });
  });

  it('signale un conflit sur le même champ sans écraser le serveur', () => {
    const r = threeWayMerge({ quantity: 3 }, { quantity: 1 }, { quantity: 2 });
    expect(r.toApply).toEqual({});
    expect(r.conflicts).toEqual([{ field: 'quantity', base: 1, local: 3, remote: 2 }]);
  });

  it('dernier écrit gagne pour l’ordre d’affichage', () => {
    const r = threeWayMerge({ position: 5 }, { position: 1 }, { position: 2 });
    expect(r).toEqual({ toApply: { position: 5 }, conflicts: [] });
  });

  it('compare les numeric renvoyés en texte', () => {
    expect(valuesEqual('1.500', 1.5)).toBe(true);
    expect(valuesEqual('2026-01-01T10:00:00+00:00', '2026-01-01T10:00:00.000Z')).toBe(true);
    expect(valuesEqual(null, undefined)).toBe(true);
    expect(valuesEqual('', 0)).toBe(false);
  });

  it('combine deux patchs hors ligne en gardant la base la plus ancienne', () => {
    const c = coalescePatches(
      { patch: { quantity: 2 }, base: { quantity: 1 } },
      { patch: { quantity: 3, note: 'bio' }, base: { quantity: 2, note: null } },
    );
    expect(c).toEqual({ patch: { quantity: 3, note: 'bio' }, base: { quantity: 1, note: null } });
  });

  it('superpose les modifications locales en attente', () => {
    expect(overlayPending({ id: 'x', name: 'Lait', quantity: 1 }, [{ quantity: 2 }, { name: 'Lait bio' }])).toEqual({
      id: 'x',
      name: 'Lait bio',
      quantity: 2,
    });
  });
});
