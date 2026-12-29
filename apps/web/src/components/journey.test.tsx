import type { OrderStatus } from '@konzia/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { JOURNEY, JourneyBar, journeyStage } from './journey';

describe('Barre de trajet', () => {
  it.each<[OrderStatus, number]>([
    ['awaiting_payment', -1],
    ['payment_to_verify', -1],
    ['paid', 0],
    ['purchasing', 0],
    ['purchased', 1],
    ['in_logistics', 1],
    ['in_transit', 2],
    ['at_distribution_point', 3],
    ['ready_for_handover', 4],
    ['completed', JOURNEY.length],
    ['cancelled', -1],
    ['in_dispute', -1],
  ])('%s → étape %i', (status, stage) => {
    expect(journeyStage(status)).toBe(stage);
  });

  it('annonce à un lecteur d’écran ce qui est fait, en cours et à venir', () => {
    const text = renderToStaticMarkup(<JourneyBar status="in_transit" />).replace(/<[^>]+>/g, '');
    expect(text).toBe(
      'Achat : terminéEntrepôt : terminéTransport : en coursLubumbashi : à venirRemise : à venir',
    );
  });

  it('ne s’affiche pas avant le paiement', () => {
    expect(renderToStaticMarkup(<JourneyBar status="awaiting_payment" />)).toBe('');
  });
});
