import { CapturesController, CapturesJob, ConsoleCapturesController, PublicCapturesController } from "./captures/captures";
import { CapturesService } from "./captures/captures.service";
import { CalculatorController } from "./calculator/calculator";
import { QuickNotesController } from "./notes/notes";
import { NotesJob } from "./notes/notes.job";
import { NotesService } from "./notes/notes.service";
import { OpsController } from "./ops/ops.controller";
import { CommercialController } from "./ops/commercial.controller";
import { InsightController } from "./ops/insight.controller";
import { OpsQuery } from "./ops/query";
import { OpsJobs } from "./ops/jobs";
import { RfqService } from "./ops/rfq.service";
import { OwnershipGuard, OwnershipService } from "./ops/ownership.guard";
import { AccountController } from "./auth/account.controller";
import { ActivationService } from "./auth/activation.service";
import { FreeSignupService } from "./auth/free-signup.service";
import { AccountService } from "./auth/account.service";
import { SystemMailer } from "./auth/mailer";
import { ConsoleRegistrationsController, InvitationsController } from "./auth/registrations.controller";
import { SampGuardService } from "./sampguard/sampguard.service";
import { IdentityService } from "./sampguard/identity.service";
import { ConsoleSampGuardController, SampGuardEventsController, SampGuardSsoController } from "./sampguard/sampguard.controller";
import { TemplatesController, PublicDocsController, MailerController } from "./documents/documents.controller";
import { DocumentsService } from "./documents/documents.service";
import { ReportsService } from "./reports/reports.service";
import { ReportsController, PublicReportsController } from "./reports/reports.controller";
import { FollowUpsService } from "./followups/followups.service";
import { PlansService } from "./followups/plans.service";
import { ConversationsService } from "./followups/conversations";
import { FollowUpMailService } from "./followups/followup-mail.service";
import { FollowUpCenterController } from "./followups/center.controller";
import { ConversationsController } from "./followups/conversations.controller";
import { FollowUpsController } from "./followups/followups.controller";
import { StudioController } from "./studio/studio.controller";
import { PortalService, PortalController, PublicPortalController, ChangeOrdersController, ContractsController, ContractJobs } from "./portal/portal.controller";
import { ArchiveService, SystemController, ConsoleStorageController } from "./system/system.controller";
import { WorkflowService, WorkflowsController } from "./workflows/workflows";
import { FxService, FxController } from "./fx/fx";
import { EscalationService, EscalationController } from "./escalation/escalation";
import { BackupService, BackupController } from "./backup/backup";
import { InsightsController } from "./insights/insights";
import { InboxService, InboxController } from "./inbox/inbox";
import { Module } from "@nestjs/common";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { PrismaService } from "./common/prisma.service";
import { AuditService } from "./common/audit.service";
import { CatalogService } from "./common/catalog.service";
import { AuthGuard } from "./common/auth.guard";
import { AllExceptionsFilter } from "./common/filters";
import { AuthService } from "./auth/auth.service";
import { ConsoleSetupService } from "./auth/console-setup.service";
import { AuthController } from "./auth/auth.controller";
import { ConsoleController } from "./console/console.controller";
import { ConsoleExtrasController } from "./console/console-extras.controller";
import { OrganisationController } from "./organisation/organisation.controller";
import { OrganisationLifecycle } from "./console/organisations.service";
import { PeopleService } from "./organisation/people.service";
import { ContactsController } from "./directory/contacts.controller";
import { ContactsService } from "./directory/contacts.service";
import { RecipientsController, RecipientsService } from "./bids/recipients";
import { CompaniesController } from "./directory/companies.controller";
import { ClientDocumentsController } from "./directory/client-documents.controller";
import { RfqsController } from "./rfqs/rfqs.controller";
import { BidsController } from "./bids/bids.controller";
import { Bid360Controller } from "./bids/bid-360.controller";
import { Bid360Service } from "./bids/bid-360.service";
import { DashboardController } from "./dashboard/dashboard.controller";
import { MetaController } from "./meta/meta.controller";
import { HealthController } from "./meta/health.controller";
import { EventsService } from "./realtime/events.service";
import { NotifyService } from "./notifications/notify.service";
import { NotificationsController } from "./notifications/notifications.controller";
import { FilesService } from "./files/files.service";
import { FilesController } from "./files/files.controller";
import { SupportController, ConsoleSupportController } from "./support/support.controller";
import { ChatController } from "./chat/chat.controller";
import { PeersService } from "./chat/peers.service";
import { SmtpService } from "./smtp/smtp.service";
import { SmtpController, OAuthCallbackController } from "./smtp/smtp.controller";
import { OAuthService } from "./smtp/oauth";
import { MailPolicyService } from "./smtp/policy";
import { MailController } from "./smtp/mail.controller";
import { MailEventsController, MailEventsService } from "./smtp/events";
import { ConsoleEmailController } from "./console/console-email.controller";
import { IntegrationsService } from "./integrations/integrations.service";
import { InboundApiController, InboundApiService, IntegrationHubController } from "./integrations/integration-hub.controller";
import { IntegrationJobs } from "./integrations/integration-jobs.service";
import { RfqIntakeService } from "./integrations/rfq-intake.service";
import { ChatDirectoryService } from "./integrations/chat-directory.service";
import { IntegrationsController, ProjectsController, WebhooksController } from "./integrations/integrations.controller";
import { SampConnectService } from "./sampconnect/sampconnect.service";
import { SampConnectOpenController } from "./sampconnect/open.controller";
import { SampConnectOpenService } from "./sampconnect/open.service";
import { ConsoleSampConnectController, SampConnectController } from "./sampconnect/sampconnect.controller";
import { ProcurementService } from "./procurement/procurement.service";
import { ProcurementController } from "./procurement/procurement.controller";
import { VendorPortalController } from "./procurement/vendor-portal.controller";
import { QuotesService } from "./quotes/quotes.service";
import { VendorSideService } from "./quotes/vendor-side.service";
import { QuoteBoard } from "./quotes/board.service";
import { QuotePortalController } from "./quotes/portal.controller";
import { QuoteSpaceController } from "./quotes/space.controller";
import { RateCardsController } from "./ratecards/ratecards.controller";
import { RateCardService } from "./ratecards/ratecards.service";
import { SegmentRatesService } from "./ratecards/segment-rates.service";
import { CatalogueController } from "./catalogue/catalogue.controller";
import { CatalogueService } from "./catalogue/catalogue.service";
import { ConsoleCatalogueController } from "./catalogue/console-catalogue.controller";
import { MasterController, MasterService } from "./master/master";
import { MasterDesk } from "./masterconsole/desk";
import { MasterEmailService } from "./masterconsole/email.service";
import { MasterTrialService } from "./masterconsole/trial.service";
import { MasterOidcService } from "./masterconsole/oidc.service";
import { MasterLaunchController } from "./masterconsole/launch.controller";
import { MasterLaunchService } from "./masterconsole/launch.service";
import { MasterConsoleController } from "./masterconsole/masterconsole.controller";
import { MasterConsoleGuard } from "./masterconsole/masterconsole.guard";
import { MasterConsoleService } from "./masterconsole/masterconsole.service";
import { BidFormController } from "./bids/bid-form.controller";
import { BidPricingService } from "./bids/bid-pricing.service";
import { OnboardingService } from "./onboarding/onboarding.service";
import { OnboardingController, PublicOnboardingController } from "./onboarding/onboarding.controller";
import { HubService } from "./onboarding/hub.service";
import { HubController } from "./onboarding/hub.controller";
import { HubConnectionsController } from "./onboarding/connections.controller";
import { HooksService, OnboardingHooksController } from "./onboarding/hooks.controller";
import { CompaniesService } from "./directory/companies.service";
import { ClientIntakeService } from "./directory/client-intake.service";
import { ImportsController } from "./imports/imports.controller";
import { ImportsService } from "./imports/imports.service";
import { ClientsAdapter } from "./imports/clients.adapter";
import { VendorsAdapter } from "./imports/vendors.adapter";
import { BidsAdapter } from "./imports/bids.adapter";
import { ControlController } from "./controls/control.controller";
import { ControlService } from "./controls/control.service";
import { ControlInterceptor, CustomFieldsController, CustomFieldsService } from "./controls/custom";
import { ControlStore } from "./common/control.store";
import { MasterAdapter } from "./imports/master.adapter";
import { ClientsController } from "./directory/clients.controller";
import { SubscriptionAccess } from "./subscription/access";
import { SubscriptionService } from "./subscription/subscription.service";
import { ConsoleSubscriptionsController, SubscriptionController } from "./subscription/subscription.controller";

