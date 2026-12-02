import { Module } from '@nestjs/common';
import { RateLimitService } from '../common/rate-limit.service';
import { ReviewsController } from './reviews.controller';
import { ReviewsService } from './reviews.service';

@Module({ controllers: [ReviewsController], providers: [ReviewsService, RateLimitService] })
export class ReviewsModule {}
