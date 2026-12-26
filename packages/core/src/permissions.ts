/**
 * One permission engine for the one organisation hierarchy:
 *
 *   Console Admin -> defines which capabilities an organisation has (plan plus adjustments)
 *   Super Admin   -> has all of them and distributes them across the organisation
 *   Admin, Member -> get their role's access, adjusted per person
 *
 * Nobody can exceed what the Console made available. Switching a capability off higher up
 * removes it below at once, because access is recomputed on every request.
 */

export const ROLE_LEVELS = ["super", "admin", "member"] as const;
export type RoleLevel = (typeof ROLE_LEVELS)[number];
/** Roles below Super Admin: their access is distributed, not automatic. */
export type StaffLevel = Exclude<RoleLevel, "super">;
export const ORG_ROLES = ["SUPER_ADMIN", "ADMIN", "MEMBER"] as const;
export type OrgRole = (typeof ORG_ROLES)[number];
export const levelOfRole = (r: OrgRole): RoleLevel => (r === "SUPER_ADMIN" ? "super" : r === "ADMIN" ? "admin" : "member");
export const roleOfLevel = (l: RoleLevel): OrgRole => (l === "super" ? "SUPER_ADMIN" : l === "admin" ? "ADMIN" : "MEMBER");
export const ACCESS_LEVELS = ["none", "view", "edit", "full"] as const;
export type AccessLevel = (typeof ACCESS_LEVELS)[number];
export type Visibility = "visible" | "hidden" | "locked";

export const rank = (l: AccessLevel) => ACCESS_LEVELS.indexOf(l);
export const atLeast = (have: AccessLevel, need: AccessLevel) => rank(have) >= rank(need);
export const minLevel = (a: AccessLevel, b: AccessLevel): AccessLevel => (rank(a) <= rank(b) ? a : b);

export interface FeatureDef {
  key: string;
  module: string;
  name: string;
  description: string;
  icon: string;
  /** Roles that may receive this feature. Administrative features are never given to Members. */
  levels: RoleLevel[];
  /** Highest access the capability offers to anyone in the organisation. */
  maxLevel: AccessLevel;
  dependsOn: string[];
  /** False for features planned in later phases: they can be allocated, and the UI says they are not live yet. */
  implemented: boolean;
}

export const SYSTEM_MODULES: { key: string; name: string; icon: string }[] = [
  { key: "overview", name: "Dashboards", icon: "gauge" },
  { key: "rfq", name: "New Requests", icon: "inbox" },
  { key: "bidding", name: "Bidding and Quotations", icon: "file-text" },
  { key: "directory", name: "Clients and Vendors", icon: "building" },
  { key: "commercial", name: "Commercial Controls", icon: "shield" },
  { key: "team", name: "Users and Teams", icon: "users" },
  { key: "insights", name: "Analytics & Business Intelligence", icon: "chart" },
  { key: "automation", name: "Automation and Integrations", icon: "zap" },
  { key: "communication", name: "Communication", icon: "mail" },
  { key: "integrations", name: "Integrations", icon: "plug" },
  { key: "onboarding", name: "Onboarding", icon: "user-plus" },
  { key: "personalisation", name: "Personalisation", icon: "palette" },
  { key: "system", name: "Settings and Security", icon: "settings" },
];

const ALL: RoleLevel[] = ["super", "admin", "member"];
const MGMT: RoleLevel[] = ["super", "admin"];
const f = (key: string, module: string, name: string, description: string, icon: string, levels: RoleLevel[] = ALL, maxLevel: AccessLevel = "full", dependsOn: string[] = [], implemented = true): FeatureDef =>
  ({ key, module, name, description, icon, levels, maxLevel, dependsOn, implemented });

