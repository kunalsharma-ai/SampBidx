"use client";
import { useMemo } from "react";
import { Camera, Activity, Award, BadgeCheck, BadgePercent, Bell, BellRing, BookUser, BriefcaseBusiness, Building, Building2, CalendarClock, ChartColumn, ChartNoAxesCombined, ChartPie, CirclePlus, CircleUserRound, Clock4, ContactRound, Database, FileChartColumn, FileInput, FileStack, FileText, Gauge, Gem, Globe2, Handshake, Inbox, KeyRound, LayoutDashboard, LayoutTemplate, ListChecks, ListOrdered, MessageSquareHeart, MessagesSquare, NotebookPen, Palette, PanelsTopLeft, Plug, Radar, Radio, Scale, ScrollText, Send, Settings2, SlidersHorizontal, Store, Table2, TrendingUp, Trophy, UserCheck, UserPlus, Users, UsersRound, Wallet, WandSparkles, Waypoints, type LucideIcon } from "lucide-react";
import { stricter, type AccessAction, type ControlState } from "@sampbidx/core";
import { canDo, canUse } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import type { MenuKey as MainKey } from "@/lib/i18n-menu";
import type { ProductivityMenuKey } from "@/lib/i18n-productivity";
import type { WorkMenuKey } from "@/lib/i18n-work";
import type { FeedbackMenuKey } from "@/lib/i18n-feedback";
import type { GuideMenuKey } from "@/lib/i18n-guide";
import type { NotesMenuKey } from "@/lib/i18n-notes";
import type { CaptureMenuKey } from "@/lib/i18n-capture";
import type { QuotesMenuKey } from "@/lib/i18n-quotes";
import type { GroupMenuKey } from "@/lib/i18n-groups";
import type { ExternalMenuKey } from "@/lib/i18n-external";
import { APP } from "@/lib/routing";
import type { Me } from "@/lib/types";

export type MenuKey = MainKey | WorkMenuKey | ProductivityMenuKey | FeedbackMenuKey | GuideMenuKey | NotesMenuKey | CaptureMenuKey | QuotesMenuKey | ExternalMenuKey | GroupMenuKey;

/**
 * The menu of the application: eight sections, one per subject (Kunal, Dec 27 2026). Everything about clients is in Clients and
 * everything about vendors in Vendors, analytics and workspaces included. A new feature becomes a page behind an entry of its
 * subject (shown as a row of links above the page) or an entry, never a section of its own. docs/NAVIGATION.md has the full map.
 */
interface PageDef {
  path: string;
  label: MenuKey;
  memberLabel?: MenuKey;
  /** Any one of these opens it */
  feature?: string | string[];
  /** Every one of these is needed as well */
  needs?: string[];
  /** Needs more than looking */
  edit?: boolean;
  /** Needs this single action, such as "create" */
  does?: AccessAction;
  superOnly?: boolean;
  /** Not for Members, who see only themselves */
  team?: boolean;
  /** Other addresses that belong here. "x/*" means only what lies below x. */
  also?: string[];
  /** Pages below this address keep the row of related pages */
  deep?: boolean;
}
interface EntryDef { key: MenuKey; memberKey?: MenuKey; icon: LucideIcon; badge?: "clients" | "vendors"; /** Rank in the quick bar of a phone; the first four a person may open are shown */ quick?: number; pages: PageDef[] }
interface SectionDef { key: MenuKey; icon: LucideIcon; tone: [string, string]; /** The section has a start page of its own, opened by its name */ home?: Omit<PageDef, "label">; entries: EntryDef[] }

const one = (key: MenuKey, icon: LucideIcon, path: string, feature?: string | string[], more: Partial<PageDef> & { quick?: number } = {}): EntryDef => {
  const { quick, ...page } = more;
  return { key, icon, quick, memberKey: page.memberLabel, pages: [{ path, label: key, feature, ...page }] };
};
const REQUESTS = ["bids", "rfqs"];
const STUDIO = "design_studio";
const GUIDE = "process_guide";
const NOTES = "quick_notes";
const CONNECTED = ["sampforce", "samptrek", "sampconnect", "client_onboarding", "vendor_onboarding"];

