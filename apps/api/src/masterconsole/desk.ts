import { Injectable } from "@nestjs/common";
import { ConsoleAccessController } from "../access/access.controller";
import { ActivationService } from "../auth/activation.service";
import { ConsoleRegistrationsController } from "../auth/registrations.controller";
import { BackupController } from "../backup/backup";
import { ConsoleCapturesController } from "../captures/captures";
import { ConsoleCatalogueController } from "../catalogue/console-catalogue.controller";
import { CatalogService } from "../common/catalog.service";
import type { AuthUser } from "../common/context";
import { PrismaService } from "../common/prisma.service";
import { ConsoleCompanyController } from "../company/console-company.controller";
import { CompanyService } from "../company/company.service";
import { ConsoleEmailController } from "../console/console-email.controller";
import { ConsoleExtrasController } from "../console/console-extras.controller";
import { ConsoleController } from "../console/console.controller";
import { ControlController } from "../controls/control.controller";
import { ConsoleFeedbackController } from "../feedback/controllers";
import { ConsoleTeamStatusController } from "../people/team.controller";
import { ConsoleProductivityController } from "../productivity/productivity.console";
import { ConsoleSampConnectController } from "../sampconnect/sampconnect.controller";
import { ConsoleSampGuardController } from "../sampguard/sampguard.controller";
import { ConsoleSiteController } from "../site/console-site.controller";
import { SmtpService } from "../smtp/smtp.service";
import { SubscriptionAccess } from "../subscription/access";
import { ConsoleSubscriptionsController } from "../subscription/subscription.controller";
import { ConsoleStorageController } from "../system/system.controller";
import { ConsoleWelcomeController } from "../welcome/welcome.controller";
import { ConsoleWorkController } from "../work/work.console";
import type { Choices } from "./kit";

/**
 * Everything the pages of the Console Admin can do, in one place. The Master Console reads and changes SampBidX only through
 * these, so every rule, check, e-mail and audit entry is the one of the Console itself.
 */
@Injectable()
export class MasterDesk {
  constructor(
    readonly prisma: PrismaService, readonly catalog: CatalogService, readonly activation: ActivationService, readonly smtp: SmtpService, readonly company: CompanyService, readonly subscription: SubscriptionAccess,
    readonly console: ConsoleController, readonly extras: ConsoleExtrasController, readonly access: ConsoleAccessController, readonly subscriptions: ConsoleSubscriptionsController, readonly registrations: ConsoleRegistrationsController,
    readonly site: ConsoleSiteController, readonly companies: ConsoleCompanyController, readonly feedback: ConsoleFeedbackController, readonly control: ControlController, readonly catalogue: ConsoleCatalogueController,
    readonly work: ConsoleWorkController, readonly team: ConsoleTeamStatusController, readonly performance: ConsoleProductivityController, readonly captures: ConsoleCapturesController, readonly backups: BackupController,
    readonly storage: ConsoleStorageController, readonly email: ConsoleEmailController, readonly sampguard: ConsoleSampGuardController, readonly sampconnect: ConsoleSampConnectController, readonly welcome: ConsoleWelcomeController,
  ) {}

  async choices(): Promise<Choices> {
    const [features, modules, x, topics, entries, site] = await Promise.all([this.prisma.feature.findMany({ where: { deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { key: true, name: true } }), this.console.modules(), this.feedback.read(), this.prisma.feedbackTopic.findMany({ orderBy: { title: "asc" }, select: { id: true, title: true } }), this.prisma.catalogueEntry.findMany({ where: { ownerTenantId: null }, orderBy: [{ sort: "asc" }, { name: "asc" }], select: { key: true, kind: true, name: true } }), this.site.options()]);
    const of = (kind: string) => entries.filter((e) => e.kind === kind).map((e) => ({ value: e.key, label: e.name }));
    return {
      features: features.map((f) => ({ value: f.key, label: f.name })), modules: modules.map((m) => ({ value: m.key, label: m.name })),
      feedbackStatuses: x.config.statuses.filter((s) => s.active && !["withdrawn", "new"].includes(s.stage)).map((s) => ({ value: s.key, label: s.name })), feedbackPriorities: x.config.priorities.filter((p) => p.active).map((p) => ({ value: p.key, label: p.name })),
      feedbackTopics: topics.map((t) => ({ value: t.id, label: t.title })), catalogue: { INDUSTRY: of("INDUSTRY"), CATEGORY: of("CATEGORY"), PRODUCT: of("PRODUCT"), SERVICE: of("SERVICE") },
      site: Object.fromEntries([...new Set(site.refs.map((r) => r.kind))].map((k) => [k, site.refs.filter((r) => r.kind === k).map((r) => ({ value: r.key, label: r.title.slice(0, 200) || r.key }))])),
    };
  }
}

/** A master admin as SampBidX knows them: no account here, never one of its Console Admins, and named as what they are in every log. */
export const masterAdmin = (id: string, name: string): AuthUser => ({
  id: `master:${id}`, email: `Master Console: ${name}`, name: `Master Console: ${name}`, tenantId: null, isPlatform: true, platformRole: null, level: "console", workspaceId: null, manageScope: "ORG", managedTeamIds: [],
  mayManageAdmins: false, mayManageSuperAdmins: false, isPrimary: false, access: {}, sessionId: `master:${id}`, stage: "FULL",
});
