import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@konzia/db';
import {
  STOCK_TABS,
  type ItemCondition,
  type ItemControlInput,
  type ReceiptPage,
  type ReceiptPageQuery,
  type StockPage,
  type StockPageQuery,
  type StockTab,
  type UpdateWarehouseInput,
  type WarehouseInfo,
  type WarehouseInput,
} from '@konzia/shared';
import { AuditService } from '../audit/audit.service';
import type { OrgContext } from '../tenancy/org-context';
import { TenantDb, type TenantTx } from '../tenancy/tenant-db.service';

/** Condition SQL de chaque onglet du stock, sur les colonnes calculées de `stock`. */
const TAB_SQL: Record<StockTab, string> = {
  to_control: 'controlled < received',
  available: 'received - packed > 0',
  damaged: 'damaged > 0',
  packed: 'packed > 0 AND received - packed = 0',
  all: 'true',
};

/**
 * Articles reçus (commandes non annulées) avec leurs quantités contrôlées, endommagées et en colis,
 * et le dernier contrôle (entrepôt, emplacement). Lu avec le rôle applicatif : RLS appliquée.
 */
const STOCK_CTE = `
  WITH stock AS (
    SELECT oi.id, oi.order_id, o.number AS order_number, c.full_name AS customer_name,
           oi.description, oi.qty_received AS received,
           coalesce(r.controlled, 0)::int AS controlled,
           coalesce(r.damaged, 0)::int AS damaged,
           coalesce(p.packed, 0)::int AS packed,
           last.warehouse_id, w.name AS warehouse_name, last.location, last.recorded_at AS last_control_at,
           greatest(oi.updated_at, coalesce(last.recorded_at, oi.updated_at)) AS activity_at
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      JOIN org_customers c ON c.id = o.org_customer_id
      LEFT JOIN LATERAL (
        SELECT sum(quantity) AS controlled,
               sum(quantity) FILTER (WHERE condition <> 'ok') AS damaged
          FROM item_receipts WHERE order_item_id = oi.id) r ON true
      LEFT JOIN LATERAL (
        SELECT sum(quantity) AS packed FROM parcel_items
         WHERE order_item_id = oi.id AND removed_at IS NULL) p ON true
      LEFT JOIN LATERAL (
        SELECT warehouse_id, location, recorded_at FROM item_receipts
         WHERE order_item_id = oi.id ORDER BY recorded_at DESC LIMIT 1) last ON true
      LEFT JOIN warehouses w ON w.id = last.warehouse_id
     WHERE oi.organization_id = $1::uuid AND oi.qty_received > 0 AND o.status <> 'cancelled'
  )`;

type StockSqlRow = {
  id: string;
  order_id: string;
  order_number: string;
  customer_name: string;
  description: string;
  received: number;
  controlled: number;
  damaged: number;
  packed: number;
  warehouse_id: string | null;
  warehouse_name: string | null;
  location: string | null;
  last_control_at: Date | null;
};

const WAREHOUSE_SELECT = {
  id: true,
  name: true,
  city: true,
  address: true,
  isActive: true,
  createdAt: true,
} as const;

