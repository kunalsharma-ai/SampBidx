import { Module } from "@nestjs/common";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { PrismaService } from "./common/prisma.service";
import { AuditService } from "./common/audit.service";
import { CatalogService } from "./common/catalog.service";
import { AuthGuard } from "./common/auth.guard";
import { AllExceptionsFilter } from "./common/filters";
import { AuthService } from "./auth/auth.service";
import { AuthController } from "./auth/auth.controller";
import { ConsoleController } from "./console/console.controller";
import { SuperController } from "./workspace/super.controller";
import { CompaniesController } from "./directory/companies.controller";
import { RfqsController } from "./rfqs/rfqs.controller";
import { BidsController } from "./bids/bids.controller";
import { DashboardController } from "./dashboard/dashboard.controller";
import { MetaController } from "./meta/meta.controller";
import { HealthController } from "./meta/health.controller";

@Module({
  controllers: [AuthController, ConsoleController, SuperController, CompaniesController, RfqsController, BidsController, DashboardController, MetaController, HealthController],
  providers: [
    PrismaService, AuditService, CatalogService, AuthService,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