export const MENU: SectionDef[] = [
  { key: "menu.overview", icon: LayoutDashboard, tone: ["#a5a1ff", "#5b8cff"], entries: [
    one("menu.home", LayoutDashboard, "", "dashboard", { quick: 1 }),
    { key: "menu.activities", icon: ListChecks, pages: [
      { path: "/tasks", label: "menu.tasks", feature: "rfqs" },
      { path: "/activities", label: "menu.recent", feature: "dashboard" },
    ] },
    { key: "menu.messages", icon: MessagesSquare, pages: [
      { path: "/email", label: "menu.email", feature: "smtp", deep: true, also: ["/settings/smtp"] },
      { path: "/settings/inbox", label: "menu.inbox", feature: "mail_inbox", needs: ["smtp"], superOnly: true },
      { path: "/chat-directory", label: "menu.chatDirectory", feature: "sampconnect", also: ["/chat"] },
    ] },
    one("menu.notifications", Bell, "/notifications", "notifications"),
    { key: "menu.notes", icon: NotebookPen, pages: [
      { path: "/notes", label: "menu.ntAll", feature: NOTES, also: ["/notes/*"] },
      { path: "/notes/shared", label: "menu.ntShared", feature: NOTES },
      { path: "/notes/reminders", label: "menu.ntReminders", feature: NOTES },
      { path: "/notes/bin", label: "menu.ntBin", feature: NOTES },
    ] },
    one("menu.captures", Camera, "/captures", "capture", { also: ["/captures/*"] }),
    { key: "menu.myProfile", icon: CircleUserRound, pages: [
      { path: "/profile", label: "menu.myProfile" },
      { path: "/access/mine", label: "menu.myAccess" },
    ] },
    { key: "menu.guide", icon: Waypoints, pages: [
      { path: "/guide", label: "menu.gdOrganisation", feature: GUIDE },
      { path: "/guide/start", label: "menu.gdStart", feature: GUIDE },
      { path: "/guide/how", label: "menu.gdHow", feature: GUIDE },
      { path: "/guide/workflow", label: "menu.gdWorkflow", feature: GUIDE },
      { path: "/guide/bids", label: "menu.gdFollow", feature: GUIDE, needs: ["rfqs"], deep: true },
      { path: "/guide/work", label: "menu.gdWork", feature: GUIDE, needs: ["rfqs"] },
      { path: "/guide/journey", label: "menu.gdJourney", feature: GUIDE },
      { path: "/guide/people", label: "menu.gdPeople", feature: GUIDE },
      { path: "/guide/roles", label: "menu.gdRoles", feature: GUIDE },
      { path: "/guide/coordination", label: "menu.gdCoordination", feature: GUIDE },
      { path: "/guide/analytics", label: "menu.gdAnalytics", feature: "process_analytics", needs: ["rfqs"] },
    ] },
    { key: "menu.help", icon: MessageSquareHeart, pages: [
      { path: "/support", label: "menu.support" },
      { path: "/feedback", label: "menu.feedback", feature: "feedback" },
      { path: "/feedback/mine", label: "menu.fbMine", feature: "feedback", also: ["/feedback/*"] },
      { path: "/feedback/desk", label: "menu.fbDesk", feature: "feedback_manage", deep: true, needs: ["feedback"] },
    ] },
  ] },
  { key: "menu.bidding", icon: FileText, tone: ["#ffb066", "#fb8a3c"], entries: [
    one("menu.bidDashboard", Radar, "/dashboards/bids", "bid_dashboard", { quick: 2 }),
    one("menu.allBids", FileStack, "/bids", REQUESTS, { memberLabel: "menu.myBids", also: ["/rfqs"], quick: 5 }),
    one("menu.newBid", CirclePlus, "/bids/new", "bids", { does: "create", also: ["/rfqs/new"] }),
    one("menu.rfqs", FileInput, "/bids/requests", "rfqs"),
    one("menu.assignment", UserCheck, "/workload", "workload"),
    one("menu.approvals", BadgeCheck, "/approvals", "approvals"),
    one("menu.rateCards", Table2, "/rate-cards", "rate_cards"),
    { key: "menu.submission", icon: Send, pages: [
      { path: "/submissions", label: "menu.submissions", feature: "submissions" },
      { path: "/schedule", label: "menu.scheduled", feature: "scheduling" },
    ] },
    { key: "menu.followUpCenter", icon: BellRing, quick: 6, pages: [
      { path: "/follow-up-center", label: "menu.followUpCenter", feature: "follow_ups", deep: true },
      { path: "/follow-up-tasks", label: "menu.clientFollowUps", feature: "follow_up_tasks" },
      { path: "/follow-ups", label: "menu.followUpMails", feature: "follow_ups" },
    ] },
    { key: "menu.pmDashboard", icon: BriefcaseBusiness, pages: [
      { path: "/dashboards/projects", label: "menu.projectStatus", feature: "pm_dashboard" },
      { path: "/projects", label: "menu.wonBids", feature: "samptrek" },
      { path: "/analytics/projects", label: "menu.anProjects", feature: "bi_projects" },
    ] },
  ] },
  { key: "menu.clients", icon: Building2, tone: ["#38d6f5", "#3b82f6"], entries: [
    one("menu.clientDashboard", Gauge, "/dashboards/clients", "clients", { quick: 3 }),
    { key: "menu.clientList", icon: ContactRound, pages: [
      { path: "/clients", label: "menu.allClients", feature: "clients" },
      { path: "/clients/contacts", label: "menu.clientContacts", feature: "client_contacts", needs: ["clients"] },
    ] },
    { key: "menu.clientAdd", icon: UserPlus, badge: "clients", pages: [
      { path: "/clients/new", label: "menu.clientNew", feature: "clients", does: "create" },
      { path: "/clients/import", label: "menu.clientImport", feature: "client_import", edit: true, needs: ["clients"], deep: true },
      { path: "/onboarding/clients", label: "menu.clientOnboarding", feature: "client_onboarding", deep: true, also: ["/onboarding/new-client", "/onboarding/settings"] },
    ] },
    { key: "menu.exClients", icon: Globe2, pages: [
      { path: "/external/clients", label: "menu.exClients", feature: "client_workspaces", also: ["/external/clients/*"] },
      { path: "/external/releases", label: "menu.exReleases", feature: "external_release" },
    ] },
    { key: "menu.clientIntel", icon: Award, pages: [
      { path: "/clients/intelligence", label: "menu.clientIntel", feature: "client_intelligence", needs: ["clients"] },
      { path: "/analytics/clients", label: "menu.anClients", feature: "bi_clients" },
      { path: "/clients/rules", label: "menu.classRules", feature: "partner_rules", needs: ["clients", "client_intelligence"] },
    ] },
    one("menu.contracts", ScrollText, "/contracts", "contracts"),
  ] },
  { key: "menu.vendors", icon: Store, tone: ["#34d399", "#0d9488"], entries: [
    one("menu.vendorDashboard", Gauge, "/dashboards/vendors", "vendor_dashboard", { quick: 4, also: ["/dashboards/vendors/*"] }),
    one("menu.vendorDirectory", BookUser, "/vendors", "vendors"),
    { key: "menu.vendorAdd", icon: UserPlus, badge: "vendors", pages: [
      { path: "/vendors/add", label: "menu.vendorNew", feature: "vendors", does: "create", needs: ["vendor_dashboard"] },
      { path: "/vendors/import", label: "menu.vendorImport", feature: "vendor_import", edit: true, needs: ["vendors"], deep: true },
      { path: "/onboarding/vendors", label: "menu.vendorOnboarding", feature: "vendor_onboarding", deep: true, also: ["/onboarding/new-vendor"] },
    ] },
    { key: "menu.vendorRfqs", icon: Inbox, pages: [
      { path: "/vendors/requests", label: "menu.requests", feature: "procurement", also: ["/procurement"] },
      { path: "/vendors/orders", label: "menu.orders", feature: "procurement" },
    ] },
    { key: "menu.vendorQuotes", icon: Scale, pages: [
      { path: "/vendors/quotations", label: "menu.vqAll", feature: "vendor_pricing", also: ["/vendors/quotations/*"] },
      { path: "/vendors/compare", label: "menu.compare", feature: "procurement", needs: ["vendor_dashboard", "view_costs"] },
      { path: "/vendors/rates", label: "menu.rateHistory", feature: "vendor_rate_history", also: ["/vendor-rates"] },
    ] },
    one("menu.exVendors", Globe2, "/external/vendors", "vendor_workspaces", { also: ["/external/vendors/*"] }),
    { key: "menu.vendorPerformance", icon: Award, pages: [
      { path: "/vendors/intelligence", label: "menu.vendorIntel", feature: "vendor_performance", needs: ["vendors"] },
      { path: "/vendors/performance", label: "menu.performance", feature: "procurement", needs: ["vendor_dashboard", "vendors"] },
      { path: "/analytics/vendors", label: "menu.anVendors", feature: "bi_vendors" },
      { path: "/vendors/evaluations", label: "menu.evaluations", feature: "vendor_performance", needs: ["vendors"] },
      { path: "/vendors/rules", label: "menu.scoreRules", feature: "partner_rules", needs: ["vendors", "vendor_performance"] },
      { path: "/vendors/ranking", label: "menu.ranking", feature: "vendors", needs: ["vendor_dashboard"] },
    ] },
  ] },
  { key: "menu.teamwork", icon: UsersRound, tone: ["#fde047", "#eab308"], entries: [
    one("menu.teamStatus", Radio, "/team-status", "team_status", { also: ["/profile/*"] }),
    { key: "menu.workStatus", memberKey: "menu.myWork", icon: Activity, pages: [
      { path: "/work", label: "menu.wkLive", memberLabel: "menu.myWork", feature: "work_status" },
      { path: "/work/employees", label: "menu.wkPeople", feature: "work_status", team: true, also: ["/work/people"] },
      { path: "/work/details", label: "menu.wkDetails", feature: "work_status" },
      { path: "/work/timeline", label: "menu.wkTimeline", feature: "work_status" },
      { path: "/work/compare", label: "menu.wkCompare", feature: "work_status", team: true },
      { path: "/work/reports", label: "menu.wkReports", feature: "work_status" },
      { path: "/work/targets", label: "menu.wkTargets", feature: "work_status" },
      { path: "/work/leave", label: "menu.wkLeave", feature: "work_status" },
      { path: "/work/alerts", label: "menu.wkAlerts", feature: "work_status" },
    ] },
    { key: "menu.productivity", memberKey: "menu.myPerformance", icon: TrendingUp, pages: [
      { path: "/productivity", label: "menu.pfOverview", memberLabel: "menu.myPerformance", feature: "emp_perf", also: ["/productivity/people/*"] },
      { path: "/team", label: "menu.team", feature: "team_performance" },
      { path: "/analytics/employees", label: "menu.anEmployees", feature: "bi_people" },
      { path: "/productivity/compare", label: "menu.pfCompare", feature: "emp_compare", team: true },
      { path: "/productivity/reports", label: "menu.pfReports", feature: "emp_reports", team: true },
      { path: "/productivity/alerts", label: "menu.pfAlerts", feature: "emp_alerts" },
      { path: "/productivity/delays", label: "menu.pfDelays", feature: "emp_perf" },
      { path: "/productivity/appraisals", label: "menu.pfAppraisals", feature: "emp_appraisals", deep: true },
      { path: "/productivity/history", label: "menu.pfHistory", feature: "emp_history", deep: true },
    ] },
    { key: "menu.hub", icon: Gem, pages: [
      { path: "/performance", label: "menu.hbOverview", feature: "rp" },
      { path: "/performance/me", label: "menu.hbMine", feature: "rp" },
      { path: "/performance/people", label: "menu.hbPeople", feature: "rp_people", deep: true },
      { path: "/performance/reports", label: "menu.hbReports", feature: "rp" },
    ] },
    { key: "menu.hbOwners", icon: Handshake, pages: [
      { path: "/performance/directory", label: "menu.hbDirectory", feature: "rp_owners" },
      { path: "/performance/ownership", label: "menu.hbOwnership", feature: "rp_ownership" },
      { path: "/performance/sampforce", label: "menu.hbSampforce", feature: "rp" },
    ] },
    { key: "menu.hbMoney", icon: BadgePercent, pages: [
      { path: "/performance/revenue", label: "menu.hbRevenue", feature: "rp_revenue" },
      { path: "/performance/commissions", label: "menu.hbCommission", feature: "rp" },
      { path: "/performance/incentives", label: "menu.hbIncentives", feature: "rp" },
    ] },
    { key: "menu.hbGoals", icon: Trophy, pages: [
      { path: "/performance/targets", label: "menu.hbTargets", feature: "rp" },
      { path: "/performance/leaderboard", label: "menu.hbBoard", feature: "rp" },
      { path: "/performance/champions", label: "menu.hbChampions", feature: "rp" },
      { path: "/performance/settings", label: "menu.hbRules", feature: "rp_ranking" },
    ] },
  ] },
  { key: "menu.analytics", icon: ChartNoAxesCombined, tone: ["#e58bff", "#8b5cf6"], entries: [
    one("menu.anExecutive", ChartPie, "/analytics", "bi_overview"),
    { key: "menu.anOutcome", icon: ChartColumn, pages: [
      { path: "/analytics/bids", label: "menu.anBids", feature: "bi_bids" },
      { path: "/analytics/won-lost", label: "menu.anWonLost", feature: "lost_analysis" },
    ] },
    { key: "menu.anMoney", icon: Wallet, pages: [
      { path: "/analytics/revenue", label: "menu.anRevenue", feature: "bi_revenue" },
      { path: "/analytics/costing", label: "menu.anCosting", feature: "bi_costing" },
    ] },
    one("menu.anEfficiency", Clock4, "/analytics/efficiency", "bi_tat"),
    one("menu.anReports", FileChartColumn, "/analytics/reports", "reports"),
  ] },
  { key: "menu.studio", icon: WandSparkles, tone: ["#ff8095", "#ff9f43"], home: { path: "/studio", feature: STUDIO }, entries: [
    { key: "menu.stEmails", icon: LayoutTemplate, pages: [
      { path: "/studio/emails", label: "menu.stLibrary", feature: STUDIO },
      { path: "/studio/editor", label: "menu.stEditor", feature: STUDIO },
      { path: "/templates", label: "menu.stText", feature: "templates" },
      { path: "/studio/automatic-emails", label: "menu.stAutomatic", feature: STUDIO, superOnly: true },
    ] },
    { key: "menu.stDocuments", icon: FileStack, pages: [
      { path: "/studio/documents", label: "menu.stPapers", feature: STUDIO },
      { path: "/terms", label: "menu.terms", feature: "terms" },
    ] },
    { key: "menu.stLook", icon: Palette, pages: [
      { path: "/studio/themes", label: "menu.stThemes", feature: STUDIO },
      { path: "/studio/customizer", label: "menu.stCustomizer", feature: STUDIO },
      { path: "/studio/festivals", label: "menu.stFestivals", feature: STUDIO },
      { path: "/studio/effects", label: "menu.stEffects", feature: STUDIO },
    ] },
    { key: "menu.stBranding", icon: BadgeCheck, pages: [
      { path: "/branding", label: "menu.branding", feature: "branding" },
      { path: "/studio/branding", label: "menu.stParts", feature: STUDIO },
      { path: "/studio/rules", label: "menu.stRules", feature: STUDIO, superOnly: true },
    ] },
    { key: "menu.stPlan", icon: CalendarClock, pages: [
      { path: "/studio/schedule", label: "menu.stSchedule", feature: STUDIO },
      { path: "/studio/history", label: "menu.stHistory", feature: STUDIO },
    ] },
  ] },
  { key: "menu.admin", icon: Settings2, tone: ["#bbe35a", "#65a30d"], entries: [
    { key: "menu.company", icon: Building, pages: [
      { path: "/company", label: "menu.coOverview", feature: "company_setup" },
      { path: "/company/setup", label: "menu.coSetup", feature: "company_setup", does: "configure" },
      { path: "/company/profile", label: "menu.coProfile", feature: "company_setup" },
      { path: "/company/plan", label: "menu.coPlan", feature: "company_setup" },
      { path: "/company/features", label: "menu.coFeatures", feature: "company_setup" },
      { path: "/company/usage", label: "menu.coUsage", feature: "company_setup" },
      { path: "/company/people", label: "menu.coPeople", feature: "company_setup" },
      { path: "/company/regional", label: "menu.coRegional", feature: "company_setup" },
      { path: "/company/preferences", label: "menu.coPreferences", feature: "company_setup" },
      { path: "/company/notices", label: "menu.coNotices", feature: "company_setup" },
      { path: "/company/history", label: "menu.coHistory", feature: "company_setup", does: "configure" },
    ] },
    { key: "menu.users", icon: Users, pages: [
      { path: "/people/overview", label: "menu.usOverview", feature: "users" },
      { path: "/people", label: "menu.usAll", feature: "users" },
      { path: "/people/super-admins", label: "menu.usSupers", feature: "users", superOnly: true },
      { path: "/people/admins", label: "menu.usAdmins", feature: "users" },
      { path: "/people/members", label: "menu.usMembers", feature: "users" },
      { path: "/people/suspended", label: "menu.usSuspended", feature: "users" },
      { path: "/teams", label: "menu.teams", feature: "users" },
      { path: "/invitations", label: "menu.codes", feature: "users" },
    ] },
    { key: "menu.roles", icon: KeyRound, pages: [
      { path: "/access", label: "menu.roTemplates", feature: "users" },
      { path: "/access/modules", label: "menu.roModules", feature: "users" },
      { path: "/access/restrictions", label: "menu.roRestrict", feature: "users" },
      { path: "/access/requests", label: "menu.roRequests", feature: "users", does: "manage" },
      { path: "/access/sign-ins", label: "menu.roSignIns", feature: "users" },
      { path: "/access/history", label: "menu.roHistory", feature: "users" },
    ] },
    { key: "menu.masterData", icon: ListOrdered, pages: [
      { path: "/master-data", label: "menu.masterData", feature: ["master_data", "bids", "rfqs", "clients"], also: ["/industries", "/catalog"] },
      { path: "/master-data/import", label: "menu.import", feature: "master_import", edit: true, deep: true, also: ["/import"] },
    ] },
    { key: "menu.rules", icon: SlidersHorizontal, pages: [
      { path: "/settings/bidding", label: "menu.biddingRules", superOnly: true },
      { path: "/dashboards/tat", label: "menu.tat", feature: "tat" },
      { path: "/settings/currency", label: "menu.currency", feature: "currency_rates", superOnly: true },
      { path: "/settings/escalations", label: "menu.escalations", feature: "notifications", superOnly: true },
      { path: "/workflows", label: "menu.workflows", feature: "workflows" },
      { path: "/guide/settings", label: "menu.gdSettings", feature: "process_config" },
    ] },
    one("menu.external", PanelsTopLeft, "/external", ["client_workspaces", "vendor_workspaces"]),
    { key: "menu.integrations", icon: Plug, pages: [
      { path: "/integrations", label: "menu.inOverview", feature: CONNECTED },
      { path: "/integrations/apps", label: "menu.inApps", feature: CONNECTED },
      { path: "/integrations/sampforce", label: "menu.inForce", feature: "sampforce" },
      { path: "/integrations/samptrek", label: "menu.inTrek", feature: "samptrek" },
      { path: "/integrations/sampconnect", label: "menu.inConnect", feature: "sampconnect" },
      { path: "/integrations/client-form", label: "menu.inClientForm", feature: "client_onboarding" },
      { path: "/integrations/vendor-form", label: "menu.inVendorForm", feature: "vendor_onboarding" },
      { path: "/integrations/data", label: "menu.inData", feature: CONNECTED },
      { path: "/integrations/api", label: "menu.inApi", feature: "api_access", superOnly: true },
      { path: "/integrations/logs", label: "menu.inLogs", feature: CONNECTED },
    ] },
    { key: "menu.audit", icon: Database, pages: [
      { path: "/activity", label: "menu.activityLog", feature: "audit" },
      { path: "/system/archive", label: "menu.archive", feature: "log_archive" },
      { path: "/system/storage", label: "menu.storage", feature: "storage" },
    ] },
  ] },
];

