import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@konzia/db';
import type Redis from 'ioredis';
import type {
  AdminAuditRow,
  AdminHealth,
  AdminListQuery,
  AdminOrderRow,
  AdminOrganizationDetail,
  AdminOrganizationRow,
  AdminOverview,
  AdminPage,
  AdminParcelRow,
  AdminPaymentRow,
  AdminReportRow,
  AdminUserRow,
} from '@konzia/shared';
import { AuditService } from '../audit/audit.service';
import { FilesService } from '../files/files.service';
import { ENV } from '../config/config.module';
import type { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';

const ORG_STATUSES = ['pending', 'approved', 'rejected', 'suspended'] as const;

/**
 * Console d'administration (ticket #26, EF-103), en lecture. Chemin système (lecture de toutes
 * les organisations) : CHAQUE lecture d'une donnée de commissionnaire ou de client est
 * journalisée (« admin.read ») avec ses filtres, pour qu'aucun accès ne passe inaperçu.
 */
@Injectable()
export class AdminService {
  constructor(
    private readonly system: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    @Inject(ENV) private readonly env: Env,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  private trace(
    adminId: string,
    entityType: string,
    details: { entityId?: string; organizationId?: string | null; filters?: object },
  ) {
    return this.audit.recordSystem({
      actorUserId: adminId,
      actorRole: 'platform_admin',
      organizationId: details.organizationId ?? null,
      action: 'admin.read',
      entityType,
      entityId: details.entityId ?? null,
      after: (details.filters ?? {}) as Prisma.InputJsonValue,
    });
  }

  private page<T>(q: AdminListQuery, total: number, items: T[]): AdminPage<T> {
    return { items, total, page: q.page, pageSize: q.pageSize };
  }

  private skip(q: AdminListQuery) {
    return { skip: (q.page - 1) * q.pageSize, take: q.pageSize };
  }

  async overview(adminId: string): Promise<AdminOverview> {
    const db = this.system;
    const [users, orgs, toReview, active, completed, toVerify, parcels, disputes] =
      await Promise.all([
        db.user.count(),
        db.organization.groupBy({ by: ['status'], _count: { _all: true } }),
        db.organizationVerification.count({ where: { status: 'submitted' } }),
        db.order.count({ where: { status: { notIn: ['completed', 'cancelled'] } } }),
        db.order.count({ where: { status: 'completed' } }),
        db.payment.count({ where: { status: 'pending_verification' } }),
        db.parcel.count({ where: { status: { in: ['open', 'closed'] } } }),
        this.openDisputes(),
      ]);
    const weekly = await db.$queryRaw<
      { week: Date; signups: bigint; requests: bigint; orders: bigint }[]
    >`
      WITH weeks AS (
        SELECT generate_series(date_trunc('week', now()) - interval '7 weeks',
                               date_trunc('week', now()), interval '1 week') AS week)
      SELECT w.week,
        (SELECT count(*) FROM users u WHERE u.created_at >= w.week AND u.created_at < w.week + interval '1 week') AS signups,
        (SELECT count(*) FROM quote_requests r WHERE r.sent_at >= w.week AND r.sent_at < w.week + interval '1 week') AS requests,
        (SELECT count(*) FROM orders o WHERE o.created_at >= w.week AND o.created_at < w.week + interval '1 week') AS orders
      FROM weeks w ORDER BY w.week`;
    const [openReports, nextReport] = await Promise.all([
      db.report.count({ where: { status: 'open' } }),
      db.report.findFirst({
        where: { status: 'open' },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      }),
    ]);
    const [nextVerification, nextDispute] = await Promise.all([
      db.organizationVerification.findFirst({
        where: { status: 'submitted' },
        orderBy: { updatedAt: 'asc' },
        select: { organizationId: true, updatedAt: true },
      }),
      db.dispute.findFirst({
        where: { status: { in: ['awaiting_commissioner', 'under_review'] } },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      }),
    ]);
    await this.trace(adminId, 'overview', {});
    const organizations = Object.fromEntries(
      ORG_STATUSES.map((s) => [s, 0]),
    ) as AdminOverview['organizations'];
    for (const g of orgs) organizations[g.status] = g._count._all;
    return {
      users,
      organizations,
      verificationsToReview: toReview,
      ordersActive: active,
      ordersCompleted: completed,
      paymentsToVerify: toVerify,
      parcelsInProgress: parcels,
      disputesOpen: disputes,
      weekly: weekly.map((w) => ({
        weekStart: w.week.toISOString(),
        signups: Number(w.signups),
        requests: Number(w.requests),
        orders: Number(w.orders),
      })),
      queue: {
        nextVerificationOrgId: nextVerification?.organizationId ?? null,
        oldestVerificationHours: nextVerification
          ? Math.floor((Date.now() - nextVerification.updatedAt.getTime()) / 3_600_000)
          : null,
        nextDisputeId: nextDispute?.id ?? null,
        openReports,
        nextReportId: nextReport?.id ?? null,
      },
    };
  }

  /** Santé de la plateforme : sondes et configuration en vigueur, sans aucun secret. */
  async health(adminId: string): Promise<AdminHealth> {
    const db = this.system;
    const probe = async (fn: () => Promise<unknown>): Promise<'ok' | 'down'> => {
      try {
        await fn();
        return 'ok';
      } catch {
        return 'down';
      }
    };
    const [database, redis] = await Promise.all([
      probe(() => db.$queryRaw`SELECT 1`),
      probe(async () => {
        if (this.redis.status === 'wait') await this.redis.connect();
        if ((await this.redis.ping()) !== 'PONG') throw new Error('redis');
      }),
    ]);
    const day = new Date(Date.now() - 86_400_000);
    const week = new Date(Date.now() - 7 * 86_400_000);
    const [queued, oldest, sent24h, failed24h, errors] = await Promise.all([
      db.outboundMessage.count({ where: { status: 'queued' } }),
      db.outboundMessage.findFirst({
        where: { status: 'queued' },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      }),
      db.outboundMessage.count({ where: { status: 'sent', sentAt: { gte: day } } }),
      db.outboundMessage.count({ where: { status: 'failed', updatedAt: { gte: day } } }),
      db.outboundMessage.groupBy({
        by: ['lastError'],
        where: { status: 'failed', updatedAt: { gte: week }, lastError: { not: null } },
        _count: { _all: true },
        orderBy: { _count: { lastError: 'desc' } },
        take: 5,
      }),
    ]);
    await this.trace(adminId, 'health', {});
    return {
      checkedAt: new Date().toISOString(),
      environment: this.env.NODE_ENV,
      database,
      redis,
      emails: {
        transport: this.env.EMAIL_TRANSPORT,
        queued,
        oldestQueuedMinutes: oldest
          ? Math.floor((Date.now() - oldest.createdAt.getTime()) / 60_000)
          : null,
        sent24h,
        failed24h,
        lastErrors: errors.map((e) => ({ code: e.lastError ?? '', count: e._count._all })),
      },
      whatsapp: this.env.WHATSAPP_TRANSPORT,
      fileStorage: this.env.FILE_STORAGE,
      errorReporting: Boolean(this.env.SENTRY_DSN),
      productFetcher: this.env.PRODUCT_FETCHER,
    };
  }

  private openDisputes(): Promise<number> {
    return this.system.dispute.count({
      where: { status: { in: ['awaiting_commissioner', 'under_review'] } },
    });
  }

  async users(adminId: string, q: AdminListQuery): Promise<AdminPage<AdminUserRow>> {
    const where: Prisma.UserWhereInput = {
      ...(q.q
        ? {
            OR: [
              { email: { contains: q.q.toLowerCase() } },
              { displayName: { contains: q.q, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(q.status === 'active' || q.status === 'suspended' ? { status: q.status } : {}),
    };
    const [total, rows] = await Promise.all([
      this.system.user.count({ where }),
      this.system.user.findMany({
        where,
        select: {
          id: true,
          email: true,
          displayName: true,
          platformRole: true,
          status: true,
          emailVerifiedAt: true,
          mfaEnabledAt: true,
          createdAt: true,
          _count: { select: { memberships: true } },
        },
        orderBy: { createdAt: 'desc' },
        ...this.skip(q),
      }),
    ]);
    await this.trace(adminId, 'users', { filters: q });
    return this.page(
      q,
      total,
      rows.map((u) => ({
        id: u.id,
        email: u.email,
        displayName: u.displayName,
        platformRole: u.platformRole,
        status: u.status,
        emailVerified: u.emailVerifiedAt !== null,
        mfaEnabled: u.mfaEnabledAt !== null,
        organizations: u._count.memberships,
        createdAt: u.createdAt.toISOString(),
      })),
    );
  }

  async organizations(
    adminId: string,
    q: AdminListQuery,
  ): Promise<AdminPage<AdminOrganizationRow>> {
    const where: Prisma.OrganizationWhereInput = {
      ...(q.q ? { name: { contains: q.q, mode: 'insensitive' } } : {}),
      ...(ORG_STATUSES.includes(q.status as (typeof ORG_STATUSES)[number])
        ? { status: q.status as (typeof ORG_STATUSES)[number] }
        : {}),
      ...(q.status === 'to_review' ? { verifications: { some: { status: 'submitted' } } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.system.organization.count({ where }),
      this.system.organization.findMany({
        where,
        select: ORG_ROW_SELECT,
        orderBy: { createdAt: 'desc' },
        ...this.skip(q),
      }),
    ]);
    await this.trace(adminId, 'organizations', { filters: q });
    const counts = await this.orderCounts(rows.map((r) => r.id));
    return this.page(
      q,
      total,
      rows.map((r) => toOrgRow(r, counts)),
    );
  }

  async organization(adminId: string, id: string): Promise<AdminOrganizationDetail> {
    const o = await this.system.organization.findUnique({
      where: { id },
      select: {
        ...ORG_ROW_SELECT,
        description: true,
        phoneWhatsapp: true,
        verifiedAt: true,
        members: {
          where: { role: 'owner', status: 'active' },
          select: { user: { select: { displayName: true, email: true } } },
        },
        verifications: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            id: true,
            status: true,
            submittedAt: true,
            decidedAt: true,
            reason: true,
            documents: {
              select: {
                id: true,
                kind: true,
                file: { select: { originalName: true, sizeBytes: true } },
              },
              orderBy: { kind: 'asc' },
            },
          },
        },
      },
    });
    if (!o) throw new NotFoundException('Organisation introuvable.');
    await this.trace(adminId, 'organization', { entityId: id, organizationId: id });
    const v = o.verifications[0];
    return {
      ...toOrgRow(o, await this.orderCounts([o.id])),
      description: o.description,
      phoneWhatsapp: o.phoneWhatsapp,
      verifiedAt: o.verifiedAt?.toISOString() ?? null,
      owners: o.members.map((m) => m.user),
      verification: v
        ? {
            id: v.id,
            status: v.status,
            submittedAt: v.submittedAt?.toISOString() ?? null,
            decidedAt: v.decidedAt?.toISOString() ?? null,
            reason: v.reason,
            documents: v.documents.map((d) => ({
              id: d.id,
              kind: d.kind,
              originalName: d.file.originalName,
              sizeBytes: d.file.sizeBytes,
            })),
          }
        : null,
    };
  }

  /** Pièce justificative (RCCM, identité) : chaque ouverture est journalisée. */
  async verificationDocument(adminId: string, documentId: string) {
    const doc = await this.system.verificationDocument.findUnique({
      where: { id: documentId },
      select: {
        organizationId: true,
        kind: true,
        file: { select: { storageKey: true, mime: true, originalName: true } },
      },
    });
    if (!doc) throw new NotFoundException('Document introuvable.');
    await this.audit.recordSystem({
      actorUserId: adminId,
      actorRole: 'platform_admin',
      organizationId: doc.organizationId,
      action: 'admin.document_opened',
      entityType: 'verification_document',
      entityId: documentId,
      after: { kind: doc.kind },
    });
    return { ...doc.file, content: await this.files.read(doc.file.storageKey) };
  }

  async orders(adminId: string, q: AdminListQuery): Promise<AdminPage<AdminOrderRow>> {
    const where: Prisma.OrderWhereInput = {
      ...(q.q ? { number: { contains: q.q.toUpperCase() } } : {}),
      ...(q.organizationId ? { organizationId: q.organizationId } : {}),
    };
    const [total, rows] = await Promise.all([
      this.system.order.count({ where }),
      this.system.order.findMany({
        where,
        select: {
          id: true,
          number: true,
          status: true,
          paymentStatus: true,
          currency: true,
          finalAmount: true,
          createdAt: true,
          organizationId: true,
          orgCustomerId: true,
        },
        orderBy: { createdAt: 'desc' },
        ...this.skip(q),
      }),
    ]);
    const [orgs, customers] = await Promise.all([
      this.orgNames(rows.map((r) => r.organizationId)),
      this.system.orgCustomer.findMany({
        where: { id: { in: rows.map((r) => r.orgCustomerId) } },
        select: { id: true, fullName: true },
      }),
    ]);
    const cust = new Map(customers.map((c) => [c.id, c.fullName]));
    await this.trace(adminId, 'orders', { organizationId: q.organizationId, filters: q });
    return this.page(
      q,
      total,
      rows.map((o) => ({
        id: o.id,
        number: o.number,
        organizationName: orgs.get(o.organizationId) ?? '',
        customerName: cust.get(o.orgCustomerId) ?? '',
        status: o.status,
        paymentStatus: o.paymentStatus,
        currency: o.currency,
        finalAmount: Number(o.finalAmount),
        createdAt: o.createdAt.toISOString(),
      })),
    );
  }

  async payments(adminId: string, q: AdminListQuery): Promise<AdminPage<AdminPaymentRow>> {
    const where: Prisma.PaymentWhereInput = {
      ...(q.organizationId ? { organizationId: q.organizationId } : {}),
      ...(q.status === 'pending_verification' ? { status: 'pending_verification' } : {}),
    };
    const [total, rows] = await Promise.all([
      this.system.payment.count({ where }),
      this.system.payment.findMany({
        where,
        select: {
          id: true,
          kind: true,
          method: true,
          amount: true,
          currency: true,
          status: true,
          createdAt: true,
          organizationId: true,
          order: { select: { number: true } },
        },
        orderBy: { createdAt: 'desc' },
        ...this.skip(q),
      }),
    ]);
    const orgs = await this.orgNames(rows.map((r) => r.organizationId));
    await this.trace(adminId, 'payments', { organizationId: q.organizationId, filters: q });
    return this.page(
      q,
      total,
      rows.map((p) => ({
        id: p.id,
        orderNumber: p.order.number,
        organizationName: orgs.get(p.organizationId) ?? '',
        kind: p.kind,
        method: p.method,
        amount: Number(p.amount),
        currency: p.currency,
        status: p.status,
        createdAt: p.createdAt.toISOString(),
      })),
    );
  }

  async parcels(adminId: string, q: AdminListQuery): Promise<AdminPage<AdminParcelRow>> {
    const where: Prisma.ParcelWhereInput = {
      ...(q.q ? { code: { contains: q.q.toUpperCase() } } : {}),
      ...(q.organizationId ? { organizationId: q.organizationId } : {}),
    };
    const [total, rows] = await Promise.all([
      this.system.parcel.count({ where }),
      this.system.parcel.findMany({
        where,
        select: {
          id: true,
          code: true,
          status: true,
          currentStepCode: true,
          createdAt: true,
          organizationId: true,
          items: { where: { removedAt: null }, select: { quantity: true } },
        },
        orderBy: { createdAt: 'desc' },
        ...this.skip(q),
      }),
    ]);
    const orgs = await this.orgNames(rows.map((r) => r.organizationId));
    await this.trace(adminId, 'parcels', { organizationId: q.organizationId, filters: q });
    return this.page(
      q,
      total,
      rows.map((p) => ({
        id: p.id,
        code: p.code,
        organizationName: orgs.get(p.organizationId) ?? '',
        status: p.status,
        currentStepCode: p.currentStepCode,
        items: p.items.reduce((n, i) => n + i.quantity, 0),
        createdAt: p.createdAt.toISOString(),
      })),
    );
  }

  /** Signalements (R-11), les plus anciens d'abord parmi ceux à traiter. */
  async reports(adminId: string, q: AdminListQuery): Promise<AdminPage<AdminReportRow>> {
    const where: Prisma.ReportWhereInput = {
      ...(q.status && ['open', 'resolved', 'dismissed'].includes(q.status)
        ? { status: q.status }
        : {}),
      ...(q.organizationId ? { organizationId: q.organizationId } : {}),
    };
    const [total, rows] = await Promise.all([
      this.system.report.count({ where }),
      this.system.report.findMany({
        where,
        orderBy: { createdAt: q.status === 'open' ? 'asc' : 'desc' },
        ...this.skip(q),
      }),
    ]);
    const reviewIds = rows.filter((r) => r.targetType === 'review').map((r) => r.targetId);
    const [users, orgs, reviews] = await Promise.all([
      this.system.user.findMany({
        where: { id: { in: rows.map((r) => r.reporterUserId) } },
        select: { id: true, email: true },
      }),
      this.orgNames(rows.map((r) => r.organizationId)),
      this.system.review.findMany({
        where: { id: { in: reviewIds } },
        select: { id: true, rating: true, comment: true, status: true },
      }),
    ]);
    const emails = new Map(users.map((u) => [u.id, u.email]));
    const reviewById = new Map(reviews.map((r) => [r.id, r]));
    await this.trace(adminId, 'reports', { filters: q });
    return this.page(
      q,
      total,
      rows.map((r) => {
        const review = reviewById.get(r.targetId);
        return {
          id: r.id,
          targetType: r.targetType as AdminReportRow['targetType'],
          targetId: r.targetId,
          organizationId: r.organizationId,
          organizationName: orgs.get(r.organizationId) ?? '',
          reporterEmail: emails.get(r.reporterUserId) ?? null,
          category: r.category as AdminReportRow['category'],
          details: r.details,
          status: r.status as AdminReportRow['status'],
          resolution: r.resolution,
          createdAt: r.createdAt.toISOString(),
          resolvedAt: r.resolvedAt?.toISOString() ?? null,
          review: review
            ? {
                rating: review.rating,
                comment: review.comment,
                status: review.status as 'published' | 'hidden',
              }
            : null,
        };
      }),
    );
  }

  async auditLog(adminId: string, q: AdminListQuery): Promise<AdminPage<AdminAuditRow>> {
    const where: Prisma.AuditLogWhereInput = {
      ...(q.organizationId ? { organizationId: q.organizationId } : {}),
      ...(q.q ? { action: { startsWith: q.q } } : {}),
      ...(q.entityType ? { entityType: q.entityType } : {}),
      ...(q.from || q.to
        ? { createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.system.auditLog.count({ where }),
      this.system.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, ...this.skip(q) }),
    ]);
    const [users, orgs] = await Promise.all([
      this.system.user.findMany({
        where: { id: { in: rows.map((r) => r.actorUserId).filter((x): x is string => !!x) } },
        select: { id: true, email: true },
      }),
      this.orgNames(rows.map((r) => r.organizationId).filter((x): x is string => !!x)),
    ]);
    const emails = new Map(users.map((u) => [u.id, u.email]));
    await this.trace(adminId, 'audit_logs', { organizationId: q.organizationId, filters: q });
    return this.page(
      q,
      total,
      rows.map((a) => ({
        id: a.id,
        createdAt: a.createdAt.toISOString(),
        actorEmail: a.actorUserId ? (emails.get(a.actorUserId) ?? null) : null,
        actorRole: a.actorRole,
        organizationName: a.organizationId ? (orgs.get(a.organizationId) ?? null) : null,
        action: a.action,
        entityType: a.entityType,
        entityId: a.entityId,
        before: a.before,
        after: a.after,
        reason: a.reason,
      })),
    );
  }

  private async orderCounts(organizationIds: string[]) {
    const rows = await this.system.order.groupBy({
      by: ['organizationId'],
      where: { organizationId: { in: organizationIds } },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.organizationId, r._count._all]));
  }

  private async orgNames(ids: string[]) {
    const rows = await this.system.organization.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: { id: true, name: true },
    });
    return new Map(rows.map((o) => [o.id, o.name]));
  }
}

const ORG_ROW_SELECT = {
  id: true,
  name: true,
  slug: true,
  type: true,
  status: true,
  createdAt: true,
  verifications: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true } },
  _count: { select: { members: true } },
} as const satisfies Prisma.OrganizationSelect;

function toOrgRow(
  o: Prisma.OrganizationGetPayload<{ select: typeof ORG_ROW_SELECT }>,
  orders: Map<string, number>,
): AdminOrganizationRow {
  return {
    id: o.id,
    name: o.name,
    slug: o.slug,
    type: o.type,
    status: o.status,
    verificationStatus: o.verifications[0]?.status ?? null,
    members: o._count.members,
    orders: orders.get(o.id) ?? 0,
    createdAt: o.createdAt.toISOString(),
  };
}