/** Built-in features. Their keys are referenced by the API; the Console can rename and re-describe them. */
export const SYSTEM_FEATURES: FeatureDef[] = [
  f("dashboard", "overview", "Dashboard", "Live status of bids, deadlines and performance.", "gauge", ALL, "view"),
  f("bid_dashboard", "overview", "Bid Dashboard", "Every bid from receipt to result, with values, charts, important bids and recent activity.", "gauge", ALL, "view", ["rfqs"]),
  f("vendor_dashboard", "overview", "Vendor Dashboard", "Vendors, priorities, requests, costings, orders and performance in one place. What a person can do there follows Vendors, Vendor Procurement and See purchase costs.", "truck", ALL, "view", ["vendors"]),
  f("pm_dashboard", "overview", "PM Dashboard", "Status of projects from SAMPTREK, read-only. View: projects of the bids a person can open. Full: every project of the organisation.", "folder", ALL, "full"),
  f("tat", "overview", "Turnaround Time (TAT)", "View: timers and TAT report. Edit: set and extend the time of a bid, with a reason. Full: rules, working hours and reminders.", "alarm-clock", ALL, "full", ["rfqs"]),
  f("dashboard_export", "overview", "Dashboard and Analytics Export", "Download the lists of the dashboards and the pages of Analytics & Business Intelligence as Excel, CSV or PDF. Every download is written to the activity log.", "download", ALL, "view"),
  f("rfqs", "rfq", "New Requests", "Receive, extract and track client requests for quotation.", "inbox"),
  f("rfq_assignment", "rfq", "Bid Allocation", "Assign bids to people and teams.", "send", MGMT, "full", ["rfqs"]),
  f("bids", "bidding", "Bids and Quotations", "Build bids in four categories with multi-country specifications and pricing.", "file-text", ALL, "full", ["rfqs"]),
  f("approvals", "bidding", "Quotation Approval", "Approve, reject or return quotations before they are sent.", "check-circle", MGMT, "full", ["bids"]),
  f("clients", "directory", "Clients", "Client companies, contacts, currency and commercial terms.", "building"),
  f("vendors", "directory", "Vendors", "Suppliers, countries covered, methodologies and quality.", "truck"),
  f("client_import", "directory", "Client Import", "Import clients and their contacts from Excel or CSV. Also needs Edit on Clients.", "layers", ALL, "full", ["clients"]),
  f("vendor_import", "directory", "Vendor Import and Bulk Changes", "Import vendors from Excel or CSV and change many vendors at once.", "layers", ALL, "full", ["vendors"]),
  f("client_export", "directory", "Client Export", "Download client lists as Excel, CSV or PDF. Values are only included for people with See client value. Every download is recorded.", "download", ALL, "view", ["clients"]),
  f("vendor_export", "directory", "Vendor Export", "Download vendor lists as Excel, CSV or PDF. Every download is recorded.", "download", ALL, "view", ["vendors"]),
  f("client_intelligence", "directory", "Client Relationship Intelligence", "See the class of every client with the reason, the client dashboard, rankings and comparison.", "award", ALL, "view", ["clients"]),
  f("client_value", "directory", "See client value", "Awarded, confirmed and collected money of each client and its share of the business. Also needs See selling prices.", "coins", ALL, "view", ["client_intelligence", "view_selling"]),
  f("client_ownership", "directory", "Client Ownership", "Set and change the Relationship Owner of a client.", "users", MGMT, "full", ["clients"]),
  f("vendor_performance", "directory", "Vendor Performance Intelligence", "See class, score and history of every vendor, rankings and comparison. The value of orders also needs See purchase costs.", "award", ALL, "view", ["vendors"]),
  f("vendor_ratings", "directory", "Vendor Ratings", "Edit: evaluate vendors after a project. Full: approve or refuse evaluations and adjust a score with a reason.", "star", ALL, "full", ["vendor_performance"]),
  f("partner_classes", "directory", "Change Classifications", "Set the class of a client or vendor by hand, with a reason, and return it to automatic.", "shuffle", MGMT, "full"),
  f("partner_rules", "directory", "Classification Rules", "View: open the rules. Edit: change classes, conditions, limits and the weights of the vendor score.", "settings", MGMT, "full"),
  f("view_selling", "commercial", "See selling prices", "Show quotation values and selling prices.", "tag", ALL, "view"),
  f("view_costs", "commercial", "See purchase costs", "Show vendor and internal costs. Hidden values are removed by the server.", "lock", ALL, "view"),
  f("view_margins", "commercial", "See margins and profit", "Show gross margin, markup and profit figures.", "percent", ALL, "view"),
  f("team_performance", "team", "Team Performance", "Workload and performance of people.", "trending-up", MGMT, "view"),
  f("users", "team", "User Management", "Create users, reset passwords and suspend access.", "user-plus", MGMT, "full"),
  f("bi", "insights", "Analytics & Business Intelligence", "The whole section with all its pages. Everyone sees only the records they can open. Amounts follow See selling prices, See purchase costs and See margins and profit.", "chart", ALL, "view"),
  f("bi_overview", "insights", "Executive Overview", "Key figures of bids, vendors, projects, money and turnaround on one page.", "gauge", ALL, "view", ["bi"]),
  f("bi_bids", "insights", "Bid Analytics", "Volume, conversion, trends and value of bids.", "file-text", ALL, "view", ["bi", "rfqs"]),
  f("bi_vendors", "insights", "Vendor Performance Analytics", "Responses, reliability, ranking and comparison of vendors.", "truck", ALL, "view", ["bi", "vendors"]),
  f("bi_costing", "insights", "Costing & Profitability", "Vendor prices, quotation values, gross profit and margins. Needs See purchase costs for vendor prices and See margins and profit for profit.", "calculator", ALL, "view", ["bi"]),
  f("bi_revenue", "insights", "Revenue & Turnover", "Quoted, won, collected and outstanding money. Needs See selling prices.", "trending-up", ALL, "view", ["bi", "view_selling"]),
  f("bi_projects", "insights", "PM & Project Analytics", "Reports about projects from SAMPTREK, read-only.", "folder", ALL, "view", ["bi"]),
  f("bi_tat", "insights", "TAT & Operational Efficiency", "Turnaround time, compliance and the time each step takes.", "alarm-clock", ALL, "view", ["bi", "rfqs"]),
  f("bi_people", "insights", "Employee Performance", "Bids, turnaround and conversion per person and team. Members see their own figures only.", "users", ALL, "view", ["bi", "rfqs"]),
  f("bi_clients", "insights", "Client & Business Analysis", "Activity, conversion and value per client.", "building", ALL, "view", ["bi", "clients"]),
  f("reports", "insights", "Custom Reports & Data Export", "View: run and download reports. Edit: build, save and schedule them. Full: share them with the organisation.", "chart", ALL, "full", ["bi"]),
  f("rate_cards", "commercial", "Rate Card Intelligence", "Client and vendor rate cards with versioning and approval.", "layers", ALL, "full"),
  f("procurement", "bidding", "Vendor Procurement", "Send sanitized requests to vendors, compare quotations, negotiate and issue purchase orders.", "shuffle", ALL, "full", ["vendors"]),
  f("mailer", "automation", "Quotation Email", "Email approved quotations to clients through your SMTP server.", "mail", ALL, "full", ["approvals", "smtp"]),
  f("design_studio", "personalisation", "Templates & Design Studio", "View: browse and use published templates and approved themes. Edit: own templates, test e-mails and templates assigned to the person, as far as the organisation allows it. Full: the same for every template of the organisation. Themes, branding, events and automatic e-mails of the organisation stay with Super Admins.", "palette", ALL, "full"),
  f("templates", "automation", "Template and Signature Studio", "Email body, proposal and signature templates with versions and approval.", "layout", ALL, "full"),
  f("terms", "commercial", "Terms and Conditions Library", "Category terms with mandatory locked clauses, versions and client overrides.", "file-text", ALL, "full"),
  f("pdf_documents", "bidding", "Quotation PDFs", "Branded quotation and proposal PDFs from the approved snapshot.", "file-text", ALL, "full", ["bids"]),
  f("scheduling", "automation", "Bid Scheduling Center", "Schedule quotation e-mails with working hours, holidays and time zones.", "calendar", ALL, "full", ["mailer"]),
  f("follow_ups", "automation", "Follow-Up Center", "Client, vendor and internal follow-ups that pause when the client replies.", "repeat", ALL, "full", ["mailer"]),
  f("appearance", "personalisation", "Theme Customisation", "Light, dark and system mode, colour palettes and custom themes.", "palette", ALL, "full"),
  f("languages", "personalisation", "Multi-language", "Switch the interface language, including right-to-left Arabic.", "globe", ALL, "full"),
  f("notifications", "personalisation", "Notifications", "Notification bell, sound alerts, history and preferences.", "bell", ALL, "full"),
  f("support_chat", "communication", "Help and Support", "Support tickets and chat between your organisation and the SampBidX Console.", "shield", MGMT, "full"),
  f("workspace_chat", "communication", "Team Chat", "Direct, group and bid conversations inside your organisation.", "send", ALL, "full"),
  f("smtp", "communication", "Email and SMTP", "Connect your outgoing mail server and send email from SampBidX.", "mail", ALL, "full"),
  f("smtp_personal", "communication", "Personal SMTP Connections", "Lets Super Admins allow Admins and Members to connect their own mail servers.", "mail-plus", ["super"], "full", ["smtp"]),
  f("email_analytics", "communication", "Email Analytics", "Delivery, failure, bounce and usage reports for every team, user and provider.", "bar-chart-3", MGMT, "view", ["smtp"]),
  f("sampforce", "integrations", "SAMPFORCE", "Receive requests, clients and company profiles from SAMPFORCE and send records back.", "zap", ALL, "full"),
  f("samptrek", "integrations", "SAMPTREK", "Send won bids to SAMPTREK and track project progress, payments and closure.", "trending-up", ALL, "full"),
  f("sampconnect", "integrations", "SAMPCONNECT", "Chat directory by role, and the SAMPCONNECT chat of a bid or client, already signed in.", "users", ALL, "full"),
  f("client_onboarding", "onboarding", "Client Onboarding", "Onboarding Hub for new clients: submissions and documents from your forms, review, approval and adding to Clients.", "building", ALL, "full"),
  f("vendor_onboarding", "onboarding", "Vendor Onboarding", "Onboarding Hub for new vendors: submissions and documents from your forms, review, approval and adding to Vendors.", "truck", ALL, "full"),
  f("onboarding_connections", "onboarding", "Connect Onboarding Forms", "Connect forms, secrets, mapping, imports and delivery logs. Comes with Client or Vendor Onboarding.", "plug", MGMT, "full"),
  f("feasibility", "bidding", "Feasibility Intelligence", "Internal, vendor and hybrid feasibility per country with overlap-aware totals.", "target", ALL, "full", ["bids"]),
  f("client_portal", "communication", "Client Portal", "Secure links for clients to view, accept, reject or request revisions, upload POs and submit requests.", "globe", ALL, "full", ["bids"]),
  f("change_orders", "bidding", "Change Orders", "Scope changes after award with repricing, margin impact, approval and client acceptance.", "git-branch", ALL, "full", ["bids"]),
  f("contracts", "commercial", "Contract Management", "NDAs, MSAs, agreements and SOWs with versions, approvals, renewals, expiry alerts and e-acceptance.", "file-signature", ALL, "full"),
  f("workflows", "automation", "Workflow Automation Builder", "No-code workflows with triggers, conditions, delays, notifications and actions.", "workflow", MGMT, "full"),
  f("log_archive", "system", "Archive Log Management", "Seven-day log archiving with search, download, restore, recycle bin and legal hold.", "archive", MGMT, "full"),
  f("storage", "system", "Storage and Performance", "Storage usage by area, growth, thresholds and cleanup recommendations.", "hard-drive", MGMT, "view"),
  f("audit", "system", "Activity Log", "Who did what and when.", "history", MGMT, "view"),
  f("rfq_override", "rfq", "Bid Lock Override", "Take over a bid that someone else is editing, with a recorded reason.", "unlock", MGMT, "full", ["rfqs"]),
  f("bid_import", "rfq", "Bid Import", "Import bids from Excel or CSV. Also needs Edit on New Requests.", "layers", ALL, "full", ["rfqs"]),
  f("bulk_operations", "rfq", "Bulk Bid Operations", "Assign or move many bids at once, and export lists.", "layers", MGMT, "full", ["rfqs"]),
  f("vendor_coordination", "bidding", "Vendor Coordination", "Vendor contacts, CPI and quotations recorded against a bid. Shows vendor prices for the bids a person can open.", "truck", ALL, "full", ["rfqs"]),
  f("costing", "bidding", "Project Costing", "Cost sheets per bid with vendor, fieldwork and other costs. Shows cost, profit and margin of the bids a person can open.", "calculator", ALL, "full", ["bids"]),
  f("submissions", "bidding", "Bid Submissions", "Record how and when an approved quotation was submitted, with proof and the client's response.", "send", ALL, "full", ["bids"]),
  f("follow_up_tasks", "automation", "Follow-up Tasks", "Dated follow-ups against a bid with type, next action and reminders. Needs no mail server.", "calendar-check", ALL, "full", ["rfqs"]),
  f("workload", "team", "Workload Balancing", "Load per person and rule-based suggestions for who should take a bid.", "scale", MGMT, "view", ["rfqs"]),
  f("client_history", "directory", "Client Relationship History", "Previous quotations, discussions and outcomes for each client.", "history", ALL, "view", ["clients"]),
  f("vendor_rate_history", "commercial", "Vendor Rate History", "Earlier vendor prices by country compared with new quotations.", "trending-up", ALL, "view", ["vendors", "view_costs"]),
  f("lost_analysis", "insights", "Lost & Won Bid Analysis", "Why bids are won and lost, by reason, client, country, methodology and person.", "chart", MGMT, "view", ["bids"]),
  f("master_data", "system", "Master Data", "The lists behind every dropdown. View: choose entries and open the lists. Edit: add new entries, also from inside a form. Full: rename, deactivate and restore entries.", "database", ALL, "full"),
  f("master_import", "system", "Master Data Import", "Add many entries to a list from Excel or CSV. Also needs Edit on Master Data.", "layers", ALL, "full", ["master_data"]),
  f("branding", "system", "Branding and Themes", "Organisation logo, name, theme and colours.", "palette", MGMT, "full"),
];