export type State = "active" | "locked" | "hidden";
export interface MenuPage extends PageDef { href: string; text: string; state: State; reason?: string; /** Closed by the Console Admin, so asking for access does not help */ platform?: boolean; readOnly?: boolean }
export interface MenuEntry { key: MenuKey; icon: LucideIcon; text: string; href: string; state: State; reason?: string; badge?: "clients" | "vendors"; quick?: number; /** Only what this person can open */ pages: MenuPage[] }
export interface MenuSection { key: MenuKey; icon: LucideIcon; tone: [string, string]; text: string; /** One line that says what is in it */ hint: string; home?: MenuEntry; entries: MenuEntry[] }
export interface Place { section: MenuSection; entry: MenuEntry; page: MenuPage; /** On the page itself or on a part of it, not on a single record */ top: boolean }

const CLOSED = { locked: "Locked by the platform", off: "Switched off by the platform" };
/** What a person may do with one page. The server checks every request again. */
function access(me: Me | undefined, p: PageDef): { state: State; reason?: string; platform?: boolean } {
  if (!me) return { state: "hidden" };
  if ((p.superOnly && me.level !== "super") || (p.team && me.level === "member")) return { state: "hidden" };
  if (p.needs?.some((k) => me.access[k]?.state !== "active")) return { state: "hidden" };
  if (!p.feature) return { state: "active" };
  const keys = Array.isArray(p.feature) ? p.feature : [p.feature];
  if (keys.some((k) => me.access[k]?.state === "active" && (!p.edit || canUse(me, k, "edit")) && (!p.does || canDo(me, k, p.does)))) return { state: "active" };
  const locked = keys.map((k) => me.access[k]).find((a) => a?.state === "locked");
  // Closed by the Console Admin: nobody in the organisation can give it
  const off = keys.some((k) => me.access[k]?.reason === CLOSED.off);
  return locked ? { state: "locked", reason: locked.reason, platform: locked.reason === CLOSED.locked } : off ? { state: "hidden", reason: CLOSED.off, platform: true } : { state: "hidden" };
}

