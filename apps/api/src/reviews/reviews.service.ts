import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@konzia/db';
import type {
  ReportInfo,
  ReportInput,
  ReviewInfo,
  ReviewInput,
  ReviewSummary,
} from '@konzia/shared';
import { AuditService } from '../audit/audit.service';
import { RateLimitService } from '../common/rate-limit.service';
import type { OrgContext } from '../tenancy/org-context';
import { TenantDb, type TenantTx } from '../tenancy/tenant-db.service';

export const REVIEW_SELECT = {
  id: true,
  authorName: true,
  rating: true,
  comment: true,
  createdAt: true,
  reply: true,
  repliedAt: true,
  status: true,
  hiddenReason: true,
} as const;

type ReviewRow = Prisma.ReviewGetPayload<{ select: typeof REVIEW_SELECT }>;

export function toReviewInfo(r: ReviewRow): ReviewInfo {
  return {
    id: r.id,
    authorName: r.authorName,
    rating: r.rating,
    comment: r.comment,
    createdAt: r.createdAt.toISOString(),
    reply: r.reply,
    repliedAt: r.repliedAt?.toISOString() ?? null,
    status: r.status as ReviewInfo['status'],
    hiddenReason: r.hiddenReason,
  };
}

/** « Ruth Kabeya » → « Ruth K. » : jamais le nom complet en public. */
export function publicAuthorName(displayName: string): string {
  const [first = 'Client', second] = displayName.trim().split(/\s+/);
  return (second ? `${first} ${second[0]!.toUpperCase()}.` : first).slice(0, 60);
}

/** Moyenne (une décimale) et nombre d'avis publiés, par organisation. */
export async function reviewSummaries(
  tx: TenantTx,
  organizationIds: string[],
): Promise<Map<string, ReviewSummary>> {
  const rows = await tx.review.groupBy({
    by: ['organizationId'],
    where: { organizationId: { in: organizationIds }, status: 'published' },
    _avg: { rating: true },
    _count: { _all: true },
  });
  return new Map(
    rows.map((r) => [
      r.organizationId,
      {
        average: r._avg.rating === null ? null : Math.round(r._avg.rating * 10) / 10,
        count: r._count._all,
      },
    ]),
  );
}

