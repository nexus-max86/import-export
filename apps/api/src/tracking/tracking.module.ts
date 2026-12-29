import { Module } from '@nestjs/common';
import { RateLimitService } from '../common/rate-limit.service';
import { CustomerTrackingService } from './customer-tracking.service';
import { ShipmentsService } from './shipments.service';
import { TrackingLinksService } from './tracking-links.service';
import { TrackingController } from './tracking.controller';
import { TrackingService } from './tracking.service';

@Module({
  controllers: [TrackingController],
  providers: [
    TrackingService,
    ShipmentsService,
    CustomerTrackingService,
    TrackingLinksService,
    RateLimitService,
  ],
  exports: [TrackingService],
})
export class TrackingModule {}