/** The Console Admin's rule for a page and its place in the menu goes before what the person may do. */
function governed(me: Me | undefined, p: PageDef, at: string[]): { state: State; reason?: string; platform?: boolean; readOnly?: boolean } {
  const own = access(me, p), v = me?.controls; if (!v) return own;
  const s = at.reduce<ControlState>((a, k) => stricter(a, v.menu[k]?.state), v.pages[p.path || "/"]?.state ?? "on");
  if (s === "off") return { state: "hidden", reason: CLOSED.off, platform: true };
  if (s === "locked" && own.state !== "hidden") return { state: "locked", reason: CLOSED.locked, platform: true };
  return s === "readonly" ? { ...own, readOnly: true } : own;
}
/** The Console Admin's own order: an entry with a place goes there, the others keep theirs. */
function arrange<T>(items: T[], place: (x: T) => number | undefined): T[] {
  const out = items.filter((x) => !place(x)); for (const x of items.filter((y) => place(y)).sort((a, b) => place(a)! - place(b)!)) out.splice(Math.min(out.length, place(x)! - 1), 0, x); return out;
}

/** How well an address fits, longest match first; -1 when it does not. */
function fit(pathname: string, p: PageDef) {
  let best = -1;
  for (const raw of [p.path, ...(p.also ?? [])]) {
    const below = raw.endsWith("/*"); const at = APP + (below ? raw.slice(0, -2) : raw);
    if ((!below && pathname === at) || (at !== APP && pathname.startsWith(`${at}/`))) best = Math.max(best, at.length * 2 + (below ? 1 : 0));
  }
  return best;
}