import { PerformanceController } from "./performance/performance.controller";
import { HubFacts } from "./performance/hub.facts";
import { HubPages } from "./performance/hub.pages";
import { MoneyService } from "./performance/money.service";
import { OwnersService } from "./performance/owners.service";
import { RankingService } from "./performance/ranking.service";
import { PerformanceNews } from "./performance/news";
import { SendersService } from "./performance/senders.service";
import { SendersPage } from "./performance/senders.page";
import { PerformanceJobs } from "./performance/jobs";
import { TatController } from "./dashboards/tat.controller";
import { TatService } from "./dashboards/tat.service";
import { BidDeskController } from "./dashboards/bid-desk.controller";
import { VendorDeskController } from "./dashboards/vendor-desk.controller";
import { VendorDeskService } from "./dashboards/vendor-desk.service";
import { BiController } from "./bi/bi.controller";
import { BiFacts } from "./bi/bi.facts";
import { BiService } from "./bi/bi.service";
import { PartnersController } from "./partners/partners.controller";
import { PartnersService } from "./partners/partners.service";
import { PartnersJob } from "./partners/partners.job";
import { Profile360Controller } from "./profile360/profile360.controller";
import { Profile360Facts } from "./profile360/facts";
import { Profile360Service } from "./profile360/profile360.service";
import { PapersService } from "./profile360/papers.service";
import { Activity360 } from "./profile360/activity.service";
import { Alerts360 } from "./profile360/alerts.service";
import { Portfolio360 } from "./profile360/portfolio.service";
import { Report360 } from "./profile360/report.service";
import { LogosController, CompanyLogoController } from "./logos/logos.controller";
import { LogosService } from "./logos/logos.service";
import { RankingJob } from "./dashboards/ranking.job";
import { ProjectDeskController } from "./dashboards/project-desk.controller";
import { ProjectSyncService } from "./dashboards/project-sync.service";
import { RecordsController } from "./records/records.controller";
import { RecordsService } from "./records/records.service";
import { RecordKinds } from "./records/kinds";
import { DesignService } from "./design/design.service";
import { DesignController } from "./design/design.controller";
import { DesignEmailsController } from "./design/emails.controller";
import { DesignDocumentsController } from "./design/documents.controller";
import { AutomationsController, MailAutomationService } from "./design/automations";
import { DesignJob } from "./design/design.job";
import { MailDataService } from "./design/mail-data";
import { PresenceService } from "./people/presence.service";
import { ConsoleWelcomeController } from "./welcome/welcome.controller";
import { WelcomeService } from "./welcome/welcome.service";
import { ConsoleTeamStatusController, PresenceController, TeamStatusController } from "./people/team.controller";
import { ProfileController } from "./people/profile.controller";
import { AccessController, ConsoleAccessController, MyAccessController } from "./access/access.controller";
import { AccessService } from "./access/access.service";
import { AccessViews } from "./access/access.views";
import { CompanyController } from "./company/company.controller";
import { CompanyService } from "./company/company.service";
import { ConsoleCompanyController } from "./company/console-company.controller";
import { UsageInterceptor } from "./company/usage.interceptor";

