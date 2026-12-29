import type { QuoteInfo, QuoteLineInfo, QuoteVersionInfo } from '@konzia/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { QuoteComparison } from './quote-comparison';

let seq = 0;
function line(kind: QuoteLineInfo['kind'], amount: number, isEstimate = false): QuoteLineInfo {
  seq += 1;
  return {
    id: `l${seq}`,
    position: seq,
    kind,
    quoteRequestItemId: null,
    description: kind,
    quantity: 1,
    unitAmount: amount,
    amount,
    isEstimate,
  };
}

function quote(
  name: string,
  v: Partial<QuoteVersionInfo> & Pick<QuoteVersionInfo, 'totalAmount'>,
): QuoteInfo {
  seq += 1;
  return {
    id: `q${seq}`,
    quoteRequestId: 'r1',
    organizationName: name,
    organizationSlug: name.toLowerCase(),
    status: 'sent',
    previous: [],
    changeRequest: null,
    customerHasAccount: true,
    current: {
      id: `v${seq}`,
      versionNo: 1,
      status: 'sent',
      currency: 'USD',
      productsAmount: v.totalAmount,
      fxUsdCdf: '2850',
      fxSource: 'BCC',
      fxAt: '2026-12-01T08:00:00Z',
      validUntil: '2026-12-31T00:00:00Z',
      leadTimeMinDays: 20,
      leadTimeMaxDays: 30,
      weightGrams: null,
      assumptions: null,
      cancellationTerms: null,
      sentAt: '2026-12-01T08:00:00Z',
      lines: [],
      ...v,
    },
  };
}

/** Texte visible, balises retirées. */
function render(quotes: QuoteInfo[]): string {
  return renderToStaticMarkup(<QuoteComparison quotes={quotes} />)
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \n]+/g, ' '); // garde les espaces fines insécables des montants
}

/** Nombre de cellules qui portent ce repère. */
function count(text: string, label: string): number {
  return text.split(label).length - 1;
}

describe('QuoteComparison (EF-52)', () => {
  it('n’affiche rien avec moins de deux devis envoyés', () => {
    expect(render([quote('Kaseba', { totalAmount: 10000 })])).toBe('');
    const draft = { ...quote('Mbuyi', { totalAmount: 9000 }), current: null };
    expect(render([quote('Kaseba', { totalAmount: 10000 }), draft])).toBe('');
  });

  it('marque le moins cher et le plus rapide, sans jamais additionner les devis', () => {
    const text = render([
      quote('Kaseba', { totalAmount: 25000, leadTimeMaxDays: 30 }),
      quote('Mbuyi', { totalAmount: 21000, leadTimeMinDays: 10, leadTimeMaxDays: 15 }),
    ]);
    expect(text).toContain('Comparer les 2 devis');
    expect(count(text, 'Moins cher')).toBe(1);
    expect(text).toMatch(/210,00 USD Moins cher/);
    expect(count(text, 'Plus rapide')).toBe(1);
    expect(text).toContain('10–15 jours Plus rapide');
    // Ni total général ni somme des deux devis (460,00 USD).
    expect(text).not.toContain('460,00');
    expect(text).toContain('Les montants ne s’additionnent pas');
  });

  it('ne désigne aucun gagnant en cas d’égalité', () => {
    const text = render([
      quote('Kaseba', { totalAmount: 25000 }),
      quote('Mbuyi', { totalAmount: 25000 }),
    ]);
    expect(text).not.toContain('Moins cher');
    expect(text).not.toContain('Plus rapide');
  });

  it('compare des devises différentes par l’équivalent en CDF au taux copié dans chaque devis', () => {
    const text = render([
      // 100,00 USD × 2850 = 285 000,00 CDF
      quote('Kaseba', { totalAmount: 10000, currency: 'USD', fxUsdCdf: '2850' }),
      quote('Mbuyi', { totalAmount: 26000000, currency: 'CDF', fxUsdCdf: null }),
    ]);
    expect(text).toContain('Équivalent en CDF');
    expect(text).toContain('≈ 285\u202f000,00 CDF');
    expect(text).toMatch(/260\u202f000,00 CDF Moins cher/);
  });

  it('ne compare pas les totaux si un taux manque', () => {
    const text = render([
      quote('Kaseba', { totalAmount: 10000, currency: 'USD', fxUsdCdf: null }),
      quote('Mbuyi', { totalAmount: 100, currency: 'CDF', fxUsdCdf: null }),
    ]);
    expect(text).not.toContain('Moins cher');
    expect(text).toContain('—');
  });

  it('détaille chaque poste, signale les estimations et les postes absents', () => {
    const text = render([
      quote('Kaseba', {
        totalAmount: 13000,
        productsAmount: 10000,
        lines: [
          line('product', 10000),
          line('international_shipping', 2500),
          line('customs_estimate', 1000, true),
          line('discount', -500),
        ],
      }),
      quote('Mbuyi', {
        totalAmount: 12000,
        productsAmount: 10000,
        lines: [line('product', 10000), line('international_shipping', 2000)],
      }),
    ]);
    expect(text).toMatch(/Transport jusqu’en RDC 25,00 USD 20,00 USD/);
    expect(text).toMatch(/Douane 10,00 USD estimation Non indiqué/);
    expect(text).toMatch(/Réduction − 5,00 USD Non indiqué/);
  });
});