export function buildMenu(me: Me | undefined, t: (k: string) => string) {
  const v = me?.controls; const name = (key: MenuKey, member?: MenuKey) => v?.menu[key]?.label ?? t(me?.level === "member" && member ? member : key);
  const start = (s: SectionDef): MenuEntry | undefined => {
    if (!s.home) return undefined; const a = governed(me, { ...s.home, label: s.key }, [s.key]); const page: MenuPage = { ...s.home, label: s.key, href: APP + s.home.path, text: v?.pages[s.home.path]?.label ?? name(s.key), ...a };
    return { key: s.key, icon: s.icon, text: page.text, href: page.href, state: a.state, reason: a.reason, pages: [page] };
  };
  const all: MenuSection[] = arrange(MENU, (s) => v?.menu[s.key]?.order).map((s) => ({
    key: s.key, icon: s.icon, tone: s.tone, text: name(s.key), hint: t(`${s.key}.hint`), home: start(s),
    entries: arrange(s.entries, (e) => v?.menu[e.key]?.order).map((e) => {
      const pages: MenuPage[] = arrange(e.pages, (p) => v?.pages[p.path || "/"]?.order).map((p) => ({ ...p, href: APP + p.path, text: v?.pages[p.path || "/"]?.label ?? (p.label === e.key ? name(p.label, p.memberLabel) : t(me?.level === "member" && p.memberLabel ? p.memberLabel : p.label)), ...governed(me, p, [s.key, e.key]) }));
      const first = pages.find((p) => p.state === "active") ?? pages.find((p) => p.state === "locked") ?? pages[0];
      return { key: e.key, icon: e.icon, badge: e.badge, quick: e.quick, text: name(e.key, e.memberKey), href: first.href, state: first.state, reason: first.reason, pages };
    }),
  }));
  const sections = all.map((s) => ({ ...s, entries: s.entries.filter((e) => e.state !== "hidden").map((e) => ({ ...e, pages: e.pages.filter((p) => p.state === "active") })) })).filter((s) => s.entries.length);
  /** Where an address belongs, also when this person may not open it. */
  const locate = (pathname: string): Place | null => {
    let hit: Place | null = null, best = -1;
    for (const section of all) for (const entry of section.home ? [section.home, ...section.entries] : section.entries) for (const page of entry.pages) {
      const n = fit(pathname, page);
      if (n > best) { best = n; hit = { section, entry: { ...entry, pages: entry.pages.filter((p) => p.state === "active") }, page, top: pathname === page.href || (!!page.deep && pathname.startsWith(`${page.href}/`)) }; }
    }
    return hit;
  };
  return { sections, locate };
}

export function useMenu(me: Me | undefined) {
  const t = useT();
  return useMemo(() => buildMenu(me, t), [me, t.lang]); // eslint-disable-line react-hooks/exhaustive-deps
}
