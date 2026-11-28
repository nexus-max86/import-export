import { Body, Controller, Get, Put } from '@nestjs/common';
import { PublishedRatesSchema, type PublishedRate, type PublishedRatesInput } from '@konzia/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthContext } from '../auth/auth.types';
import { Auth } from '../auth/decorators';
import { ZodBody } from '../common/zod-body.pipe';
import { ForOrg, Org, type OrgContext } from '../tenancy/org-context';
import { TenantDb } from '../tenancy/tenant-db.service';
import { ratesByOrg } from './directory.service';

/** Tarifs publiés de l'organisation active (R-10) : lus par les membres, modifiés par le propriétaire. */
@Controller('org/rates')
export class RatesController {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @ForOrg('order.view')
  list(@Auth() auth: AuthContext, @Org() org: OrgContext): Promise<PublishedRate[]> {
    return this.db.run(
      auth.userId,
      async (tx) => (await ratesByOrg(tx, [org.organizationId])).get(org.organizationId) ?? [],
    );
  }

  /** Remplace la grille : un tarif par mode ; un mode absent n'est plus publié. */
  @Put()
  @ForOrg('org.settings.edit')
  replace(
    @Auth() auth: AuthContext,
    @Org() org: OrgContext,
    @Body(new ZodBody(PublishedRatesSchema)) body: PublishedRatesInput,
  ): Promise<PublishedRate[]> {
    return this.db.run(auth.userId, async (tx) => {
      const orgId = org.organizationId;
      await tx.organizationRate.deleteMany({
        where: { organizationId: orgId, mode: { notIn: body.rates.map((r) => r.mode) } },
      });
      for (const r of body.rates) {
        const data = {
          pricePerKg: BigInt(r.pricePerKg),
          currency: r.currency,
          leadTimeMinDays: r.leadTimeMinDays,
          leadTimeMaxDays: r.leadTimeMaxDays,
          note: r.note || null,
          updatedBy: auth.userId,
        };
        await tx.organizationRate.upsert({
          where: { organizationId_mode: { organizationId: orgId, mode: r.mode } },
          create: { organizationId: orgId, mode: r.mode, ...data },
          update: data,
          select: { id: true },
        });
      }
      await this.audit.record(tx, {
        actorUserId: auth.userId,
        actorRole: org.role,
        organizationId: orgId,
        action: 'org.rates_updated',
        entityType: 'organization',
        entityId: orgId,
        after: { rates: body.rates },
      });
      return (await ratesByOrg(tx, [orgId])).get(orgId) ?? [];
    });
  }
}