/** Avis (P1-4) et signalements (R-11), côté client, public et commissionnaire. */
@Injectable()
export class ReviewsService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
    private readonly rateLimit: RateLimitService,
  ) {}

  create(userId: string, orderId: string, input: ReviewInput): Promise<ReviewInfo> {
    return this.db.run(userId, async (tx) => {
      const order = await tx.order.findFirst({
        where: { id: orderId, customerUserId: userId },
        select: { organizationId: true, status: true },
      });
      if (!order) throw new NotFoundException('Commande introuvable.');
      if (order.status !== 'completed')
        throw new ConflictException(
          'Vous pourrez donner votre avis une fois la commande terminée.',
        );
      if (await tx.review.findUnique({ where: { orderId }, select: { id: true } }))
        throw new ConflictException('Vous avez déjà donné votre avis sur cette commande.');
      const me = await tx.user.findUnique({ where: { id: userId }, select: { displayName: true } });
      return toReviewInfo(
        await tx.review.create({
          data: {
            organizationId: order.organizationId,
            orderId,
            customerUserId: userId,
            authorName: publicAuthorName(me?.displayName ?? ''),
            rating: input.rating,
            comment: input.comment || null,
          },
          select: REVIEW_SELECT,
        }),
      );
    });
  }

  /** Avis publiés d'un commissionnaire approuvé (lecture anonyme, RLS). */
  publicList(slug: string): Promise<ReviewInfo[]> {
    return this.db.runAnonymous(async (tx) => {
      const org = await tx.organization.findFirst({
        where: { slug, status: 'approved' },
        select: { id: true },
      });
      if (!org) throw new NotFoundException('Commissionnaire introuvable.');
      return (
        await tx.review.findMany({
          where: { organizationId: org.id, status: 'published' },
          select: REVIEW_SELECT,
          orderBy: { createdAt: 'desc' },
          take: 30,
        })
      ).map(toReviewInfo);
    });
  }

  listForOrg(userId: string, org: OrgContext): Promise<ReviewInfo[]> {
    return this.db.run(userId, async (tx) => {
      const rows = await tx.review.findMany({
        where: { organizationId: org.organizationId },
        select: { ...REVIEW_SELECT, order: { select: { id: true, number: true } } },
        orderBy: { createdAt: 'desc' },
        take: 200,
      });
      return rows.map((r) => ({
        ...toReviewInfo(r),
        orderId: r.order.id,
        orderNumber: r.order.number,
      }));
    });
  }

  /** Réponse publique du commissionnaire, une seule fois (la base refuse une modification). */
  reply(userId: string, org: OrgContext, id: string, text: string): Promise<ReviewInfo> {
    return this.db.run(userId, async (tx) => {
      const r = await tx.review.findFirst({
        where: { id, organizationId: org.organizationId },
        select: { reply: true },
      });
      if (!r) throw new NotFoundException('Avis introuvable.');
      if (r.reply) throw new ConflictException('Vous avez déjà répondu à cet avis.');
      const updated = await tx.review.update({
        where: { id },
        data: { reply: text, repliedAt: new Date(), repliedBy: userId },
        select: REVIEW_SELECT,
      });
      await this.audit.record(tx, {
        actorUserId: userId,
        actorRole: org.role,
        organizationId: org.organizationId,
        action: 'review.replied',
        entityType: 'review',
        entityId: id,
      });
      return toReviewInfo(updated);
    });
  }

  /** Signalement d'un commissionnaire (par son adresse publique) ou d'un avis. */
  async report(userId: string, input: ReportInput): Promise<ReportInfo> {
    // Contre l'abus : 10 signalements par heure et par compte.
    await this.rateLimit.consume(`report:${userId}`, 10, 3600);
    return this.db.run(userId, async (tx) => {
      let organizationId: string;
      let targetId: string;
      if (input.target.type === 'organization') {
        const org = await tx.organization.findFirst({
          where: { slug: input.target.slug },
          select: { id: true },
        });
        if (!org) throw new NotFoundException('Commissionnaire introuvable.');
        organizationId = org.id;
        targetId = org.id;
      } else {
        const review = await tx.review.findFirst({
          where: { id: input.target.id },
          select: { id: true, organizationId: true, customerUserId: true },
        });
        if (!review) throw new NotFoundException('Avis introuvable.');
        if (review.customerUserId === userId)
          throw new BadRequestException('Vous ne pouvez pas signaler votre propre avis.');
        organizationId = review.organizationId;
        targetId = review.id;
      }
      try {
        const r = await tx.report.create({
          data: {
            organizationId,
            reporterUserId: userId,
            targetType: input.target.type,
            targetId,
            category: input.category,
            details: input.details,
          },
          select: { id: true },
        });
        return (await this.mineIn(tx, userId)).find((x) => x.id === r.id)!;
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
          throw new ConflictException('Vous avez déjà un signalement en cours à ce sujet.');
        throw err;
      }
    });
  }

  mine(userId: string): Promise<ReportInfo[]> {
    return this.db.run(userId, (tx) => this.mineIn(tx, userId));
  }

  private async mineIn(tx: TenantTx, userId: string): Promise<ReportInfo[]> {
    const rows = await tx.report.findMany({
      where: { reporterUserId: userId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const orgs = await tx.organization.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.organizationId))] } },
      select: { id: true, name: true },
    });
    const names = new Map(orgs.map((o) => [o.id, o.name]));
    return rows.map((r) => ({
      id: r.id,
      targetType: r.targetType as ReportInfo['targetType'],
      targetId: r.targetId,
      organizationName: names.get(r.organizationId) ?? '',
      category: r.category as ReportInfo['category'],
      details: r.details,
      status: r.status as ReportInfo['status'],
      resolution: r.resolution,
      createdAt: r.createdAt.toISOString(),
      resolvedAt: r.resolvedAt?.toISOString() ?? null,
    }));
  }
}
