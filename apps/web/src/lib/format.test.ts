import { describe, expect, it } from 'vitest';
import { fmtAmount, fmtDate } from './format';

describe('fmtAmount', () => {
  it('formate les devises de Konzia avec espaces fines des milliers', () => {
    expect(fmtAmount(123456789, 'USD')).toBe('1\u202f234\u202f567,89 USD');
    expect(fmtAmount(250000, 'CDF')).toBe('2\u202f500,00 CDF');
    expect(fmtAmount(5, 'CNY')).toBe('0,05 CNY');
  });

  it('garde le signe des montants négatifs, quelle que soit la devise', () => {
    expect(fmtAmount(-500, 'USD')).toBe('-5,00 USD');
    expect(fmtAmount(-50, 'EUR')).toBe('-0,50 EUR');
    expect(fmtAmount(-1250, 'EUR')).toBe('-12,50 EUR');
  });

  it('affiche tel quel un prix indicatif dans une autre devise', () => {
    expect(fmtAmount(1999, 'EUR')).toBe('19,99 EUR');
    expect(fmtAmount(0, 'GBP')).toBe('0,00 GBP');
  });
});

describe('fmtDate', () => {
  it('affiche l’heure de Lubumbashi (UTC+2)', () => {
    expect(fmtDate('2026-12-29T22:30:00Z')).toBe('30 déc. 2026, 00:30');
  });

  it('remplace une date absente par un tiret', () => {
    expect(fmtDate(null)).toBe('—');
  });
});
