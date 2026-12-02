import { Injectable } from '@nestjs/common';
import {
  can,
  type MoneyByCurrency,
  type OrgOverview,
  type OrgReport,
  type OverviewAlert,
} from '@konzia/shared';
import type { OrgContext } from '../tenancy/org-context';
import { TenantDb } from '../tenancy/tenant-db.service';

const ACTIVE = `status NOT IN ('completed', 'cancelled')`;
/** Seuils des alertes à règles (jours). */
const IDLE_PARCEL_DAYS = 3;
const PURCHASE_NOT_RECEIVED_DAYS = 10;

const money = (rows: { currency: string; amount: bigint | null }[]): MoneyByCurrency[] =>
  rows
    .filter((r) => r.amount && r.amount > 0n)
    .map((r) => ({ currency: r.currency, amount: Number(r.amount) }));

/**
 * Vue générale Business : lectures seules, avec le rôle applicatif (RLS) ; tout chiffre vient
 * d'une table de l'organisation. Les montants ne sont renvoyés qu'aux rôles qui voient les paiements.
 */
@Injectable()
export class OverviewService {
  constructor(private readonly db: TenantDb) {}

  get(userId: string, org: OrgContext): Promise<OrgOverview> {
    const orgId = org.organizationId;
    return this.db.run(userId, async (tx) => {
      const n = async (sql: string): Promise<number> => {
        const [r] = await tx.$queryRawUnsafe<{ n: bigint | null }[]>(sql, orgId);
        return Number(r?.n ?? 0);
      };
      const requestsToHandle = await n(
        `SELECT count(*) AS n FROM quote_request_recipients WHERE organization_id = $1::uuid AND status IN ('sent', 'viewed', 'evaluating')`,
      );
      const [oldest] = await tx.$queryRawUnsafe<{ h: number | null }[]>(
        `SELECT EXTRACT(EPOCH FROM now() - min(created_at)) / 3600 AS h FROM quote_request_recipients WHERE organization_id = $1::uuid AND status IN ('sent', 'viewed', 'evaluating')`,
        orgId,
      );
      const quotesAwaitingCustomer = await n(
        `SELECT count(*) AS n FROM quotes WHERE organization_id = $1::uuid AND status = 'sent'`,
      );
      const activeOrders = await n(
        `SELECT count(*) AS n FROM orders WHERE organization_id = $1::uuid AND ${ACTIVE}`,
      );
      const inTransitOrders = await n(
        `SELECT count(*) AS n FROM orders WHERE organization_id = $1::uuid AND status = 'in_transit'`,
      );
      // Retard : date d'acceptation + délai maximal annoncé dans la version de devis, dépassée.
      const late = await tx.$queryRawUnsafe<{ id: string; number: string; days: number }[]>(
        `SELECT o.id, o.number,
                EXTRACT(DAY FROM now() - (o.created_at + make_interval(days => qv.lead_time_max_days)))::int AS days
           FROM orders o JOIN quote_versions qv ON qv.id = o.quote_version_id
          WHERE o.organization_id = $1::uuid AND o.status NOT IN ('completed', 'cancelled')
            AND o.status NOT IN ('ready_for_handover')
            AND o.created_at + make_interval(days => qv.lead_time_max_days) < now()
          ORDER BY days DESC`,
        orgId,
      );
      const itemsToReceive = await n(
        `SELECT sum(i.qty_purchased - i.qty_received) AS n FROM order_items i JOIN orders o ON o.id = i.order_id
          WHERE o.organization_id = $1::uuid AND o.status NOT IN ('completed', 'cancelled') AND i.qty_purchased > i.qty_received`,
      );
      const idleParcels = await tx.$queryRawUnsafe<{ id: string; code: string; days: number }[]>(
        `SELECT p.id, p.code, EXTRACT(DAY FROM now() - p.updated_at)::int AS days FROM parcels p
          WHERE p.organization_id = $1::uuid AND p.status = 'closed'
            AND NOT EXISTS (SELECT 1 FROM shipment_parcels sp WHERE sp.parcel_id = p.id AND sp.removed_at IS NULL)
          ORDER BY p.updated_at`,
        orgId,
      );
      const shipmentsInProgress = await n(
        `SELECT count(*) AS n FROM shipments WHERE organization_id = $1::uuid AND status = 'in_transit'`,
      );
      const unreceived = await tx.$queryRawUnsafe<{ id: string; store: string; days: number }[]>(
        `SELECT id, store_name AS store, EXTRACT(DAY FROM now() - purchased_at)::int AS days FROM supplier_orders
          WHERE organization_id = $1::uuid AND status IN ('placed', 'shipped_by_seller')
            AND purchased_at < now() - make_interval(days => ${PURCHASE_NOT_RECEIVED_DAYS})
          ORDER BY purchased_at`,
        orgId,
      );
      const weeks = await tx.$queryRawUnsafe<{ week: Date; n: bigint }[]>(
        `SELECT w.week, count(o.id) AS n
           FROM generate_series(date_trunc('week', now()) - interval '7 weeks', date_trunc('week', now()), interval '1 week') AS w(week)
           LEFT JOIN orders o ON o.organization_id = $1::uuid AND date_trunc('week', o.created_at) = w.week
          GROUP BY w.week ORDER BY w.week`,
        orgId,
      );

      let finance: OrgOverview['finance'] = null;
      if (can(org.role, 'payment.view')) {
        finance = {
          paymentsToVerify: await n(
            `SELECT count(*) AS n FROM payments WHERE organization_id = $1::uuid AND status = 'pending_verification'`,
          ),
          owed: money(
            await tx.$queryRawUnsafe<{ currency: string; amount: bigint | null }[]>(
              `SELECT currency, sum(final_amount - order_net_paid(id))::bigint AS amount FROM orders
                WHERE organization_id = $1::uuid AND status <> 'cancelled' AND payment_status IN ('unpaid', 'partially_paid')
                GROUP BY currency`,
              orgId,
            ),
          ),
          confirmedLast7Days: money(
            await tx.$queryRawUnsafe<{ currency: string; amount: bigint | null }[]>(
              `SELECT o.currency, sum(CASE WHEN p.kind = 'refund' THEN -p.order_amount ELSE p.order_amount END)::bigint AS amount
                 FROM payments p JOIN orders o ON o.id = p.order_id
                WHERE p.organization_id = $1::uuid AND p.status = 'confirmed' AND p.confirmed_at > now() - interval '7 days'
                GROUP BY o.currency`,
              orgId,
            ),
          ),
        };
      }

      const alerts: OverviewAlert[] = [
        ...late.slice(0, 5).map((o) => ({
          kind: 'late_order' as const,
          title: `${o.number} : délai annoncé dépassé`,
          detail: `Dépassé de ${o.days} jour(s) par rapport au délai maximal du devis accepté.`,
          href: `/pro/commandes/${o.id}`,
        })),
        ...idleParcels
          .filter((p) => p.days >= IDLE_PARCEL_DAYS)
          .slice(0, 5)
          .map((p) => ({
            kind: 'idle_parcel' as const,
            title: `Colis ${p.code} fermé, pas expédié`,
            detail: `Fermé depuis ${p.days} jour(s), rattaché à aucune expédition.`,
            href: `/pro/colis/${p.id}`,
          })),
        ...unreceived.slice(0, 5).map((s) => ({
          kind: 'purchase_not_received' as const,
          title: `Achat ${s.store} non reçu`,
          detail: `Acheté il y a ${s.days} jours, aucune réception enregistrée.`,
          href: `/pro/achats`,
        })),
      ];

      return {
        requestsToHandle,
        oldestRequestHours: oldest?.h == null ? null : Math.floor(Number(oldest.h)),
        quotesAwaitingCustomer,
        activeOrders,
        inTransitOrders,
        lateOrders: late.length,
        itemsToReceive,
        parcelsToShip: idleParcels.length,
        shipmentsInProgress,
        finance,
        ordersPerWeek: weeks.map((w) => ({ weekStart: w.week.toISOString(), count: Number(w.n) })),
        alerts,
      };
    });
  }

