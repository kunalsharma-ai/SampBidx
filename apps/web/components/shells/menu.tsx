"use client";
import { useMemo } from "react";
import { Activity, AlarmClock, ArchiveRestore, Award, BadgeCheck, BadgePercent, Banknote, Bell, BellRing, BookOpenCheck, BookUser, BriefcaseBusiness, Brush, Building, Building2, Calculator, CalendarClock, ChartColumn, ChartNoAxesCombined, ChartPie, ChartSpline, CirclePlus, CircleUserRound, Clock4, ContactRound, Crown, Database, FileChartColumn, FileInput, FileStack, FileText, Gauge, Gem, Gift, Globe2, GraduationCap, Handshake, History, Inbox, KeyRound, LayoutDashboard, LayoutTemplate, ListChecks, ListOrdered, MapPinned, Medal, MessageSquareHeart, MessagesSquare, Milestone, Network, NotebookPen, Palette, PanelsTopLeft, PartyPopper, Plug, Radar, Radio, Rocket, Route, Scale, ScanSearch, ScrollText, Send, Settings2, Share2, SlidersHorizontal, Sparkles, StickyNote, Store, SwatchBook, Table2, Target, Timer, TrendingUp, Trophy, UserCheck, UserPlus, Users, UsersRound, Wallet, WandSparkles, Waypoints, Workflow, type LucideIcon } from "lucide-react";
import { stricter, type AccessAction, type ControlState } from "@sampbidx/core";
import { canDo, canUse } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import type { MenuKey as MainKey } from "@/lib/i18n-menu";
import type { ProductivityMenuKey } from "@/lib/i18n-productivity";
import type { WorkMenuKey } from "@/lib/i18n-work";
import type { FeedbackMenuKey } from "@/lib/i18n-feedback";
import type { GuideMenuKey } from "@/lib/i18n-guide";
import type { NotesMenuKey } from "@/lib/i18n-notes";
import type { QuotesMenuKey } from "@/lib/i18n-quotes";
import type { ExternalMenuKey } from "@/lib/i18n-external";
import { APP } from "@/lib/routing";
import type { Me } from "@/lib/types";

export type MenuKey = MainKey | WorkMenuKey | ProductivityMenuKey | FeedbackMenuKey | GuideMenuKey | NotesMenuKey | QuotesMenuKey | ExternalMenuKey;

/**
 * The menu of the application: six sections and five more that Kunal asked for by name: Templates & Design Studio and the
 * Revenue & Performance Hub (Dec 26 2026), the Workflow & Process Guide, My Notes and External Workspace Management (Dec 27 2026). A new feature becomes an entry of one of them, or a page behind an
 * entry (shown as a row of links above the page), never a section of its own. docs/NAVIGATION.md has the full map.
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
interface EntryDef { key: MenuKey; memberKey?: MenuKey; icon: LucideIcon; badge?: "clients" | "vendors"; /** In the quick bar of a phone */ quick?: boolean; pages: PageDef[] }
interface SectionDef { key: MenuKey; icon: LucideIcon; tone: [string, string]; /** The section has a start page of its own, opened by its name */ home?: Omit<PageDef, "label">; entries: EntryDef[] }

