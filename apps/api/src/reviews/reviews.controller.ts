import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import {
  ReportSchema,
  ReviewReplySchema,
  ReviewSchema,
  type ReportInfo,
  type ReportInput,
  type ReviewInfo,
  type ReviewInput,
  type ReviewReplyInput,
} from '@konzia/shared';
import type { AuthContext } from '../auth/auth.types';
import { Auth, Public } from '../auth/decorators';
import { ZodBody } from '../common/zod-body.pipe';
import { ForOrg, Org, type OrgContext } from '../tenancy/org-context';
import { ReviewsService } from './reviews.service';

@Controller()
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Post('orders/:id/review')
  create(
    @Auth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(ReviewSchema)) body: ReviewInput,
  ): Promise<ReviewInfo> {
    return this.reviews.create(auth.userId, id, body);
  }

  @Public()
  @Get('commissioners/:slug/reviews')
  publicList(@Param('slug') slug: string): Promise<ReviewInfo[]> {
    return this.reviews.publicList(slug.slice(0, 80));
  }

  @Get('org/reviews')
  @ForOrg('order.view')
  listForOrg(@Auth() auth: AuthContext, @Org() org: OrgContext): Promise<ReviewInfo[]> {
    return this.reviews.listForOrg(auth.userId, org);
  }

  @Post('org/reviews/:id/reply')
  @ForOrg('review.reply')
  reply(
    @Auth() auth: AuthContext,
    @Org() org: OrgContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(ReviewReplySchema)) body: ReviewReplyInput,
  ): Promise<ReviewInfo> {
    return this.reviews.reply(auth.userId, org, id, body.reply);
  }

  @Post('reports')
  report(
    @Auth() auth: AuthContext,
    @Body(new ZodBody(ReportSchema)) body: ReportInput,
  ): Promise<ReportInfo> {
    return this.reviews.report(auth.userId, body);
  }

  @Get('reports/mine')
  mine(@Auth() auth: AuthContext): Promise<ReportInfo[]> {
    return this.reviews.mine(auth.userId);
  }
}
