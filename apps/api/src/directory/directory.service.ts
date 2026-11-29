import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@konzia/db';
import type {
  MarketplaceCode,
  PublicCommissioner,
  PublishedRate,
  TransportMode,
} from '@konzia/shared';
import { reviewSummaries } from '../reviews/reviews.service';
import type { TenantTx } from '../tenancy/tenant-db.service';
import { TenantDb } from '../tenancy/tenant-db.service';

const NEW_FOR_MS = 60 * 86_400_000;

const SELECT = {
  id: true,
  slug: true,
  name: true,
  type: true,
  description: true,
  phoneWhatsapp: true,
  marketplaces: true,
  transportModes: true,
  pricingPolicy: true,
  isPlatformOperated: true,
  verifiedAt: true,
  serviceZones: {
    select: {
      handoverModes: true,
      serviceZone: { select: { name: true, city: { select: { name: true } } } },
    },
  },
} as const;

type Row = Prisma.OrganizationGetPayload<{ select: typeof SELECT }>;

function toPublic(
  r: Row,
  rates: PublishedRate[] = [],
  reviews: PublicCommissioner['reviews'] = { average: null, count: 0 },
): PublicCommissioner {
  const approvedAt = r.verifiedAt;
  return {
    slug: r.slug,
    name: r.name,
    type: r.type,
    description: r.description,
    phoneWhatsapp: r.phoneWhatsapp,
    marketplaces: r.marketplaces as MarketplaceCode[],
    transportModes: r.transportModes as TransportMode[],
    pricingPolicy: r.pricingPolicy,
    isPlatformOperated: r.isPlatformOperated,
    isNew: !approvedAt || Date.now() - approvedAt.getTime() < NEW_FOR_MS,
    rates,
    reviews,
    zones: r.serviceZones
      .map((z) => ({
        cityName: z.serviceZone.city.name,
        zoneName: z.serviceZone.name,
        handoverModes: z.handoverModes,
      }))
      .sort(
        (a, b) =>
          a.cityName.localeCompare(b.cityName, 'fr') || a.zoneName.localeCompare(b.zoneName, 'fr'),
      ),
  };
}

/** Tarifs publiés de plusieurs commissionnaires, du moins cher au plus cher (même devise). */
export async function ratesByOrg(
  tx: TenantTx,
  organizationIds: string[],
): Promise<Map<string, PublishedRate[]>> {
  const rows = await tx.organizationRate.findMany({
    where: { organizationId: { in: organizationIds } },
    select: {
      organizationId: true,
      mode: true,
      pricePerKg: true,
      currency: true,
      leadTimeMinDays: true,
      leadTimeMaxDays: true,
      note: true,
      updatedAt: true,
    },
    orderBy: [{ currency: 'desc' }, { pricePerKg: 'asc' }],
  });
  const map = new Map<string, PublishedRate[]>();
  for (const r of rows) {
    const list = map.get(r.organizationId) ?? [];
    list.push({
      mode: r.mode as TransportMode,
      pricePerKg: Number(r.pricePerKg),
      currency: r.currency as 'USD' | 'CDF',
      leadTimeMinDays: r.leadTimeMinDays,
      leadTimeMaxDays: r.leadTimeMaxDays,
      note: r.note,
      updatedAt: r.updatedAt.toISOString(),
    });
    map.set(r.organizationId, list);
  }
  return map;
}

@Injectable()
export class DirectoryService {
  constructor(private readonly db: TenantDb) {}

  /** Annuaire : commissionnaires approuvés, filtrables par ville et par site d'achat. */
  list(filters: { cityId?: string; marketplace?: string }): Promise<PublicCommissioner[]> {
    return this.db.runAnonymous(async (tx) => {
      const rows = await tx.organization.findMany({
        where: {
          status: 'approved',
          ...(filters.marketplace ? { marketplaces: { has: filters.marketplace } } : {}),
          ...(filters.cityId
            ? { serviceZones: { some: { serviceZone: { cityId: filters.cityId } } } }
            : {}),
        },
        select: SELECT,
        orderBy: { name: 'asc' },
        take: 200,
      });
      const rates = await ratesByOrg(
        tx,
        rows.map((r) => r.id),
      );
      const reviews = await reviewSummaries(
        tx,
        rows.map((r) => r.id),
      );
      return rows.map((r) => toPublic(r, rates.get(r.id), reviews.get(r.id)));
    });
  }

  get(slug: string): Promise<PublicCommissioner> {
    return this.db.runAnonymous(async (tx) => {
      const row = await tx.organization.findFirst({
        where: { slug, status: 'approved' },
        select: SELECT,
      });
      if (!row) throw new NotFoundException('Commissionnaire introuvable.');
      return toPublic(
        row,
        (await ratesByOrg(tx, [row.id])).get(row.id),
        (await reviewSummaries(tx, [row.id])).get(row.id),
      );
    });
  }
}