  /** Rapports sur une période : volumes, délais tenus, devis, montants. Lectures seules sous RLS. */
  report(userId: string, org: OrgContext, days: number): Promise<OrgReport> {
    const orgId = org.organizationId;
    const from = new Date(Date.now() - days * 86_400_000);
    return this.db.run(userId, async (tx) => {
      const one = async <T>(sql: string): Promise<T> =>
        (await tx.$queryRawUnsafe<T[]>(sql, orgId, from))[0]!;
      const orders = await one<{ created: bigint; active: bigint }>(
        `SELECT count(*) FILTER (WHERE created_at >= $2) AS created,
                count(*) FILTER (WHERE ${ACTIVE}) AS active
           FROM orders WHERE organization_id = $1::uuid`,
      );
      const ends = await one<{ completed: bigint; cancelled: bigint }>(
        `SELECT count(DISTINCT order_id) FILTER (WHERE to_status = 'completed') AS completed,
                count(DISTINCT order_id) FILTER (WHERE to_status = 'cancelled') AS cancelled
           FROM order_events WHERE organization_id = $1::uuid AND at >= $2`,
      );
      const delivery = await one<{ n: bigint; avg_days: number | null; on_time: bigint }>(
        `SELECT count(*) AS n,
                avg(EXTRACT(EPOCH FROM d.done_at - o.created_at) / 86400)::float AS avg_days,
                count(*) FILTER (WHERE d.done_at <= o.created_at + make_interval(days => qv.lead_time_max_days)) AS on_time
           FROM (SELECT order_id, min(at) AS done_at FROM order_events
                  WHERE organization_id = $1::uuid AND to_status = 'completed' GROUP BY order_id) d
           JOIN orders o ON o.id = d.order_id
           JOIN quote_versions qv ON qv.id = o.quote_version_id
          WHERE d.done_at >= $2`,
      );
      const quotes = await one<{ sent: bigint; accepted: bigint }>(
        `SELECT count(*) AS sent, count(*) FILTER (WHERE q.status = 'accepted') AS accepted
           FROM quotes q
          WHERE q.organization_id = $1::uuid
            AND (SELECT min(v.sent_at) FROM quote_versions v WHERE v.quote_id = q.id) >= $2`,
      );
      const finance = can(org.role, 'payment.view');
      const ordered = await tx.$queryRawUnsafe<{ currency: string; amount: bigint | null }[]>(
        `SELECT currency, sum(final_amount)::bigint AS amount FROM orders
          WHERE organization_id = $1::uuid AND created_at >= $2 AND status <> 'cancelled'
          GROUP BY currency`,
        orgId,
        from,
      );
      const collected = finance
        ? await tx.$queryRawUnsafe<{ currency: string; amount: bigint | null }[]>(
            `SELECT o.currency,
                    sum(CASE WHEN p.kind = 'refund' THEN -p.order_amount ELSE p.order_amount END)::bigint AS amount
               FROM payments p JOIN orders o ON o.id = p.order_id
              WHERE p.organization_id = $1::uuid AND p.status = 'confirmed' AND p.confirmed_at >= $2
              GROUP BY o.currency`,
            orgId,
            from,
          )
        : [];
      const owed = finance
        ? await tx.$queryRawUnsafe<{ currency: string; amount: bigint | null }[]>(
            `SELECT currency, sum(final_amount - order_net_paid(id))::bigint AS amount FROM orders
              WHERE organization_id = $1::uuid AND status <> 'cancelled'
              GROUP BY currency`,
            orgId,
          )
        : [];
      const top = await tx.$queryRawUnsafe<{ name: string; n: bigint }[]>(
        `SELECT c.full_name AS name, count(*) AS n FROM orders o
           JOIN org_customers c ON c.id = o.org_customer_id
          WHERE o.organization_id = $1::uuid AND o.created_at >= $2 AND o.status <> 'cancelled'
          GROUP BY c.id, c.full_name ORDER BY n DESC, c.full_name LIMIT 5`,
        orgId,
        from,
      );
      const pct = (a: bigint, b: bigint) =>
        b > 0n ? Math.round((Number(a) / Number(b)) * 100) : null;
      return {
        days,
        from: from.toISOString(),
        orders: {
          created: Number(orders.created),
          completed: Number(ends.completed),
          cancelled: Number(ends.cancelled),
          active: Number(orders.active),
        },
        delivery: {
          completed: Number(delivery.n),
          averageDays:
            delivery.avg_days === null ? null : Math.round(Number(delivery.avg_days) * 10) / 10,
          onTimePercent: pct(delivery.on_time, delivery.n),
        },
        quotes: {
          sent: Number(quotes.sent),
          accepted: Number(quotes.accepted),
          acceptancePercent: pct(quotes.accepted, quotes.sent),
        },
        money: { ordered: money(ordered), collected: money(collected), owed: money(owed) },
        topCustomers: top.map((t) => ({ name: t.name, orders: Number(t.n) })),
      };
    });
  }
}