export const LEVEL_LABEL: Record<RoleLevel, string> = { super: "Super Admin", admin: "Admin", member: "Member" };

/** A feature as the Console has configured it (database row merged with the system definition). */
export interface ConsoleFeature extends FeatureDef {
  enabled: boolean;
  /** Console lock: clients still see it, with a lock, but nobody can use it. */
  locked: boolean;
}

export interface Grant { level: AccessLevel; visibility: Visibility }
export type Grants = Record<string, Grant>;

export interface EffectiveFeature { key: string; level: AccessLevel; state: "active" | "locked" | "hidden" | "not_live"; reason?: string }

/**
 * Computes what one person can do with every feature.
 * @param person null for Super Admins, who have everything the organisation has.
 */
export function effectiveAccess(
  catalog: ConsoleFeature[],
  tenantAllocation: Iterable<string>,
  person: { level: StaffLevel; grants: Grants } | null,
): Record<string, EffectiveFeature> {
  const allocated = new Set(tenantAllocation);
  const out: Record<string, EffectiveFeature> = {};
  const byKey = new Map(catalog.map((c) => [c.key, c]));
  const levelOf = (k: string): RoleLevel => (person ? person.level : "super");

  for (const feat of catalog) {
    const k = feat.key;
    const hidden = (reason: string): EffectiveFeature => ({ key: k, level: "none", state: "hidden", reason });
    if (!feat.enabled) { out[k] = hidden("Switched off by the platform"); continue; }
    if (!allocated.has(k)) { out[k] = hidden("Not included in your plan"); continue; }
    if (!feat.levels.includes(levelOf(k))) { out[k] = hidden("Not available for this role"); continue; }
    if (feat.locked) { out[k] = { key: k, level: "none", state: "locked", reason: "Locked by the platform" }; continue; }
    let level: AccessLevel = feat.maxLevel;
    if (person) {
      const g = person.grants[k];
      if (!g || g.level === "none" || g.visibility === "hidden") { out[k] = hidden("Not given to you"); continue; }
      if (g.visibility === "locked") { out[k] = { key: k, level: "none", state: "locked", reason: "Locked by your organisation" }; continue; }
      level = minLevel(g.level, feat.maxLevel);
    }
    out[k] = { key: k, level, state: feat.implemented ? "active" : "not_live" };
  }
  // Dependencies: a feature is unusable when something it needs is unusable.
  let changed = true;
  while (changed) {
    changed = false;
    for (const e of Object.values(out)) {
      if (e.level === "none") continue;
      const missing = (byKey.get(e.key)?.dependsOn ?? []).find((d) => !out[d] || out[d].level === "none");
      if (missing) {
        out[e.key] = { key: e.key, level: "none", state: "hidden", reason: `Needs ${byKey.get(missing)?.name ?? missing}` };
        changed = true;
      }
    }
  }
  return out;
}

