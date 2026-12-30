import { actionsAt, tidyActions, type AccessAction } from "./accessActions";

/**
 * One permission engine for the one organisation hierarchy:
 *
 *   Console Admin       -> which capabilities an organisation has, and how far each of them goes
 *   Primary Super Admin -> has all of them and distributes them across the organisation
 *   Super Admin         -> starts with all of them; the primary Super Admin can take away or limit any
 *   Admin, Member       -> get their role's access, adjusted per person
 *
 * Nobody can exceed what the Console made available, nor what the administrator above them has.
 * Switching something off higher up removes it below at once, because access is recomputed on every request.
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
  { key: "performance", name: "Revenue & Performance Hub", icon: "trophy" },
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
  f("process_guide", "overview", "Workflow & Process Guide", "How the organisation works: people, stages of a bid, the way of every bid a person can open, own work and Getting Started. View: look. Edit: also confirm, skip or block stages of the own bids by hand, with a note.", "workflow", ALL, "edit"),
  f("process_analytics", "overview", "Workflow Analytics", "Bids per stage, delays, turnaround and workload in the Workflow & Process Guide. Members see the figures of their own bids.", "chart", ALL, "view", ["process_guide", "rfqs"]),
  f("process_config", "overview", "Workflow Configuration", "View: the stages with their earlier versions. Full: change stages, make workflows for industries and services, and move a bid to another version.", "settings", MGMT, "full", ["process_guide"]),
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
  f("client_contacts", "directory", "Client Contacts", "People at your clients. View: see them and choose them on a bid. Edit: add people, also for one bid only. Full: change them, choose primary and CC contacts, deactivate and reactivate.", "users", ALL, "full", ["clients"]),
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
  f("client_terms", "directory", "Client Commercial Terms", "View: addresses, tax details, payment terms, credit limits and invoice instructions of clients, with every earlier version. Edit: add new versions.", "banknote", ALL, "edit", ["clients"]),
  f("client_documents", "directory", "Client Agreements and Documents", "View: MSA, NDA, contracts and other papers of clients. Edit: upload, replace, set dates and signing status, archive.", "file-text", ALL, "edit", ["clients"]),
  f("vendor_terms", "directory", "Vendor Commercial Terms", "View: tax details, payment terms and billing details of vendors, with every earlier version. Edit: add new versions.", "banknote", ALL, "edit", ["vendors"]),
  f("vendor_documents", "directory", "Vendor Agreements and Compliance", "View: agreements, registration and compliance documents of vendors. Edit: upload, replace, set dates and signing status, archive.", "file-text", ALL, "edit", ["vendors"]),
  f("vendor_bank", "directory", "Vendor Bank Details", "View: open the bank details of a vendor. Edit: change them. Every opening and every change is written to the activity log.", "lock", MGMT, "edit", ["vendors"]),
  f("view_selling", "commercial", "See selling prices", "Show quotation values and selling prices.", "tag", ALL, "view"),
  f("view_costs", "commercial", "See purchase costs", "Show vendor and internal costs. Hidden values are removed by the server.", "lock", ALL, "view"),
  f("view_margins", "commercial", "See margins and profit", "Show gross margin, markup and profit figures.", "percent", ALL, "view"),
  f("team_performance", "team", "Team Performance", "Workload and performance of people.", "trending-up", MGMT, "view"),
  f("team_status", "team", "Team Status", "See who is online, busy, away or offline right now, with mood and status message as far as each person shares them. Everyone can always set their own status.", "users", ALL, "view"),
  f("work_status", "team", "Employee Work Status", "View: live work status, finished bids, costings and follow-ups, timeline and reports. Members see only themselves, Admins their teams, Super Admins everyone. Edit: targets, leave and offline work of the team. Full: rules and alerts.", "gauge", ALL, "full", ["rfqs"]),
  f("emp_perf", "team", "Employee Productivity & Performance", "View: productivity, scorecards, stage times and delays. Members see only themselves, Admins their teams, Super Admins everyone. Edit: decide about the reasons people gave for delays.", "gauge", ALL, "edit", ["rfqs"]),
  f("emp_contribution", "team", "Team Contribution on bids", "Who assigned a bid, who worked on it, who carried which responsibility and when, on every bid a person can open.", "users", ALL, "view", ["rfqs"]),
  f("emp_compare", "team", "Employee comparison", "Put employees and teams next to each other, with workload and complexity taken into account.", "scale", MGMT, "view", ["emp_perf"]),
  f("emp_reports", "team", "Productivity reports", "Reports by employee, team, client, responsibility, status and score. Downloading is an action of its own.", "chart", MGMT, "view", ["emp_perf"]),
  f("emp_alerts", "team", "Delay alerts", "View: delays and risks on bids a person is responsible for. Full: the limits and who is told.", "bell", ALL, "full", ["emp_perf"]),
  f("emp_history", "team", "Performance history", "Kept results of finished periods. Members see only their own.", "history", ALL, "view", ["emp_perf"]),
  f("emp_appraisals", "team", "Employee appraisals", "View: own appraisals with self-evaluation, and those a person reviews. Edit: start, write and share appraisals of the people one looks after.", "file-text", ALL, "edit", ["emp_perf"]),
  f("emp_confidential", "team", "Confidential appraisal comments", "Read and write comments the employee does not see. The employee concerned never sees them here.", "lock", MGMT, "view", ["emp_appraisals"]),
  f("team_profiles", "team", "Profiles of colleagues", "Open the profile of colleagues. Everyone sees only what the person shares; private details stay private for administrators too. The own profile is always available.", "users", ALL, "view"),
  f("users", "team", "User Management", "Create users, reset passwords and suspend access.", "user-plus", MGMT, "full"),
  f("bi", "insights", "Analytics & Business Intelligence", "The whole section with all its pages. Everyone sees only the records they can open. Amounts follow See selling prices, See purchase costs and See margins and profit.", "chart", ALL, "view"),
  f("bi_overview", "insights", "Executive Overview", "Key figures of bids, vendors, projects, money and turnaround on one page.", "gauge", ALL, "view", ["bi"]),
  f("bi_bids", "insights", "Bid Analytics", "Volume, conversion, trends and value of bids.", "file-text", ALL, "view", ["bi", "rfqs"]),
  f("bi_vendors", "insights", "Vendor Performance Analytics", "Responses, reliability, ranking and comparison of vendors.", "truck", ALL, "view", ["bi", "vendors"]),
  f("bi_costing", "insights", "Costing & Profitability", "Vendor prices, quotation values, gross profit and margins. Needs See purchase costs for vendor prices and See margins and profit for profit.", "calculator", ALL, "view", ["bi"]),
  f("bi_revenue", "insights", "Revenue & Turnover", "Quoted, won, collected and outstanding money. Needs See selling prices.", "trending-up", ALL, "view", ["bi", "view_selling"]),
  f("bi_projects", "insights", "PM & Project Analytics", "Reports about projects from SAMPTREK, read-only.", "folder", ALL, "view", ["bi"]),
  f("bi_tat", "insights", "TAT & Operational Efficiency", "Turnaround time, compliance and the time each step takes.", "alarm-clock", ALL, "view", ["bi", "rfqs"]),
  f("bi_people", "insights", "Employee Analytics", "Bids, turnaround and conversion per person and team. Members see their own figures only.", "users", ALL, "view", ["bi", "rfqs"]),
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
  f("follow_ups", "automation", "Follow-Up Center", "Client, vendor and internal follow-ups that pause when the client replies.", "repeat", ALL, "full", ["smtp"]),
  f("appearance", "personalisation", "Theme Customisation", "Light, dark and system mode, colour palettes and custom themes.", "palette", ALL, "full"),
  f("welcome_experience", "personalisation", "Welcome Experience", "The animated welcome after signing in. View: see it. Edit: also choose the short one or none for oneself, if the Console allows own choices.", "sparkles", ALL, "edit"),
  f("languages", "personalisation", "Multi-language", "Switch the interface language, including right-to-left Arabic.", "globe", ALL, "full"),
  f("notifications", "personalisation", "Notifications", "Notification bell, sound alerts, history and preferences.", "bell", ALL, "full"),
  f("support_chat", "communication", "Help and Support", "The SampConnect chat of your organisation with the SampBidx team. Super Admins are always in it and can also add single people.", "shield", MGMT, "full"),
  f("feedback", "communication", "Feedback & Suggestions", "The Feedback Centre: ideas, suggestions, questions and problems for the SampBidx team, with their answers. View: read the own submissions. Edit: also send, answer and withdraw. Everybody sees only what they sent themselves.", "message-square-heart", ALL, "edit"),
  f("feedback_shortcut", "communication", "Feedback Shortcut", "The small feedback button at the edge of every page.", "zap", ALL, "view", ["feedback"]),
  f("feedback_files", "communication", "Feedback Attachments", "Screenshots, files and screen recordings with feedback.", "layers", ALL, "view", ["feedback"]),
  f("feedback_manage", "communication", "Feedback Management", "Look after the feedback of the own company: read, answer, assign, change status and priority, export and archive. Admins see the people of their teams. Off until the Console Admin gives it to a company, role or person.", "inbox", MGMT, "full", ["feedback"]),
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
  f("client_workspaces", "communication", "Client Workspaces", "Portals with own accounts for clients: requests, released quotations, answers, projects and messages. View: see them. Edit: create workspaces and look after their accounts. Full: also end access for good.", "building", ALL, "full", ["clients", "rfqs"]),
  f("vendor_workspaces", "communication", "Vendor Workspaces", "Portals with own accounts for vendors: requests, quotations, awards and messages. View: see them. Edit: create workspaces and look after their accounts. Full: also end access for good.", "truck", ALL, "full", ["vendors"]),
  f("external_release", "communication", "Release to Workspaces", "Edit: prepare a quotation for a client or a request for vendors and ask for its release. Full: approve the release or send it back.", "shield-check", ALL, "full"),
  f("external_messages", "communication", "Workspace Messages", "View: read the messages with clients and vendors in their workspaces. Edit: also answer.", "message", ALL, "edit"),
  f("change_orders", "bidding", "Change Orders", "Scope changes after award with repricing, margin impact, approval and client acceptance.", "git-branch", ALL, "full", ["bids"]),
  f("contracts", "commercial", "Contract Management", "NDAs, MSAs, agreements and SOWs with versions, approvals, renewals, expiry alerts and e-acceptance.", "file-signature", ALL, "full"),
  f("workflows", "automation", "Workflow Automation Builder", "No-code workflows with triggers, conditions, delays, notifications and actions.", "workflow", MGMT, "full"),
  f("log_archive", "system", "Archive Log Management", "Seven-day log archiving with search, download, restore, recycle bin and legal hold.", "archive", MGMT, "full"),
  f("storage", "system", "Storage and Performance", "Storage usage by area, growth, thresholds and cleanup recommendations.", "hard-drive", MGMT, "view"),
  f("audit", "system", "Activity Log", "Who did what and when.", "history", MGMT, "view"),
  f("permanent_delete", "system", "Permanent Delete", "Delete archived records for good, always together with the right to archive that kind of record. Super Admins have it; an Admin gets it from a Super Admin.", "trash", MGMT, "view"),
  f("rfq_override", "rfq", "Bid Lock Override", "Take over a bid that someone else is editing, with a recorded reason.", "unlock", MGMT, "full", ["rfqs"]),
  f("bid_import", "rfq", "Bid Import", "Import bids from Excel or CSV. Also needs Edit on New Requests.", "layers", ALL, "full", ["rfqs"]),
  f("bulk_operations", "rfq", "Bulk Bid Operations", "Assign or move many bids at once, and export lists.", "layers", MGMT, "full", ["rfqs"]),
  f("vendor_coordination", "bidding", "Vendor Coordination", "Vendor contacts, CPI and quotations recorded against a bid. Shows vendor prices for the bids a person can open.", "truck", ALL, "full", ["rfqs"]),
  f("costing", "bidding", "Project Costing", "Cost sheets per bid with vendor, fieldwork and other costs. Shows cost, profit and margin of the bids a person can open.", "calculator", ALL, "full", ["bids"]),
  f("rate_card_pricing", "bidding", "Manual Pricing (rate card)", "View: price a bid from the organisation's rate cards, with every step of the calculation. Edit: also change a rate or quantity by hand, with a reason. Changes beyond the organisation's limits need approval.", "layers", ALL, "edit", ["bids", "view_selling"]),
  f("vendor_pricing", "bidding", "Vendor-Assisted Pricing", "View: see the vendor requests and quotations of the bids a person can open. Edit: ask vendors, send them e-mails and record their quotations. Vendors never see the client, other vendors or the client's price.", "truck", ALL, "edit", ["bids", "vendors", "view_costs"]),
  f("vendor_compare", "bidding", "Compare Vendor Quotations", "View: compare the quotations of a bid side by side. Edit: also evaluate, shortlist, ask for revisions, select a vendor, or reject one.", "scale", ALL, "edit", ["vendor_pricing"]),
  f("vendor_links", "bidding", "Vendor Quotation Links", "One shared link or QR code for a request, which many vendors can use. New vendors register through it and wait for approval. Without it shared links stop working at once; personal links of invited vendors stay open.", "send", ALL, "edit", ["vendor_pricing"]),
  f("bid_markup", "bidding", "Markup and Profit on Bids", "Edit: decide markup, target margin and contingency of a bid. Seeing the profit follows See margins and profit.", "percent", ALL, "edit", ["bids", "view_costs"]),
  f("submissions", "bidding", "Bid Submissions", "Record how and when an approved quotation was submitted, with proof and the client's response.", "send", ALL, "full", ["bids"]),
  f("follow_up_tasks", "automation", "Follow-up Tasks", "Dated follow-ups against a bid with type, next action and reminders. Needs no mail server.", "calendar-check", ALL, "full", ["rfqs"]),
  // The 360° dashboard of one bid. Every part is a feature of its own: what is off is not sent by the server either.
  f("bid_360", "bidding", "Bid 360° Dashboard", "Opening a bid shows its own dashboard. The parts below can be switched one by one. Off: the bid opens with its working tabs as before.", "gauge", ALL, "view", ["bids", "rfqs"]),
  f("bid_360_spec", "bidding", "360°: Bid Specifications", "What the client asked for, with the original text of the request.", "file-text", ALL, "view", ["bid_360"]),
  f("bid_360_commercial", "bidding", "360°: Quotation and Commercials", "Quotation amount, prices, versions and terms. Also needs See selling prices. Costs and margins follow See purchase costs and See margins and profit.", "coins", ALL, "view", ["bid_360", "view_selling"]),
  f("bid_360_email", "bidding", "360°: E-mail Tracking", "Whether the quotation was sent, delivered or returned, with all messages of the bid.", "mail", ALL, "view", ["bid_360"]),
  f("bid_360_team", "bidding", "360°: Team and Responsibilities", "Everybody on the bid with role, contact and assignment date. Changing people also needs Bid Allocation.", "users", ALL, "view", ["bid_360"]),
  f("bid_360_ownership", "bidding", "360°: Quotation Ownership", "Who prepared, reviewed, approved, sent and submitted the quotation, and what each person contributed.", "award", ALL, "view", ["bid_360"]),
  f("bid_360_progress", "bidding", "360°: Progress Tracker", "The steps of the bid from receipt to result, from recorded activities.", "trending-up", ALL, "view", ["bid_360"]),
  f("bid_360_activity", "bidding", "360°: Activity Log", "Every recorded action on the bid, with filters by type, date and person.", "history", ALL, "view", ["bid_360"]),
  f("bid_360_documents", "bidding", "360°: Documents", "All files of the bid in one place, marked as internal, from the client or shared with the client.", "layers", ALL, "view", ["bid_360"]),
  f("bid_360_followups", "bidding", "360°: Follow-ups", "Last and next follow-up, method and response.", "repeat", ALL, "view", ["bid_360"]),
  f("bid_360_outcome", "bidding", "360°: Outcome", "Result, final and negotiated value, reason, feedback and processing time. Values also need See selling prices.", "target", ALL, "view", ["bid_360"]),
  f("bid_360_actions", "bidding", "360°: Quick Actions", "The row of quick actions. Every action still needs its own right.", "zap", ALL, "view", ["bid_360"]),
  f("bid_360_summary", "bidding", "360°: Download Bid Summary", "Download the summary of a bid as PDF or Excel. It holds only what the person may see, and every download is recorded.", "download", ALL, "view", ["bid_360"]),
  f("follow_up_policy", "automation", "Follow-up Policy", "The company's follow-up rules. View: see the settings and their history. Single actions: change intervals, create rules, edit the other settings.", "sliders-horizontal", MGMT, "full", ["follow_ups"]),
  f("follow_up_templates", "automation", "Follow-up Templates", "The company's follow-up e-mails: use, change, create, switch on or off, delete.", "file-text", ALL, "full", ["follow_ups"]),
  f("follow_up_control", "automation", "Follow-up Management", "Steer the follow-ups of other people: assign, change dates, pause and resume, manage escalations. Everyone can work on their own follow-ups without it.", "users-round", MGMT, "full", ["follow_ups"]),
  f("workload", "team", "Workload Balancing", "Load per person and rule-based suggestions for who should take a bid.", "scale", MGMT, "view", ["rfqs"]),
  f("client_history", "directory", "Client Relationship History", "Previous quotations, discussions and outcomes for each client.", "history", ALL, "view", ["clients"]),
  f("vendor_rate_history", "commercial", "Vendor Rate History", "Earlier vendor prices by country compared with new quotations.", "trending-up", ALL, "view", ["vendors", "view_costs"]),
  f("lost_analysis", "insights", "Lost & Won Bid Analysis", "Why bids are won and lost, by reason, client, country, methodology and person.", "chart", MGMT, "view", ["bids"]),
  f("rp", "performance", "Revenue & Performance Hub", "The section itself with the person's own figures, targets, commissions, incentives, rank and badges. Everything else needs a right below.", "trophy", ALL, "view", ["rfqs"]),
  f("rp_people", "performance", "Performance of other people", "See the figures of other Relationship Owners. Admins see the bids of their teams; the whole company needs Company-wide revenue.", "users", MGMT, "view", ["rp"]),
  f("rp_portfolio", "performance", "Portfolios of other people", "Open the clients, bids and history behind the figures of other people.", "briefcase", MGMT, "view", ["rp", "rp_people"]),
  f("rp_company", "performance", "Company-wide revenue", "Figures of the whole organisation instead of the person's own teams.", "building", MGMT, "view", ["rp", "rp_people"]),
  f("rp_money", "performance", "Confidential earnings", "Commissions, incentives and rewards of other people.", "lock", MGMT, "view", ["rp", "rp_people"]),
  f("rp_owners", "performance", "Relationship Owner Directory", "View: the directory with contact details. Edit: add and change owners. Full: activate and deactivate them. Choosing an owner on a bid needs no right of its own.", "user-plus", MGMT, "full", ["rfqs"]),
  f("rp_ownership", "performance", "Business Ownership", "View: who owned a client or bid and when. Edit: assign, hand over and share the credit.", "handshake", MGMT, "edit", ["rp"]),
  f("rp_revenue", "performance", "Revenue Entries", "View: confirmed, invoiced and collected money of the bids a person can see. Edit: add entries. Full: void a wrong entry.", "wallet", ALL, "full", ["rp", "view_selling"]),
  f("rp_targets", "performance", "Targets & Goals", "View: targets of the people one can see. Edit: set, change and withdraw targets.", "target", MGMT, "edit", ["rp"]),
  f("rp_commissions", "performance", "Commission Management", "View: rules. Edit: prepare statements and record payments. Full: change rules and approve or adjust statements. Nobody approves their own.", "percent", MGMT, "full", ["rp"]),
  f("rp_incentives", "performance", "Incentives & Rewards", "View: programs. Edit: create programs and propose rewards. Full: approve, adjust, reject, revoke and pay. Nobody approves their own.", "gift", MGMT, "full", ["rp"]),
  f("rp_ranking", "performance", "Rankings & Recognition", "View: the preview before a period is final. Edit: finalise periods and give recognition. Full: weights, badges, visibility and all rules.", "medal", MGMT, "full", ["rp"]),
  f("rp_export", "performance", "Export performance reports", "Download the reports of the people a person can see. Everybody can download their own with this right.", "download", ALL, "view", ["rp"]),
  f("rp_export_money", "performance", "Export financial reports", "Download reports with revenue, commissions and incentives of other people.", "download", MGMT, "view", ["rp", "rp_export"]),
  f("master_data", "system", "Master Data", "The lists behind every dropdown. View: choose entries and open the lists. Edit: add new entries, also from inside a form. Full: rename, deactivate and restore entries.", "database", ALL, "full"),
  f("master_import", "system", "Master Data Import", "Add many entries to a list from Excel or CSV. Also needs Edit on Master Data.", "layers", ALL, "full", ["master_data"]),
  f("company_setup", "system", "Company Setup", "Company profile, offices, papers, regional settings, plan, limits and usage. View: look at them. Edit: change profile, offices and papers. Full: regional settings, preferences, payments and invoices.", "building", MGMT, "full"),
  f("quick_calc", "personalisation", "QuickCalc", "The floating calculator with its history on every page.", "calculator", ALL, "view"),
  f("quick_notes", "personalisation", "My Notes and Quick Notes", "The notepad on every page and the My Notes section. Notes are saved while a person types and are private until that person shares them.", "file-text", ALL, "view"),
  f("notes_share", "personalisation", "Shared Notes", "Share single notes with colleagues, to read or to edit. Without it shared notes close for everybody except their owners.", "users", ALL, "view", ["quick_notes"]),
  f("notes_files", "personalisation", "Files in Notes", "Pictures and files inside notes. Without it they stay stored and cannot be opened.", "file", ALL, "view", ["quick_notes"]),
  f("capture", "personalisation", "Capture & Record", "Screenshots from the header: area, section, whole page, screen or window, with an editor and the Capture History. What a person captures is private until that person shares it.", "camera", ALL, "view"),
  f("capture_record", "personalisation", "Screen Recording", "Record the screen, a window or an area, with microphone and camera. Without it stored recordings stay stored and can only be deleted.", "video", ALL, "view", ["capture"]),
  f("capture_share", "personalisation", "Links to Captures", "Give screenshots and recordings to clients and colleagues with a link. Without it every link that was given out stops working at once.", "link", ALL, "view", ["capture"]),
  f("company_logos", "directory", "Automatic Company Logos", "Finds the logos of clients and vendors on their own websites and shows them beside the names. Without it names have initials; logos somebody uploaded stay stored.", "image", ALL, "view"),
  f("currency_rates", "commercial", "Exchange Rates", "Keep exchange rates and load the daily rates of the European Central Bank. Without it the stored rates stay in use and cannot be changed.", "coins", ALL, "full"),
  f("mail_inbox", "communication", "Incoming Mailbox", "Read the company mailbox for new requests and replies of clients.", "inbox", ALL, "full", ["smtp"]),
  f("api_access", "integrations", "API Access", "Keys with which other systems send requests, clients and vendors to SampBidx. Without it every key stops working at once; the keys stay stored.", "key", ["super"], "full"),
  f("branding", "system", "Branding and Themes", "Organisation logo, name, theme and colours.", "palette", MGMT, "full"),
];

/** Part of every organisation without being named in its plan. Among them the Relationship Owner Directory, because every bid form asks for a person of it, and Client Contacts, without which a plan with Clients could save no contact person. The Console can still take each of them away, for everyone or for one organisation. */
export const STANDARD_FEATURES = ["client_workspaces", "vendor_workspaces", "external_release", "external_messages", "quick_calc", "quick_notes", "notes_share", "notes_files", "capture", "capture_record", "capture_share", "process_guide", "process_analytics", "process_config", "vendor_links", "company_logos", "currency_rates", "mail_inbox", "api_access", "feedback", "feedback_shortcut", "feedback_files", "rp_owners", "client_contacts"];

