import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { CsrfMiddleware } from './common/csrf.middleware';
import { CatalogModule } from './catalog/catalog.module';
import { ConfigModule } from './config/config.module';
import { loadEnv } from './config/env';
import { CustomersModule } from './customers/customers.module';
import { DirectoryModule } from './directory/directory.module';
import { DevModule } from './dev/dev.module';
import { EmailModule } from './email/email.module';
import { FilesModule } from './files/files.module';
import { FxModule } from './fx/fx.module';
import { GeoModule } from './geo/geo.module';
import { HealthController } from './health/health.controller';
import { OrdersModule } from './orders/orders.module';
import { OverviewModule } from './overview/overview.module';
import { WarehouseModule } from './warehouse/warehouse.module';
import { ReviewsModule } from './reviews/reviews.module';
import { OrganizationsModule } from './organizations/organizations.module';
import { PaymentsModule } from './payments/payments.module';
import { SupplierOrdersModule } from './supplier-orders/supplier-orders.module';
import { ParcelsModule } from './parcels/parcels.module';
import { TrackingModule } from './tracking/tracking.module';
import { ExportsModule } from './exports/exports.module';
import { NotificationsModule } from './notifications/notifications.module';
import { WhatsAppModule } from './whatsapp/whatsapp.module';
import { AdminModule } from './admin/admin.module';
import { DisputesModule } from './disputes/disputes.module';
import { PrismaModule } from './prisma/prisma.module';
import { ProfileModule } from './profile/profile.module';
import { RequestsModule } from './requests/requests.module';
import { QuotesModule } from './quotes/quotes.module';
import { RedisModule } from './redis/redis.module';
import { TenancyModule } from './tenancy/tenancy.module';
import { VerificationModule } from './verification/verification.module';

const env = loadEnv();

@Module({
  imports: [
    ConfigModule,
    LoggerModule.forRoot({
      pinoHttp: {
        level: env.LOG_LEVEL,
        // Aucune donnée personnelle ni secret dans les logs (ENF-08).
        redact: [
          'req.headers.cookie',
          'req.headers.authorization',
          'req.remoteAddress',
          'req.remotePort',
          'res.headers["set-cookie"]',
        ],
        transport: env.NODE_ENV === 'development' ? { target: 'pino-pretty' } : undefined,
      },
    }),
    PrismaModule,
    RedisModule,
    EmailModule,
    TenancyModule,
    AuditModule,
    AuthModule,
    OrganizationsModule,
    GeoModule,
    ProfileModule,
    CustomersModule,
    FilesModule,
    VerificationModule,
    DirectoryModule,
    CatalogModule,
    RequestsModule,
    FxModule,
    QuotesModule,
    OrdersModule,
    OverviewModule,
    WarehouseModule,
    ReviewsModule,
    PaymentsModule,
    SupplierOrdersModule,
    ParcelsModule,
    TrackingModule,
    ExportsModule,
    NotificationsModule,
    WhatsAppModule,
    AdminModule,
    DisputesModule,
    ...(env.NODE_ENV !== 'production' && env.EMAIL_TRANSPORT === 'fake' ? [DevModule] : []),
  ],
  controllers: [HealthController],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CsrfMiddleware).forRoutes('*path');
  }
}
