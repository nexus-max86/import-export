import type { OrderDetail } from '@konzia/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CustomerHandoverCode } from './handover';

/** Seuls le statut et la remise comptent pour ce composant. */
function order(status: OrderDetail['status'], handover: OrderDetail['handover']): OrderDetail {
  return { id: 'o1', status, handover } as OrderDetail;
}
const html = (o: OrderDetail, onChange?: (o: OrderDetail) => void) =>
  renderToStaticMarkup(<CustomerHandoverCode order={o} onChange={onChange} />);

describe('CustomerHandoverCode (D-2)', () => {
  it('montre le code au client, lisible chiffre par chiffre par un lecteur d’écran', () => {
    const out = html(order('purchased', { code: '4821', verifiedAt: null, confirmedBy: null }));
    expect(out).toContain('>4821<');
    expect(out).toContain('aria-label="Code de remise : 4 8 2 1"');
    expect(out).toContain('Vous le donnerez au moment de recevoir vos articles, pas avant.');
  });

  it('demande de donner le code quand la remise approche', () => {
    const out = html(
      order('ready_for_handover', { code: '4821', verifiedAt: null, confirmedBy: null }),
    );
    expect(out).toContain('Donnez ce code au commissionnaire ou au livreur');
  });

  it('remplace le code par la confirmation une fois la remise vérifiée', () => {
    const out = html(
      order('completed', { code: null, verifiedAt: '2026-12-20T10:00:00Z', confirmedBy: 'code' }),
    );
    expect(out).not.toContain('Code de remise');
    expect(out).toContain('Remise confirmée par votre code le 20 déc. 2026, 12:00.');
  });

  it('n’affiche rien pour une commande annulée ou un client géré', () => {
    expect(html(order('cancelled', { code: '4821', verifiedAt: null, confirmedBy: null }))).toBe(
      '',
    );
    expect(html(order('purchased', null))).toBe('');
  });

  it('propose au client de confirmer lui-même la réception, une fois ses articles arrivés', () => {
    const noop = () => undefined;
    const early = html(
      order('in_transit', { code: '4821', verifiedAt: null, confirmedBy: null }),
      noop,
    );
    expect(early).not.toContain('J’ai reçu mes articles');
    const arrived = html(
      order('ready_for_handover', { code: '4821', verifiedAt: null, confirmedBy: null }),
      noop,
    );
    expect(arrived).toContain('J’ai reçu mes articles');
    // Sans gestionnaire (aperçu), pas de bouton.
    expect(
      html(order('ready_for_handover', { code: '4821', verifiedAt: null, confirmedBy: null })),
    ).not.toContain('J’ai reçu mes articles');
  });

  it('dit qui a confirmé : le client lui-même ou son code', () => {
    const out = html(
      order('ready_for_handover', {
        code: null,
        verifiedAt: '2026-12-20T10:00:00Z',
        confirmedBy: 'customer',
      }),
    );
    expect(out).toContain(
      'Vous avez confirmé la réception de vos articles le 20 déc. 2026, 12:00.',
    );
  });
});
