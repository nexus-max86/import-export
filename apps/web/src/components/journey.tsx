import type { OrderStatus } from '@konzia/shared';
import { Check } from 'lucide-react';

/** La barre de trajet (DESIGN_SYSTEM.md § 1) : Achat → Entrepôt → Transport → Lubumbashi → Remise. */
export const JOURNEY = ['Achat', 'Entrepôt', 'Transport', 'Lubumbashi', 'Remise'] as const;

/**
 * Étape en cours (0 à 4) ; JOURNEY.length quand tout est fait ; -1 avant le paiement, ou pour
 * une commande annulée ou en litige (l'étape est alors donnée par le statut).
 */
export function journeyStage(status: OrderStatus): number {
  switch (status) {
    case 'paid':
    case 'purchasing':
    case 'partially_purchased':
      return 0;
    case 'purchased':
    case 'in_logistics':
      return 1;
    case 'in_transit':
      return 2;
    case 'at_distribution_point':
      return 3;
    case 'ready_for_handover':
      return 4;
    case 'completed':
      return JOURNEY.length;
    default:
      return -1;
  }
}

export function JourneyBar({ status }: { status: OrderStatus }) {
  const current = journeyStage(status);
  if (current < 0) return null;
  return (
    <ol className="grid grid-cols-5 gap-1" aria-label="Trajet de la commande">
      {JOURNEY.map((label, i) => {
        const state = i < current ? 'done' : i === current ? 'current' : 'todo';
        return (
          <li key={label} className="flex min-w-0 flex-col gap-1.5">
            <span
              className={`flex h-1.5 rounded-full ${state === 'todo' ? 'bg-line-strong' : 'bg-primary'}`}
            />
            <span
              className={`flex items-center gap-1 text-[11px] leading-tight sm:text-xs ${
                state === 'current' ? 'font-bold text-ink' : 'text-ink-2'
              }`}
            >
              {state === 'done' && (
                <Check aria-hidden size={12} className="shrink-0 text-primary" />
              )}
              <span className="[overflow-wrap:anywhere]">{label}</span>
              <span className="sr-only">
                {state === 'done'
                  ? ' : terminé'
                  : state === 'current'
                    ? ' : en cours'
                    : ' : à venir'}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