const one = (key: MenuKey, icon: LucideIcon, path: string, feature?: string | string[], more: Partial<PageDef> & { quick?: boolean } = {}): EntryDef => {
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
    one("menu.home", LayoutDashboard, "", "dashboard", { quick: true }),
    { key: "menu.activities", icon: ListChecks, pages: [
      { path: "/tasks", label: "menu.tasks", feature: "rfqs" },
      { path: "/activities", label: "menu.recent", feature: "dashboard" },
      { path: "/access/mine", label: "menu.myAccess" },
    ] },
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
    { key: "menu.productivity", memberKey: "menu.myPerformance", icon: Award, pages: [
      { path: "/productivity", label: "menu.pfOverview", memberLabel: "menu.myPerformance", feature: "emp_perf", also: ["/productivity/people/*"] },
      { path: "/productivity/compare", label: "menu.pfCompare", feature: "emp_compare", team: true },
      { path: "/productivity/reports", label: "menu.pfReports", feature: "emp_reports", team: true },
      { path: "/productivity/alerts", label: "menu.pfAlerts", feature: "emp_alerts" },
      { path: "/productivity/delays", label: "menu.pfDelays", feature: "emp_perf" },
      { path: "/productivity/appraisals", label: "menu.pfAppraisals", feature: "emp_appraisals", deep: true },
      { path: "/productivity/history", label: "menu.pfHistory", feature: "emp_history", deep: true },
    ] },
    one("menu.myProfile", CircleUserRound, "/profile"),
    one("menu.notifications", Bell, "/notifications", "notifications"),
    { key: "menu.feedback", icon: MessageSquareHeart, pages: [
      { path: "/feedback", label: "menu.feedback", feature: "feedback" },
      { path: "/feedback/mine", label: "menu.fbMine", feature: "feedback", also: ["/feedback/*"] },
      { path: "/feedback/desk", label: "menu.fbDesk", feature: "feedback_manage", deep: true, needs: ["feedback"] },
    ] },
    { key: "menu.messages", icon: MessagesSquare, pages: [
      { path: "/email", label: "menu.email", feature: "smtp", deep: true, also: ["/settings/smtp"] },
      { path: "/settings/inbox", label: "menu.inbox", feature: "mail_inbox", needs: ["smtp"], superOnly: true },
      { path: "/chat-directory", label: "menu.chatDirectory", feature: "sampconnect", also: ["/chat"] },
      { path: "/support", label: "menu.support" },
    ] },
  ] },
  { key: "menu.guide", icon: Waypoints, tone: ["#3fe0bd", "#ffd84d"], entries: [
    one("menu.gdOrganisation", Building2, "/guide", GUIDE),
    one("menu.gdHow", BookOpenCheck, "/guide/how", GUIDE),
    one("menu.gdWorkflow", Waypoints, "/guide/workflow", GUIDE),
    one("menu.gdFollow", Route, "/guide/bids", GUIDE, { needs: ["rfqs"], deep: true }),
    one("menu.gdPeople", Network, "/guide/people", GUIDE),
    one("menu.gdRoles", UsersRound, "/guide/roles", GUIDE),
    one("menu.gdCoordination", Workflow, "/guide/coordination", GUIDE),
    one("menu.gdJourney", Milestone, "/guide/journey", GUIDE),
    one("menu.gdWork", MapPinned, "/guide/work", GUIDE, { needs: ["rfqs"] }),
    one("menu.gdAnalytics", ChartSpline, "/guide/analytics", "process_analytics", { needs: ["rfqs"] }),
    one("menu.gdStart", GraduationCap, "/guide/start", GUIDE),
    one("menu.gdSettings", Settings2, "/guide/settings", "process_config"),
  ] },
  { key: "menu.notes", icon: NotebookPen, tone: ["#fcd34d", "#fbbf24"], entries: [
    one("menu.ntAll", StickyNote, "/notes", NOTES, { also: ["/notes/*"] }),
    one("menu.ntShared", Share2, "/notes/shared", NOTES),
    one("menu.ntReminders", AlarmClock, "/notes/reminders", NOTES),
    one("menu.ntBin", ArchiveRestore, "/notes/bin", NOTES),
  ] },
  { key: "menu.dashboards", icon: PanelsTopLeft, tone: ["#38d6f5", "#3b82f6"], entries: [
    one("menu.bidDashboard", Radar, "/dashboards/bids", "bid_dashboard", { quick: true }),
    { key: "menu.clientDashboard", icon: Building2, badge: "clients", quick: true, pages: [
      { path: "/dashboards/clients", label: "menu.clientDashboard", feature: "clients", also: ["/clients"] },
      { path: "/clients/import", label: "menu.clientImport", feature: "client_import", edit: true, needs: ["clients"], deep: true },
      { path: "/onboarding/clients", label: "menu.clientOnboarding", feature: "client_onboarding", deep: true, also: ["/onboarding/new-client", "/onboarding/settings"] },
      { path: "/clients/intelligence", label: "menu.clientIntel", feature: "client_intelligence", needs: ["clients"] },
      { path: "/clients/rules", label: "menu.classRules", feature: "partner_rules", needs: ["clients", "client_intelligence"] },
      { path: "/contracts", label: "menu.contracts", feature: "contracts" },
    ] },
    one("menu.vendorDashboard", Store, "/dashboards/vendors", "vendor_dashboard", { quick: true, also: ["/dashboards/vendors/*"] }),
    { key: "menu.pmDashboard", icon: BriefcaseBusiness, pages: [
      { path: "/dashboards/projects", label: "menu.projectStatus", feature: "pm_dashboard" },
      { path: "/projects", label: "menu.wonBids", feature: "samptrek" },
    ] },
  ] },
  { key: "menu.bidding", icon: FileText, tone: ["#fbbf24", "#f97316"], entries: [
    one("menu.allBids", FileStack, "/bids", REQUESTS, { memberLabel: "menu.myBids", also: ["/rfqs"], quick: true }),
    one("menu.newBid", CirclePlus, "/bids/new", "bids", { does: "create", also: ["/rfqs/new"] }),
    one("menu.rfqs", FileInput, "/bids/requests", "rfqs"),
    { key: "menu.assignment", icon: UserCheck, pages: [
      { path: "/workload", label: "menu.workload", feature: "workload" },
      { path: "/team", label: "menu.team", feature: "team_performance" },
    ] },
    { key: "menu.costing", icon: Calculator, pages: [
      { path: "/approvals", label: "menu.approvals", feature: "approvals" },
    ] },
    one("menu.rateCards", Table2, "/rate-cards", "rate_cards"),
    { key: "menu.submission", icon: Send, pages: [
      { path: "/submissions", label: "menu.submissions", feature: "submissions" },
      { path: "/schedule", label: "menu.scheduled", feature: "scheduling" },
    ] },
    { key: "menu.followUpCenter", icon: BellRing, quick: true, pages: [
      { path: "/follow-up-center", label: "menu.followUpCenter", feature: "follow_ups", deep: true },
      { path: "/follow-up-tasks", label: "menu.clientFollowUps", feature: "follow_up_tasks" },
      { path: "/follow-ups", label: "menu.followUpMails", feature: "follow_ups" },
    ] },
  ] },
  { key: "menu.vendors", icon: Handshake, tone: ["#34d399", "#0d9488"], entries: [
    { key: "menu.vendorDirectory", icon: BookUser, pages: [
      { path: "/vendors", label: "menu.vendorDirectory", feature: "vendors" },
      { path: "/vendors/import", label: "menu.vendorImport", feature: "vendor_import", edit: true, needs: ["vendors"], deep: true },
    ] },
    { key: "menu.vendorIntel", icon: Award, pages: [
      { path: "/vendors/intelligence", label: "menu.vendorIntel", feature: "vendor_performance", needs: ["vendors"] },
      { path: "/vendors/evaluations", label: "menu.evaluations", feature: "vendor_performance", needs: ["vendors"] },
      { path: "/vendors/rules", label: "menu.scoreRules", feature: "partner_rules", needs: ["vendors", "vendor_performance"] },
    ] },
    { key: "menu.vendorAdd", icon: UserPlus, badge: "vendors", pages: [
      { path: "/vendors/add", label: "menu.vendorAdd", feature: "vendors", does: "create", needs: ["vendor_dashboard"] },
      { path: "/onboarding/vendors", label: "menu.vendorOnboarding", feature: "vendor_onboarding", deep: true, also: ["/onboarding/new-vendor"] },
    ] },
    one("menu.vendorQuotes", ScanSearch, "/vendors/quotations", "vendor_pricing", { also: ["/vendors/quotations/*"] }),
    { key: "menu.vendorRfqs", icon: Inbox, pages: [
      { path: "/vendors/requests", label: "menu.requests", feature: "procurement", also: ["/procurement"] },
      { path: "/vendors/orders", label: "menu.orders", feature: "procurement" },
    ] },
    { key: "menu.vendorCosting", icon: Scale, pages: [
      { path: "/vendors/compare", label: "menu.compare", feature: "procurement", needs: ["vendor_dashboard", "view_costs"] },
      { path: "/vendors/rates", label: "menu.rateHistory", feature: "vendor_rate_history", also: ["/vendor-rates"] },
    ] },
    { key: "menu.vendorPerformance", icon: Gauge, pages: [
      { path: "/vendors/performance", label: "menu.performance", feature: "procurement", needs: ["vendor_dashboard", "vendors"] },
      { path: "/vendors/ranking", label: "menu.ranking", feature: "vendors", needs: ["vendor_dashboard"] },
    ] },
  ] },  { key: "menu.external", icon: Globe2, tone: ["#7aa2ff", "#2dd4a7"], entries: [
    one("menu.exOverview", PanelsTopLeft, "/external", ["client_workspaces", "vendor_workspaces"]),
    one("menu.exClients", BriefcaseBusiness, "/external/clients", "client_workspaces", { also: ["/external/clients/*"] }),
    one("menu.exVendors", Store, "/external/vendors", "vendor_workspaces", { also: ["/external/vendors/*"] }),
    one("menu.exReleases", BadgeCheck, "/external/releases", "external_release"),
  ] },

  { key: "menu.analytics", icon: ChartNoAxesCombined, tone: ["#e58bff", "#8b5cf6"], entries: [
    one("menu.anExecutive", ChartPie, "/analytics", "bi_overview"),
    one("menu.anBids", ChartColumn, "/analytics/bids", "bi_bids"),
    one("menu.anWonLost", Trophy, "/analytics/won-lost", "lost_analysis"),
    one("menu.anVendors", Store, "/analytics/vendors", "bi_vendors"),
    one("menu.anCosting", Calculator, "/analytics/costing", "bi_costing"),
    one("menu.anRevenue", Wallet, "/analytics/revenue", "bi_revenue"),
    one("menu.anProjects", BriefcaseBusiness, "/analytics/projects", "bi_projects"),
    one("menu.anEfficiency", Clock4, "/analytics/efficiency", "bi_tat"),
    one("menu.anEmployees", TrendingUp, "/analytics/employees", "bi_people"),
    one("menu.anClients", Building2, "/analytics/clients", "bi_clients"),
    one("menu.anReports", FileText, "/analytics/reports", "reports"),
  ] },
  { key: "menu.hub", icon: Gem, tone: ["#5fa8ff", "#12b5a6"], entries: [
    one("menu.hbOverview", ChartSpline, "/performance", "rp"),
    one("menu.hbMine", CircleUserRound, "/performance/me", "rp"),
    one("menu.hbPeople", UsersRound, "/performance/people", "rp_people", { deep: true }),
    one("menu.hbOwnership", Handshake, "/performance/ownership", "rp_ownership"),
    one("menu.hbDirectory", ContactRound, "/performance/directory", "rp_owners"),
    one("menu.hbSampforce", Rocket, "/performance/sampforce", "rp"),
    one("menu.hbRevenue", Banknote, "/performance/revenue", "rp_revenue"),
    one("menu.hbCommission", BadgePercent, "/performance/commissions", "rp"),
    one("menu.hbIncentives", Gift, "/performance/incentives", "rp"),
    one("menu.hbTargets", Target, "/performance/targets", "rp"),
    one("menu.hbBoard", Medal, "/performance/leaderboard", "rp"),
    one("menu.hbChampions", Crown, "/performance/champions", "rp"),
    one("menu.hbReports", FileChartColumn, "/performance/reports", "rp"),
    one("menu.hbRules", ListOrdered, "/performance/settings", "rp_ranking"),
  ] },
  { key: "menu.studio", icon: WandSparkles, tone: ["#ff8095", "#ff9f43"], home: { path: "/studio", feature: STUDIO }, entries: [
    { key: "menu.stEmails", icon: LayoutTemplate, pages: [
      { path: "/studio/emails", label: "menu.stEmails", feature: STUDIO },
      { path: "/templates", label: "menu.stText", feature: "templates" },
    ] },
    one("menu.stEditor", Brush, "/studio/editor", STUDIO),
    one("menu.stThemes", SwatchBook, "/studio/themes", STUDIO),
    one("menu.stCustomizer", Palette, "/studio/customizer", STUDIO),
    one("menu.stFestivals", PartyPopper, "/studio/festivals", STUDIO),
    { key: "menu.stBranding", icon: BadgeCheck, pages: [
      { path: "/branding", label: "menu.branding", feature: "branding" },
      { path: "/studio/branding", label: "menu.stParts", feature: STUDIO },
      { path: "/studio/rules", label: "menu.stRules", feature: STUDIO, superOnly: true },
    ] },
    one("menu.stEffects", Sparkles, "/studio/effects", STUDIO),
    { key: "menu.stDocuments", icon: FileStack, pages: [
      { path: "/studio/documents", label: "menu.stDocuments", feature: STUDIO },
      { path: "/terms", label: "menu.terms", feature: "terms" },
    ] },
    { key: "menu.stSchedule", icon: CalendarClock, pages: [
      { path: "/studio/schedule", label: "menu.stSchedule", feature: STUDIO },
      { path: "/studio/automatic-emails", label: "menu.stAutomatic", feature: STUDIO, superOnly: true },
    ] },
    one("menu.stHistory", History, "/studio/history", STUDIO),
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
    one("menu.tat", Timer, "/dashboards/tat", "tat"),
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
    { key: "menu.masterData", icon: Database, pages: [
      { path: "/master-data", label: "menu.masterData", feature: ["master_data", "bids", "rfqs", "clients"], also: ["/industries", "/catalog"] },
      { path: "/master-data/import", label: "menu.import", feature: "master_import", edit: true, deep: true, also: ["/import"] },
    ] },
    { key: "menu.system", icon: SlidersHorizontal, pages: [
      { path: "/settings/bidding", label: "menu.biddingRules", superOnly: true },
      { path: "/settings/currency", label: "menu.currency", feature: "currency_rates", superOnly: true },
      { path: "/settings/escalations", label: "menu.escalations", feature: "notifications", superOnly: true },
      { path: "/workflows", label: "menu.workflows", feature: "workflows" },
      { path: "/system/storage", label: "menu.storage", feature: "storage" },
    ] },
    { key: "menu.audit", icon: ScrollText, pages: [
      { path: "/activity", label: "menu.activityLog", feature: "audit" },
      { path: "/system/archive", label: "menu.archive", feature: "log_archive" },
    ] },
  ] },
];

export type State = "active" | "locked" | "hidden";
export interface MenuPage extends PageDef { href: string; text: string; state: State; reason?: string; /** Closed by the Console Admin, so asking for access does not help */ platform?: boolean; readOnly?: boolean }
export interface MenuEntry { key: MenuKey; icon: LucideIcon; text: string; href: string; state: State; reason?: string; badge?: "clients" | "vendors"; quick?: boolean; /** Only what this person can open */ pages: MenuPage[] }
export interface MenuSection { key: MenuKey; icon: LucideIcon; tone: [string, string]; text: string; home?: MenuEntry; entries: MenuEntry[] }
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
    key: s.key, icon: s.icon, tone: s.tone, text: name(s.key), home: start(s),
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
