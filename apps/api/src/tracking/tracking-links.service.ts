import { randomBytes } from 'node:crypto';
import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  ANOMALY_LABELS,
  TRACKING_TOKEN_PATTERN,
  type AnomalyType,
  type OrderStatus,
  type PublicOrderTracking,
  type TrackingLinkInfo,
} from '@konzia/shared';
import { AuditService } from '../audit/audit.service';
import { ENV } from '../config/config.module';
import type { Env } from '../config/env';
import type { OrgContext } from '../tenancy/org-context';
import { TenantDb, type TenantTx } from '../tenancy/tenant-db.service';

/** Réponse brute de public_order_tracking (dates en texte ISO). */
interface RawTracking {
  orderNumber: string;
  status: OrderStatus;
  createdAt: string;
  organizationName: string;
  organizationWhatsapp: string | null;
  handoverConfirmedAt: string | null;
  items: { description: string; quantity: number }[];
  statusHistory: { status: OrderStatus; at: string }[];
  parcels: {
    parcelCode: string;
    status: PublicOrderTracking['parcels'][number]['status'];
    items: { description: string; quantity: number }[];
    events: {
      kind: 'step' | 'anomaly' | 'correction';
      anomalyType: AnomalyType | null;
      label: string;
      occurredAt: string;
      location: string | null;
    }[];
  }[];
}

const iso = (d: string) => new Date(d).toISOString();

/**
 * Lien de suivi sans compte (retour terrain R1, audit P1-5). Le commissionnaire crée un lien par
 * commande et l'envoie sur WhatsApp ; le client l'ouvre sans connexion. Les données publiques ne
 * passent que par la fonction SQL public_order_tracking, qui exclut montants et notes internes.
 */
@Injectable()
export class TrackingLinksService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Lien actif de la commande, ou null. */
  get(userId: string, org: OrgContext, orderId: string): Promise<TrackingLinkInfo | null> {
    return this.db.run(userId, async (tx) => {
      await this.orgOrder(tx, org, orderId);
      return this.active(tx, orderId);
    });
  }

  /** Crée le lien ; s'il en existe déjà un, il est désactivé et remplacé (nouveau jeton). */
  create(userId: string, org: OrgContext, orderId: string): Promise<TrackingLinkInfo> {
    return this.db.run(userId, async (tx) => {
      const order = await this.orgOrder(tx, org, orderId);
      if (order.status === 'cancelled')
        throw new ConflictException('Commande annulée : pas de lien de suivi.');
      const replaced = await this.revokeActive(tx, userId, orderId);
      await tx.orderTrackingLink.create({
        data: {
          orderId,
          organizationId: org.organizationId,
          token: randomBytes(24).toString('base64url'),
          createdBy: userId,
        },
        select: { id: true },
      });
      await tx.orderEvent.create({
        data: {
          orderId,
          organizationId: org.organizationId,
          type: replaced ? 'tracking_link_renewed' : 'tracking_link_created',
          actorUserId: userId,
        },
        select: { id: true },
      });
      await this.audit.record(tx, {
        actorUserId: userId,
        actorRole: org.role,
        organizationId: org.organizationId,
        action: replaced ? 'order.tracking_link_renewed' : 'order.tracking_link_created',
        entityType: 'order',
        entityId: orderId,
      });
      return (await this.active(tx, orderId))!;
    });
  }

  /** Désactive le lien : la page publique répond alors « lien inactif ». */
  revoke(userId: string, org: OrgContext, orderId: string): Promise<void> {
    return this.db.run(userId, async (tx) => {
      await this.orgOrder(tx, org, orderId);
      if (!(await this.revokeActive(tx, userId, orderId)))
        throw new NotFoundException('Aucun lien de suivi actif.');
      await tx.orderEvent.create({
        data: {
          orderId,
          organizationId: org.organizationId,
          type: 'tracking_link_revoked',
          actorUserId: userId,
        },
        select: { id: true },
      });
      await this.audit.record(tx, {
        actorUserId: userId,
        actorRole: org.role,
        organizationId: org.organizationId,
        action: 'order.tracking_link_revoked',
        entityType: 'order',
        entityId: orderId,
      });
    });
  }

  /** Lecture publique par le jeton (sans session) ; 404 pour tout lien inutilisable. */
  async view(token: string): Promise<PublicOrderTracking> {
    const raw = TRACKING_TOKEN_PATTERN.test(token)
      ? await this.db.runAnonymous(async (tx) => {
          const rows = await tx.$queryRaw<{ data: RawTracking | null }[]>`
            SELECT public_order_tracking(${token}) AS data`;
          return rows[0]?.data ?? null;
        })
      : null;
    if (!raw) throw new NotFoundException('Ce lien de suivi n’est plus actif.');
    return {
      orderNumber: raw.orderNumber,
      status: raw.status,
      createdAt: iso(raw.createdAt),
      organizationName: raw.organizationName,
      organizationWhatsapp: raw.organizationWhatsapp,
      handoverConfirmedAt: raw.handoverConfirmedAt ? iso(raw.handoverConfirmedAt) : null,
      items: raw.items,
      statusHistory: raw.statusHistory.map((h) => ({ status: h.status, at: iso(h.at) })),
      parcels: raw.parcels.map((p) => {
        const events = p.events.map((e) => ({
          kind: e.kind,
          label:
            e.kind === 'anomaly' && e.anomalyType
              ? `Anomalie : ${ANOMALY_LABELS[e.anomalyType]}`
              : e.label,
          occurredAt: iso(e.occurredAt),
          location: e.location,
        }));
        const current = [...events].reverse().find((e) => e.kind !== 'anomaly');
        return {
          parcelCode: p.parcelCode,
          status: p.status,
          currentLabel: current?.label ?? null,
          items: p.items,
          events,
        };
      }),
    };
  }

  private async orgOrder(tx: TenantTx, org: OrgContext, orderId: string) {
    const order = await tx.order.findFirst({
      where: { id: orderId, organizationId: org.organizationId },
      select: { status: true },
    });
    if (!order) throw new NotFoundException('Commande introuvable.');
    return order;
  }

  private async active(tx: TenantTx, orderId: string): Promise<TrackingLinkInfo | null> {
    const link = await tx.orderTrackingLink.findFirst({
      where: { orderId, revokedAt: null },
      select: { token: true, createdAt: true, lastViewedAt: true },
    });
    if (!link) return null;
    return {
      url: `${this.env.APP_URL.replace(/\/$/, '')}/suivi/${link.token}`,
      createdAt: link.createdAt.toISOString(),
      lastViewedAt: link.lastViewedAt?.toISOString() ?? null,
    };
  }

  /** Vrai si un lien actif a été désactivé. */
  private async revokeActive(tx: TenantTx, userId: string, orderId: string): Promise<boolean> {
    const { count } = await tx.orderTrackingLink.updateMany({
      where: { orderId, revokedAt: null },
      data: { revokedAt: new Date(), revokedBy: userId },
    });
    return count > 0;
  }
}