import { PlanCatalogueService } from "./site/plan-catalogue.service";
import { MasterPlansService } from "./masterconsole/plans.service";
import { SiteService } from "./site/site.service";
import { EnquiryService } from "./site/enquiries";
import { PublicSiteController } from "./site/public-site.controller";
import { ConsoleSiteController } from "./site/console-site.controller";
import { BidCostingController } from "./costing/costing.controller";
import { CostingService } from "./costing/costing.service";
import { VendorPricingController } from "./costing/vendor-pricing.controller";
import { ConsoleWorkController } from "./work/work.console";
import { WorkController } from "./work/work.controller";
import { WorkJobs } from "./work/work.jobs";
import { WorkService } from "./work/work.service";
import { ContributionController } from "./productivity/contribution.controller";
import { DelaysController } from "./productivity/delays.controller";
import { AppraisalsController } from "./productivity/appraisals.controller";
import { PerfAlertsController } from "./productivity/alerts.controller";
import { PerfHistoryController } from "./productivity/history.controller";
import { ProductivityJobs } from "./productivity/perf.jobs";
import { ConsoleProductivityController } from "./productivity/productivity.console";
import { ProductivityController } from "./productivity/productivity.controller";
import { ProductivityService } from "./productivity/productivity.service";
import { ProcessConfigController, ProcessController } from "./process/process.controller";
import { ProcessJobs } from "./process/process.jobs";
import { ProcessService } from "./process/process.service";
import { TermsController } from "./terms/terms.controller";
import { ConsoleFeedbackController, FeedbackController, FeedbackDeskController } from "./feedback/controllers";
import { FeedbackInsights } from "./feedback/insights.service";
import { FeedbackJobs } from "./feedback/feedback.jobs";
import { FeedbackNews } from "./feedback/news.service";
import { FeedbackService } from "./feedback/feedback.service";
import { FeedbackSettingsService } from "./feedback/settings.service";
import { TermsEngine } from "./terms/engine.service";
import { TermsExceptions } from "./terms/exceptions.service";
import { TermsLibraryService } from "./terms/library.service";

