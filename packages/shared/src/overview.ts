import { z } from 'zod';
/**
 * Vue générale de l'espace Business (maquette 4). Chaque chiffre est calculé côté serveur à partir
 * des données de l'organisation ; aucune estimation ni prévision.
 */
export interface MoneyByCurrency {
  currency: string;
  amount: number;
}

/** Alerte à règle (D10) : constat, données qui la justifient, lien pour vérifier. Jamais de l'« IA ». */
export interface OverviewAlert {
  kind: 'late_order' | 'idle_parcel' | 'purchase_not_received';
  title: string;
  detail: string;
  href: string;
}

export interface OrgOverview {
  requestsToHandle: number;
  oldestRequestHours: number | null;
  quotesAwaitingCustomer: number;
  activeOrders: number;
  inTransitOrders: number;
  lateOrders: number;
  itemsToReceive: number;
  parcelsToShip: number;
  shipmentsInProgress: number;
  /** Présents seulement si le rôle peut voir les paiements (`payment.view`). */
  finance: {
    paymentsToVerify: number;
    owed: MoneyByCurrency[];
    confirmedLast7Days: MoneyByCurrency[];
  } | null;
  /** Commandes créées par semaine (8 semaines, la plus ancienne d'abord). */
  ordersPerWeek: { weekStart: string; count: number }[];
  alerts: OverviewAlert[];
}

/** Rapports Business (période de 30, 90 ou 365 jours). */
export const OrgReportQuerySchema = z.object({
  days: z.coerce
    .number()
    .int()
    .refine((n) => [30, 90, 365].includes(n), 'Période : 30, 90 ou 365 jours.')
    .default(30),
});
export type OrgReportQuery = z.infer<typeof OrgReportQuerySchema>;

export interface OrgReport {
  days: number;
  from: string;
  orders: { created: number; completed: number; cancelled: number; active: number };
  /** Commandes terminées sur la période : durée moyenne et part livrée dans le délai annoncé. */
  delivery: { completed: number; averageDays: number | null; onTimePercent: number | null };
  /** Devis envoyés pour la première fois sur la période, et combien ont été acceptés. */
  quotes: { sent: number; accepted: number; acceptancePercent: number | null };
  money: {
    /** Montant des commandes créées sur la période (hors annulées). */
    ordered: MoneyByCurrency[];
    /** Paiements confirmés sur la période, remboursements déduits (devise de la commande). */
    collected: MoneyByCurrency[];
    /** Reste dû aujourd'hui sur les commandes en cours ou terminées. */
    owed: MoneyByCurrency[];
  };
  topCustomers: { name: string; orders: number }[];
}