export const LEVEL_LABEL: Record<RoleLevel, string> = { super: "Super Admin", admin: "Admin", member: "Member" };

/** A feature as the Console has configured it (database row merged with the system definition). */
export interface ConsoleFeature extends FeatureDef {
  enabled: boolean;
  /** Console lock: clients still see it, with a lock, but nobody can use it. */
  locked: boolean;
  /** Set when the Console allows an organisation only some actions of the feature. */
  only?: AccessAction[];
}

/**
 * actions: only these, instead of everything the level includes.
 * until: ends by itself at this time; `then` is what applies afterwards (null: the role's access again).
 */
export interface Grant { level: AccessLevel; visibility: Visibility; actions?: AccessAction[]; until?: string; then?: Grant | null }
export type Grants = Record<string, Grant>;

/** actions is set only when a person has less than their level includes. */
export interface EffectiveFeature { key: string; level: AccessLevel; state: "active" | "locked" | "hidden" | "not_live"; reason?: string; actions?: AccessAction[]; until?: string; /** Taken away or lowered by the limits of the administrator above */ capped?: boolean }

/** The single actions behind an access entry. */
export const grantedActions = (key: string, e: { level: AccessLevel; actions?: AccessAction[] } | undefined): AccessAction[] => (!e || e.level === "none" ? [] : e.actions ? e.actions.filter((a) => actionsAt(key, e.level).includes(a)) : actionsAt(key, e.level));
/** Whether an action is open. A plain level leaves the decision to the level itself. */
export const allowsAction = (e: Pick<EffectiveFeature, "level" | "actions"> | undefined, a: AccessAction) => !!e && e.level !== "none" && (!e.actions || e.actions.includes(a));

