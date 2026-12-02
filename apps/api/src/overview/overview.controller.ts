import { Controller, Get, Query } from '@nestjs/common';
import {
  OrgReportQuerySchema,
  type OrgOverview,
  type OrgReport,
  type OrgReportQuery,
} from '@konzia/shared';
import { ZodBody } from '../common/zod-body.pipe';
import type { AuthContext } from '../auth/auth.types';
import { Auth } from '../auth/decorators';
import { ForOrg, Org, type OrgContext } from '../tenancy/org-context';
import { OverviewService } from './overview.service';

@Controller('org/overview')
export class OverviewController {
  constructor(private readonly overview: OverviewService) {}

  /** Vue générale : tout membre ; les montants seulement pour les rôles qui voient les paiements. */
  @Get()
  @ForOrg('order.view')
  get(@Auth() auth: AuthContext, @Org() org: OrgContext): Promise<OrgOverview> {
    return this.overview.get(auth.userId, org);
  }

  /** Rapports : propriétaire et comptabilité (permission d'export). */
  @Get('reports')
  @ForOrg('export.csv')
  report(
    @Auth() auth: AuthContext,
    @Org() org: OrgContext,
    @Query(new ZodBody(OrgReportQuerySchema)) q: OrgReportQuery,
  ): Promise<OrgReport> {
    return this.overview.report(auth.userId, org, q.days);
  }
}