/** Entrepôts, contrôle des articles reçus et état du stock (R-3). */
@Injectable()
export class WarehouseService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
  ) {}

  list(userId: string, org: OrgContext): Promise<WarehouseInfo[]> {
    return this.db.run(userId, (tx) => this.listIn(tx, org));
  }

  private async listIn(tx: TenantTx, org: OrgContext): Promise<WarehouseInfo[]> {
    {
      const rows = await tx.warehouse.findMany({
        where: { organizationId: org.organizationId },
        select: WAREHOUSE_SELECT,
        orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      });
      // Unités présentes : dernier contrôle dans cet entrepôt, encore reçues et pas en colis.
      const here = await tx.$queryRawUnsafe<{ warehouse_id: string; n: bigint }[]>(
        `${STOCK_CTE}
         SELECT warehouse_id, sum(least(controlled, received - packed)) AS n FROM stock
          WHERE warehouse_id IS NOT NULL AND received - packed > 0 GROUP BY warehouse_id`,
        org.organizationId,
      );
      const units = new Map(here.map((h) => [h.warehouse_id, Number(h.n)]));
      return rows.map((w) => ({
        ...w,
        unitsHere: Math.max(0, units.get(w.id) ?? 0),
        createdAt: w.createdAt.toISOString(),
      }));
    }
  }

  create(userId: string, org: OrgContext, input: WarehouseInput): Promise<WarehouseInfo> {
    return this.db.run(userId, async (tx) => {
      let w;
      try {
        w = await tx.warehouse.create({
          data: {
            organizationId: org.organizationId,
            name: input.name,
            city: input.city ?? null,
            address: input.address ?? null,
            createdBy: userId,
          },
          select: WAREHOUSE_SELECT,
        });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
          throw new ConflictException('Un entrepôt porte déjà ce nom.');
        throw err;
      }
      await this.audit.record(tx, {
        actorUserId: userId,
        actorRole: org.role,
        organizationId: org.organizationId,
        action: 'warehouse.created',
        entityType: 'warehouse',
        entityId: w.id,
        after: { name: w.name, city: w.city },
      });
      return { ...w, unitsHere: 0, createdAt: w.createdAt.toISOString() };
    });
  }

  update(
    userId: string,
    org: OrgContext,
    id: string,
    input: UpdateWarehouseInput,
  ): Promise<WarehouseInfo> {
    return this.db.run(userId, async (tx) => {
      const before = await tx.warehouse.findFirst({
        where: { id, organizationId: org.organizationId },
        select: WAREHOUSE_SELECT,
      });
      if (!before) throw new NotFoundException('Entrepôt introuvable.');
      try {
        await tx.warehouse.update({
          where: { id },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.city !== undefined ? { city: input.city } : {}),
            ...(input.address !== undefined ? { address: input.address } : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          },
          select: { id: true },
        });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
          throw new ConflictException('Un entrepôt porte déjà ce nom.');
        throw err;
      }
      await this.audit.record(tx, {
        actorUserId: userId,
        actorRole: org.role,
        organizationId: org.organizationId,
        action: 'warehouse.updated',
        entityType: 'warehouse',
        entityId: id,
        before: { name: before.name, city: before.city, isActive: before.isActive },
        after: input,
      });
      return (await this.listIn(tx, org)).find((w) => w.id === id)!;
    });
  }

  /** Contrôle d'articles déjà reçus : une ligne par article, jamais plus que la quantité reçue. */
  control(userId: string, org: OrgContext, input: ItemControlInput): Promise<{ count: number }> {
    return this.db.run(userId, async (tx) => {
      await this.recordControls(tx, userId, org, input.warehouseId, null, input.items);
      return { count: input.items.length };
    });
  }

  /**
   * Écrit des contrôles (aussi appelé par la réception d'un achat). Vérifie avant d'écrire pour
   * donner un message clair ; la base garde le dernier mot (verrou et contrôle de quantité).
   */
  async recordControls(
    tx: TenantTx,
    userId: string,
    org: OrgContext,
    warehouseId: string,
    supplierOrderId: string | null,
    lines: {
      orderItemId: string;
      quantity: number;
      condition: ItemCondition;
      location?: string | null;
      note?: string | null;
    }[],
  ): Promise<void> {
    const warehouse = await tx.warehouse.findFirst({
      where: { id: warehouseId, organizationId: org.organizationId },
      select: { id: true, isActive: true, name: true },
    });
    if (!warehouse) throw new NotFoundException('Entrepôt introuvable.');
    if (!warehouse.isActive) throw new BadRequestException('Cet entrepôt est désactivé.');
    const ids = [...new Set(lines.map((l) => l.orderItemId))];
    const items = await tx.orderItem.findMany({
      where: { id: { in: ids }, organizationId: org.organizationId },
      select: { id: true, description: true, qtyReceived: true },
    });
    if (items.length !== ids.length) throw new BadRequestException('Article inconnu.');
    const done = await tx.itemReceipt.groupBy({
      by: ['orderItemId'],
      where: { orderItemId: { in: ids } },
      _sum: { quantity: true },
    });
    const controlled = new Map(done.map((d) => [d.orderItemId, d._sum.quantity ?? 0]));
    for (const l of lines) {
      const item = items.find((i) => i.id === l.orderItemId)!;
      const left = item.qtyReceived - (controlled.get(l.orderItemId) ?? 0);
      if (l.quantity > left)
        throw new BadRequestException(
          left <= 0
            ? `« ${item.description} » est déjà entièrement contrôlé.`
            : `« ${item.description} » : ${left} unité(s) reçue(s) restent à contrôler.`,
        );
      controlled.set(l.orderItemId, (controlled.get(l.orderItemId) ?? 0) + l.quantity);
    }
    try {
      await tx.itemReceipt.createMany({
        data: lines.map((l) => ({
          organizationId: org.organizationId,
          warehouseId,
          orderItemId: l.orderItemId,
          supplierOrderId,
          quantity: l.quantity,
          condition: l.condition,
          location: l.location || null,
          note: l.note || null,
          recordedBy: userId,
        })),
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError ||
        err instanceof Prisma.PrismaClientUnknownRequestError
      )
        throw new ConflictException('Quantités modifiées entre-temps : rechargez la page.');
      throw err;
    }
    await this.audit.record(tx, {
      actorUserId: userId,
      actorRole: org.role,
      organizationId: org.organizationId,
      action: 'stock.controlled',
      entityType: 'warehouse',
      entityId: warehouseId,
      after: {
        supplierOrderId,
        lines: lines.map((l) => ({
          orderItemId: l.orderItemId,
          quantity: l.quantity,
          condition: l.condition,
        })),
      },
    });
  }

  stock(userId: string, org: OrgContext, q: StockPageQuery): Promise<StockPage> {
    return this.db.run(userId, async (tx) => {
      const params: unknown[] = [org.organizationId];
      const where: string[] = [];
      if (q.warehouseId) {
        params.push(q.warehouseId);
        where.push(`warehouse_id = $${params.length}::uuid`);
      }
      if (q.q) {
        params.push(`%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
        const p = `$${params.length}`;
        where.push(
          `(description ILIKE ${p} OR order_number ILIKE ${p} OR customer_name ILIKE ${p})`,
        );
      }
      const base = where.length ? where.join(' AND ') : 'true';
      const [c] = await tx.$queryRawUnsafe<Record<StockTab, bigint>[]>(
        `${STOCK_CTE} SELECT ${STOCK_TABS.map((t) => `count(*) FILTER (WHERE ${TAB_SQL[t]}) AS ${t}`).join(', ')}
           FROM stock WHERE ${base}`,
        ...params,
      );
      const counts = Object.fromEntries(STOCK_TABS.map((t) => [t, Number(c?.[t] ?? 0)])) as Record<
        StockTab,
        number
      >;
      params.push(q.pageSize, (q.page - 1) * q.pageSize);
      const rows = await tx.$queryRawUnsafe<StockSqlRow[]>(
        `${STOCK_CTE} SELECT * FROM stock WHERE ${base} AND ${TAB_SQL[q.tab]}
          ORDER BY activity_at DESC, id
          LIMIT $${params.length - 1} OFFSET $${params.length}`,
        ...params,
      );
      return {
        items: rows.map((r) => ({
          id: r.id,
          orderId: r.order_id,
          orderNumber: r.order_number,
          customerName: r.customer_name,
          description: r.description,
          received: r.received,
          controlled: r.controlled,
          damaged: r.damaged,
          packed: r.packed,
          available: Math.max(0, r.received - r.packed),
          warehouseId: r.warehouse_id,
          warehouseName: r.warehouse_name,
          location: r.location,
          lastControlAt: r.last_control_at?.toISOString() ?? null,
        })),
        total: counts[q.tab],
        page: q.page,
        pageSize: q.pageSize,
        counts,
      };
    });
  }

  receipts(userId: string, org: OrgContext, q: ReceiptPageQuery): Promise<ReceiptPage> {
    return this.db.run(userId, async (tx) => {
      const where: Prisma.ItemReceiptWhereInput = {
        organizationId: org.organizationId,
        ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}),
      };
      const [total, rows] = await Promise.all([
        tx.itemReceipt.count({ where }),
        tx.itemReceipt.findMany({
          where,
          orderBy: { recordedAt: 'desc' },
          skip: (q.page - 1) * q.pageSize,
          take: q.pageSize,
          select: {
            id: true,
            recordedAt: true,
            quantity: true,
            condition: true,
            location: true,
            note: true,
            warehouse: { select: { name: true } },
            orderItem: {
              select: {
                orderId: true,
                description: true,
                order: { select: { number: true } },
              },
            },
          },
        }),
      ]);
      return {
        items: rows.map((r) => ({
          id: r.id,
          recordedAt: r.recordedAt.toISOString(),
          warehouseName: r.warehouse.name,
          orderId: r.orderItem.orderId,
          orderNumber: r.orderItem.order.number,
          description: r.orderItem.description,
          quantity: r.quantity,
          condition: r.condition as ItemCondition,
          location: r.location,
          note: r.note,
        })),
        total,
        page: q.page,
        pageSize: q.pageSize,
      };
    });
  }
}