/** What the Console allows one organisation at most, on top of its plan: { feature: { level, actions } }. */
export type FeatureLimits = Record<string, { level: AccessLevel; actions?: AccessAction[] }>;
export function limitCatalog(catalog: ConsoleFeature[], limits?: FeatureLimits | null): ConsoleFeature[] {
  if (!limits || !Object.keys(limits).length) return catalog;
  return catalog.map((f) => {
    const l = limits[f.key];
    if (!l) return f;
    const maxLevel = minLevel(f.maxLevel, l.level);
    return { ...f, maxLevel, ...(l.actions ? { only: l.actions.filter((a) => actionsAt(f.key, maxLevel).includes(a)) } : {}) };
  });
}

/** Leaves out temporary entries that have ended and puts back what applied before them. */
export function currentGrants(own: Grants | null | undefined, now = new Date()): Grants {
  const out: Grants = {};
  for (const [k, g0] of Object.entries(own ?? {})) {
    let g: Grant | null | undefined = g0;
    while (g?.until && new Date(g.until) <= now) g = g.then ?? null;
    if (g) out[k] = g;
  }
  return out;
}

/**
 * Computes what one person can do with every feature.
 * @param person null for the primary Super Admin, who has everything the organisation has. For another Super Admin
 *   `grants` holds only what was taken away or limited; for everybody else it holds what they were given.
 * @param above what the administrator above this person has. Nobody gets more than that.
 */
