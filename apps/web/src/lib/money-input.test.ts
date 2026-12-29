import { describe, expect, it } from 'vitest';
import { inputToMinor, minorToInput } from './money-input';

describe('saisie des montants', () => {
  it.each([
    ['15,49', 1549],
    ['15.49', 1549],
    ['15', 1500],
    ['1 299,50', 129950],
    ['0,05', 5],
  ])('« %s » → %i centimes', (text, minor) => {
    expect(inputToMinor(text)).toBe(minor);
  });

  it('un champ vide vaut zéro, un texte sans chiffre est refusé', () => {
    expect(inputToMinor('   ')).toBe(0);
    expect(inputToMinor('abc')).toBeNull();
  });

  it.each([
    [1549, '15,49'],
    [1500, '15,00'],
    [5, '0,05'],
    [-5, '-0,05'],
    [-1549, '-15,49'],
  ])('%i centimes → « %s »', (minor, text) => {
    expect(minorToInput(minor)).toBe(text);
  });

  it('un montant saisi puis réaffiché ne change pas (aucun flottant)', () => {
    for (const minor of [1, 10, 99, 100, 101, 1549, 999999, 123456789]) {
      expect(inputToMinor(minorToInput(minor))).toBe(minor);
    }
  });
});