export interface GrantResult { ok: boolean; problems: string[] }

/** Validates access for an Admin or Member, as a role default or for one person. */
export function validateGrants(catalog: ConsoleFeature[], tenantAllocation: Iterable<string>, level: StaffLevel, grants: Grants): GrantResult {
  const allocated = new Set(tenantAllocation);
  const byKey = new Map(catalog.map((c) => [c.key, c]));
  const problems: string[] = [];
  for (const [k, g] of Object.entries(grants)) {
    if (!ACCESS_LEVELS.includes(g.level)) { problems.push(`${k}: unknown access level`); continue; }
    if (!["visible", "hidden", "locked"].includes(g.visibility)) { problems.push(`${k}: unknown visibility`); continue; }
    if (g.level === "none") continue;
    const feat = byKey.get(k);
    if (!feat) { problems.push(`${k}: no such feature`); continue; }
    if (!feat.enabled) problems.push(`${feat.name} is switched off by the platform`);
    else if (!allocated.has(k)) problems.push(`${feat.name} is not in your plan`);
    else if (!feat.levels.includes(level)) problems.push(`${feat.name} cannot be given to ${LEVEL_LABEL[level]}s`);
    else if (rank(g.level) > rank(feat.maxLevel)) problems.push(`${feat.name} allows at most "${feat.maxLevel}" access`);
  }
  return { ok: problems.length === 0, problems };
}