export function effectiveAccess(
  catalog: ConsoleFeature[],
  tenantAllocation: Iterable<string>,
  person: { level: RoleLevel; grants: Grants } | null,
  above?: Record<string, EffectiveFeature> | null,
): Record<string, EffectiveFeature> {
  const allocated = new Set(tenantAllocation);
  const out: Record<string, EffectiveFeature> = {};
  const byKey = new Map(catalog.map((c) => [c.key, c]));
  const role: RoleLevel = person ? person.level : "super";

  for (const feat of catalog) {
    const k = feat.key;
    const hidden = (reason: string, capped = false): EffectiveFeature => ({ key: k, level: "none", state: "hidden", reason, ...(capped ? { capped } : {}) });
    if (!feat.enabled) { out[k] = hidden("Switched off by the platform"); continue; }
    if (!allocated.has(k)) { out[k] = hidden("Not included in your plan"); continue; }
    if (feat.maxLevel === "none") { out[k] = hidden("Not released for your organisation"); continue; }
    if (!feat.levels.includes(role)) { out[k] = hidden("Not available for this role"); continue; }
    if (feat.locked) { out[k] = { key: k, level: "none", state: "locked", reason: "Locked by the platform" }; continue; }
    let level: AccessLevel = feat.maxLevel, actions = feat.only, until: string | undefined, capped = false;
    if (person) {
      const g = person.grants[k];
      if (g ? g.level === "none" || g.visibility === "hidden" : person.level !== "super") { out[k] = hidden("Not given to you"); continue; }
      if (g) {
        if (g.visibility === "locked") { out[k] = { key: k, level: "none", state: "locked", reason: "Locked by your organisation" }; continue; }
        level = minLevel(g.level, level); actions = both(actions, g.actions); until = g.until;
      }
      const up = above?.[k];
      // Features only Super Admins can have say nothing about the people below them, and the other way round.
      if (above && !up) { out[k] = hidden("The administrator above does not have this", true); continue; }
      if (up) {
        if (up.level === "none") { out[k] = hidden("The administrator above does not have this", true); continue; }
        if (rank(up.level) < rank(level) || (up.actions && (actions ?? actionsAt(k, level)).some((a) => !up.actions!.includes(a)))) capped = true;
        level = minLevel(level, up.level); actions = both(actions, up.actions);
      }
    }
    if (actions) { const t = tidyActions(k, grantedActions(k, { level, actions }), level); if (t.level === "none") { out[k] = hidden("Not given to you", capped); continue; } level = t.level; actions = t.actions; }
    out[k] = { key: k, level, state: feat.implemented ? "active" : "not_live", ...(actions ? { actions } : {}), ...(until ? { until } : {}), ...(capped ? { capped } : {}) };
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

const both = (a?: AccessAction[], b?: AccessAction[]) => (a && b ? a.filter((x) => b.includes(x)) : a ?? b);

/** Validates access for a role or for one person. */
export function validateGrants(catalog: ConsoleFeature[], tenantAllocation: Iterable<string>, level: RoleLevel, grants: Grants): GrantResult {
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
    else if (feat.only && g.actions && grantedActions(k, g).some((a) => !feat.only!.includes(a))) problems.push(`${feat.name}: your organisation has only ${feat.only.join(", ")}`);
  }
  return { ok: problems.length === 0, problems };
}

/** What a role starts with until a Super Admin changes it. */
export function defaultGrants(catalog: ConsoleFeature[], tenantAllocation: Iterable<string>, level: RoleLevel): Grants {
  const allocated = new Set(tenantAllocation);
  const adminDefaults: Record<string, AccessLevel> = { client_workspaces: "edit", vendor_workspaces: "edit", external_release: "full", external_messages: "edit", process_guide: "edit", process_analytics: "view", process_config: "view", feedback: "edit", feedback_shortcut: "view", feedback_files: "view", quick_calc: "view", quick_notes: "view", notes_share: "view", notes_files: "view", capture: "view", capture_record: "view", capture_share: "view", company_logos: "view", currency_rates: "full", mail_inbox: "full", bid_360: "view", bid_360_spec: "view", bid_360_commercial: "view", bid_360_email: "view", bid_360_team: "view", bid_360_ownership: "view", bid_360_progress: "view", bid_360_activity: "view", bid_360_documents: "view", bid_360_followups: "view", bid_360_outcome: "view", bid_360_actions: "view", bid_360_summary: "view", follow_up_policy: "view", follow_up_templates: "edit", follow_up_control: "edit", dashboard: "view", company_setup: "view", team_status: "view", work_status: "edit", team_profiles: "view", design_studio: "edit", bid_dashboard: "view", vendor_dashboard: "view", pm_dashboard: "view", tat: "edit", bi: "view", bi_overview: "view", bi_bids: "view", bi_vendors: "view", bi_costing: "view", bi_revenue: "view", bi_projects: "view", bi_tat: "view", bi_people: "view", bi_clients: "view", dashboard_export: "view", vendor_import: "edit", client_import: "edit", client_export: "view", vendor_export: "view", client_intelligence: "view", client_value: "view", client_ownership: "edit", vendor_performance: "view", vendor_ratings: "full", partner_classes: "edit", partner_rules: "view", bid_import: "edit", master_data: "full", master_import: "edit", rfqs: "full", rfq_assignment: "full", bids: "full", approvals: "full", clients: "edit", client_contacts: "full", client_terms: "edit", client_documents: "edit", vendor_terms: "edit", vendor_documents: "edit", vendors: "edit", view_selling: "view", view_margins: "view", team_performance: "view", users: "edit", audit: "view", appearance: "full", welcome_experience: "edit", languages: "full", notifications: "full", smtp: "edit", mailer: "edit", templates: "edit", terms: "view", pdf_documents: "edit", scheduling: "edit", samptrek: "view", client_onboarding: "edit", vendor_onboarding: "edit", procurement: "edit", rate_cards: "view", reports: "edit", follow_ups: "edit", industry_studio: "view", catalog: "edit", feasibility: "edit", client_portal: "edit", change_orders: "edit", contracts: "view", workflows: "view", rfq_override: "full", bulk_operations: "edit", vendor_coordination: "full", costing: "full", submissions: "full", follow_up_tasks: "full", workload: "view", client_history: "view", vendor_rate_history: "view", lost_analysis: "view", rp: "view", rp_people: "view", rp_portfolio: "view", rp_owners: "view", rp_ownership: "view", rp_targets: "view", rp_export: "view", emp_perf: "edit", emp_contribution: "view", emp_compare: "view", emp_reports: "view", emp_alerts: "view", emp_history: "view", emp_appraisals: "edit", emp_confidential: "view" };
  const memberDefaults: Record<string, AccessLevel> = { client_workspaces: "view", vendor_workspaces: "view", external_release: "edit", external_messages: "edit", process_guide: "edit", process_analytics: "view", feedback: "edit", feedback_shortcut: "view", feedback_files: "view", quick_calc: "view", quick_notes: "view", notes_share: "view", notes_files: "view", capture: "view", capture_record: "view", capture_share: "view", company_logos: "view", currency_rates: "full", mail_inbox: "full", bid_360: "view", bid_360_spec: "view", bid_360_commercial: "view", bid_360_email: "view", bid_360_team: "view", bid_360_ownership: "view", bid_360_progress: "view", bid_360_activity: "view", bid_360_documents: "view", bid_360_followups: "view", bid_360_outcome: "view", bid_360_actions: "view", bid_360_summary: "view", follow_up_templates: "view", dashboard: "view", team_status: "view", work_status: "view", team_profiles: "view", design_studio: "view", bid_dashboard: "view", vendor_dashboard: "view", pm_dashboard: "view", tat: "view", bi: "view", bi_bids: "view", bi_tat: "view", bi_people: "view", smtp: "edit", master_data: "edit", rfqs: "edit", bids: "edit", clients: "view", client_contacts: "edit", client_documents: "view", vendor_documents: "view", vendors: "view", view_selling: "view", templates: "view", terms: "view", pdf_documents: "view", appearance: "full", welcome_experience: "edit", languages: "full", notifications: "full", procurement: "view", reports: "view", follow_ups: "edit", catalog: "view", feasibility: "edit", client_portal: "view", vendor_coordination: "edit", costing: "edit", submissions: "edit", follow_up_tasks: "edit", client_history: "view", rp: "view", rp_export: "view",  client_intelligence: "view", vendor_performance: "view", vendor_ratings: "edit", emp_perf: "view", emp_contribution: "view", emp_alerts: "view", emp_history: "view", emp_appraisals: "view" };
  const d = level === "super" ? Object.fromEntries(catalog.map((f) => [f.key, f.maxLevel])) : level === "admin" ? adminDefaults : memberDefaults;
  const out: Grants = {};
  for (const feat of catalog) {
    if (!feat.enabled || !allocated.has(feat.key) || !feat.levels.includes(level)) continue;
    const want = d[feat.key];
    if (want && feat.maxLevel !== "none") out[feat.key] = { level: minLevel(want, feat.maxLevel), visibility: "visible" };
  }
  return out;
}

/** A role's access in one organisation: the built-in defaults with the Super Admin's changes on top. */
export function roleGrants(catalog: ConsoleFeature[], tenantAllocation: Iterable<string>, level: RoleLevel, stored?: Partial<Record<StaffLevel, Grants>> | null): Grants {
  return { ...defaultGrants(catalog, tenantAllocation, level), ...(level === "super" ? {} : stored?.[level] ?? {}) };
}

/** One person's access: their role's access with their individual changes on top. */
export const personGrants = (role: Grants, own?: Grants | null, now?: Date): Grants => ({ ...role, ...currentGrants(own, now) });

/** Whether one entry gives more than another, by level or by any single action. */
export function givesMore(key: string, want: { level: AccessLevel; actions?: AccessAction[] } | undefined, than: { level: AccessLevel; actions?: AccessAction[] } | undefined): boolean {
  if (!want || want.level === "none") return false;
  if (!than || !atLeast(than.level, want.level)) return true;
  if (!than.actions) return false;
  const has = grantedActions(key, than);
  return grantedActions(key, want).some((a) => !has.includes(a));
}

/** Features where `want` gives more than the giver has. An administrator can never hand out more than their own access. */
export function exceeds(giver: Record<string, EffectiveFeature>, want: Grants): string[] {
  return Object.entries(want).filter(([k, g]) => g.visibility === "visible" && givesMore(k, g, giver[k])).map(([k]) => k);
}

/** Brings an entry into its stored form: known actions only, and a level that fits them. Returns null for an unknown combination. */
export function cleanGrant(key: string, g: Grant, maxLevel: AccessLevel = "full"): Grant {
  if (g.level === "none" || g.visibility === "hidden" || (g.actions && !g.actions.length)) return { level: "none", visibility: "hidden", ...(g.until ? { until: g.until } : {}) };
  const t = g.actions ? tidyActions(key, g.actions, maxLevel) : { level: g.level };
  return { ...t, visibility: g.visibility, ...(g.until ? { until: g.until } : {}) };
}
export const sameAccess = (key: string, a?: { level: AccessLevel; actions?: AccessAction[]; state?: string }, b?: { level: AccessLevel; actions?: AccessAction[]; state?: string }) =>
  (a?.level ?? "none") === (b?.level ?? "none") && (a?.state === "locked") === (b?.state === "locked") && grantedActions(key, a).join() === grantedActions(key, b).join();

/** System features that were replaced and must be retired from existing databases. */
export const RETIRED_FEATURES = ["integrations", "industry_studio", "catalog", "workspace_chat"];

export function systemCatalog(): ConsoleFeature[] {
  return SYSTEM_FEATURES.map((s) => ({ ...s, enabled: true, locked: false }));
}