import { ExternalAccounts } from "./external/accounts.service";
import { ExternalAdminController } from "./external/admin.controller";
import { ExternalAdmin } from "./external/admin.service";
import { ExternalAuth } from "./external/auth.service";
import { ClientWorkspaceController } from "./external/client.controller";
import { ClientPortal } from "./external/client.service";
import { ExternalGuard } from "./external/external.guard";
import { ExternalMessages } from "./external/messages.service";
import { ExternalNews } from "./external/news.service";
import { ExternalPortalController } from "./external/portal.controller";
import { ReleaseService } from "./external/release.service";
import { SourcingService } from "./external/sourcing.service";
import { VendorWorkspaceController } from "./external/vendor.controller";
import { VendorPortal } from "./external/vendor.service";
import { ClientResponses } from "./portal/client-response";

@Module({
  controllers: [
    ExternalAdminController, ClientWorkspaceController, VendorWorkspaceController, ExternalPortalController,
    AccessController, MyAccessController, ConsoleAccessController, ImportsController,
    TemplatesController, PublicDocsController, TermsController, MailerController, ReportsController, PublicReportsController, FollowUpsController, FollowUpCenterController, ConversationsController, StudioController, PortalController, PublicPortalController, ChangeOrdersController, ContractsController, SystemController, ConsoleStorageController, WorkflowsController,
    AuthController, AccountController, SampGuardSsoController, SampGuardEventsController, ConsoleSampGuardController, ConsoleRegistrationsController, InvitationsController, ConsoleController, ConsoleExtrasController, OrganisationController, CompaniesController, ContactsController, RecipientsController, ClientsController, ClientDocumentsController, RfqsController, Bid360Controller, BidsController, DashboardController, MetaController, HealthController,
    NotificationsController, FilesController, SupportController, ConsoleSupportController, ChatController, SmtpController,
    IntegrationHubController, InboundApiController, IntegrationsController, ProjectsController, WebhooksController, OnboardingController, PublicOnboardingController, HubController, HubConnectionsController, OnboardingHooksController,
    ProcurementController, VendorPortalController, QuotePortalController, QuoteSpaceController, RateCardsController, MasterConsoleController, MasterLaunchController, MasterController, CatalogueController, ConsoleCatalogueController, BidFormController, FxController, OAuthCallbackController, InboxController, EscalationController, BackupController, InsightsController,
    CalculatorController, QuickNotesController, CapturesController, PublicCapturesController, ConsoleCapturesController, ProcessConfigController, ProcessController, PublicSiteController, ConsoleSiteController, ControlController, CustomFieldsController, BidCostingController, VendorPricingController,
    MailController, MailEventsController, ConsoleEmailController,
    OpsController, CommercialController, InsightController,
    SubscriptionController, ConsoleSubscriptionsController,
    TatController, BidDeskController, VendorDeskController, ProjectDeskController, BiController, PerformanceController, PartnersController, Profile360Controller, LogosController, CompanyLogoController,
    RecordsController, WorkController, ConsoleWorkController, ContributionController, DelaysController, ProductivityController, PerfAlertsController, PerfHistoryController, AppraisalsController, ConsoleProductivityController, CompanyController, ConsoleCompanyController,
    SampConnectController, SampConnectOpenController, ConsoleSampConnectController,
    DesignEmailsController, DesignDocumentsController, AutomationsController, DesignController,
    FeedbackController, FeedbackDeskController, ConsoleFeedbackController,
    ConsoleWelcomeController, PresenceController, TeamStatusController, ConsoleTeamStatusController, ProfileController,
  ],
  providers: [
    ExternalGuard, ExternalAuth, ExternalAccounts, ExternalNews, ExternalMessages, ExternalAdmin, ClientPortal, VendorPortal, ReleaseService, SourcingService, ClientResponses, QuoteSpaceController,
    SiteService, EnquiryService,
    FeedbackSettingsService, FeedbackNews, FeedbackService, FeedbackInsights, FeedbackJobs,
    TermsEngine, TermsExceptions, TermsLibraryService,
    SegmentRatesService, MasterService, CatalogueService, BidPricingService, CostingService, MailPolicyService, MailEventsService, FxService, EscalationService, BackupService, OAuthService, InboxService, DocumentsService, ReportsService, FollowUpCenterController, ConversationsService, PlansService, FollowUpMailService, FollowUpsService, PortalService, ContractJobs, ArchiveService, WorkflowService,
    PrismaService, QuotesService, VendorSideService, QuoteBoard, NotesService, NotesJob, CapturesService, CapturesJob, Bid360Service, ProcessService, ProcessJobs, AuditService, ControlStore, CatalogService, ControlService, CustomFieldsService, AuthService, ConsoleSetupService, AccountService, FreeSignupService, ActivationService, SystemMailer, SampGuardService, IdentityService, EventsService, NotifyService, FilesService, SmtpService, IntegrationsService, RfqIntakeService, IntegrationJobs, InboundApiService, PeersService, ChatDirectoryService, CompaniesService, ContactsService, RecipientsService, ClientIntakeService, ClientsAdapter, VendorsAdapter, BidsAdapter, MasterAdapter, ImportsService, HubService, HooksService, OnboardingService, ProcurementService, ProcurementController, RateCardService,
    AccessService, AccessViews, PeopleService, OrganisationLifecycle, OwnershipService, OpsQuery, OpsJobs, RfqService,
    SubscriptionAccess, SubscriptionService,
    RecordKinds, RecordsService, WorkService, WorkJobs, ProductivityService, ProductivityJobs, CompanyService, CompanyController,
    TatService, BiFacts, BiService, VendorDeskService, VendorDeskController, RankingJob, ProjectSyncService, SampConnectService, SampConnectOpenService, PartnersService, PartnersJob, Profile360Facts, Profile360Service, PapersService, Activity360, Alerts360, Portfolio360, Report360,
    HubFacts, HubPages, MoneyService, OwnersService, RankingService, PerformanceNews, PerformanceJobs, SendersService, SendersPage, LogosService,
    DesignService, MailDataService, MailAutomationService, DesignJob, PresenceService, WelcomeService,
    // The Console controllers again, so that the Master Console reads exactly what the Console pages show
    MasterConsoleGuard, MasterConsoleService, MasterDesk, MasterLaunchService, MasterEmailService, MasterTrialService, MasterOidcService, MasterPlansService, PlanCatalogueService,
    ConsoleExtrasController, ConsoleCompanyController, ConsoleFeedbackController, ControlController, ConsoleCatalogueController, ConsoleWorkController, ConsoleTeamStatusController, ConsoleProductivityController, ConsoleCapturesController, BackupController, ConsoleStorageController, ConsoleEmailController, ConsoleSampGuardController, ConsoleSampConnectController, ConsoleWelcomeController,
    ConsoleController, ConsoleAccessController, ConsoleSubscriptionsController, ConsoleRegistrationsController, ConsoleSiteController,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: OwnershipGuard },
    { provide: APP_INTERCEPTOR, useClass: ControlInterceptor },
    { provide: APP_INTERCEPTOR, useClass: UsageInterceptor },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