/** What a role starts with until a Super Admin changes it. */
export function defaultGrants(catalog: ConsoleFeature[], tenantAllocation: Iterable<string>, level: StaffLevel): Grants {
  const allocated = new Set(tenantAllocation);
  const adminDefaults: Record<string, AccessLevel> = { dashboard: "view", design_studio: "edit", bid_dashboard: "view", vendor_dashboard: "view", pm_dashboard: "view", tat: "edit", bi: "view", bi_overview: "view", bi_bids: "view", bi_vendors: "view", bi_costing: "view", bi_revenue: "view", bi_projects: "view", bi_tat: "view", bi_people: "view", bi_clients: "view", dashboard_export: "view", vendor_import: "edit", client_import: "edit", client_export: "view", vendor_export: "view", client_intelligence: "view", client_value: "view", client_ownership: "edit", vendor_performance: "view", vendor_ratings: "full", partner_classes: "edit", partner_rules: "view", bid_import: "edit", master_data: "full", master_import: "edit", rfqs: "full", rfq_assignment: "full", bids: "full", approvals: "full", clients: "edit", vendors: "edit", view_selling: "view", view_margins: "view", team_performance: "view", users: "edit", audit: "view", appearance: "full", languages: "full", notifications: "full", workspace_chat: "edit", smtp: "edit", mailer: "edit", templates: "edit", terms: "view", pdf_documents: "edit", scheduling: "edit", samptrek: "view", client_onboarding: "edit", vendor_onboarding: "edit", procurement: "edit", rate_cards: "view", reports: "edit", follow_ups: "edit", industry_studio: "view", catalog: "edit", feasibility: "edit", client_portal: "edit", change_orders: "edit", contracts: "view", workflows: "view", rfq_override: "full", bulk_operations: "edit", vendor_coordination: "full", costing: "full", submissions: "full", follow_up_tasks: "full", workload: "view", client_history: "view", vendor_rate_history: "view", lost_analysis: "view" };
  const memberDefaults: Record<string, AccessLevel> = { dashboard: "view", design_studio: "view", bid_dashboard: "view", vendor_dashboard: "view", pm_dashboard: "view", tat: "view", bi: "view", bi_bids: "view", bi_tat: "view", bi_people: "view", smtp: "edit", master_data: "edit", rfqs: "edit", bids: "edit", clients: "view", vendors: "view", view_selling: "view", templates: "view", pdf_documents: "view", appearance: "full", languages: "full", notifications: "full", workspace_chat: "edit", procurement: "view", reports: "view", follow_ups: "edit", catalog: "view", feasibility: "edit", client_portal: "view", vendor_coordination: "edit", costing: "edit", submissions: "edit", follow_up_tasks: "edit", client_history: "view", client_intelligence: "view", vendor_performance: "view", vendor_ratings: "edit" };
  const d = level === "admin" ? adminDefaults : memberDefaults;
  const out: Grants = {};
  for (const feat of catalog) {
    if (!feat.enabled || !allocated.has(feat.key) || !feat.levels.includes(level)) continue;
    const want = d[feat.key];
    if (want) out[feat.key] = { level: minLevel(want, feat.maxLevel), visibility: "visible" };
  }
  return out;
}

/** A role's access in one organisation: the built-in defaults with the Super Admin's changes on top. */
export function roleGrants(catalog: ConsoleFeature[], tenantAllocation: Iterable<string>, level: StaffLevel, stored?: Partial<Record<StaffLevel, Grants>> | null): Grants {
  return { ...defaultGrants(catalog, tenantAllocation, level), ...(stored?.[level] ?? {}) };
}

/** One person's access: their role's access with their individual changes on top. */
export const personGrants = (role: Grants, own?: Grants | null): Grants => ({ ...role, ...(own ?? {}) });

/** Features where `want` gives more than the giver has. An Admin can never hand out more than their own access. */
export function exceeds(giver: Record<string, EffectiveFeature>, want: Grants): string[] {
  return Object.entries(want).filter(([k, g]) => g.visibility === "visible" && !atLeast(giver[k]?.level ?? "none", g.level)).map(([k]) => k);
}

/** System features that were replaced and must be retired from existing databases. */
export const RETIRED_FEATURES = ["integrations", "industry_studio", "catalog"];

export function systemCatalog(): ConsoleFeature[] {
  return SYSTEM_FEATURES.map((s) => ({ ...s, enabled: true, locked: false }));
}
