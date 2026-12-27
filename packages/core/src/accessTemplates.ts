import type { AccessAction } from "./accessActions";
import { BID360_FEATURES } from "./bid360";
import { cleanGrant, defaultGrants, givesMore, grantedActions, minLevel, type AccessLevel, type ConsoleFeature, type EffectiveFeature, type Grants, type RoleLevel } from "./permissions";

/** Ready-made roles. They are recipes: what really applies is cut to the plan and to the administrator who uses them. */
export interface AccessTemplateDef { key: string; name: string; description: string; icon: string; tone: string; role: RoleLevel; access: Grants }

type Short = AccessLevel | AccessAction[];
const make = (m: Record<string, Short>): Grants => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, cleanGrant(k, typeof v === "string" ? { level: v, visibility: "visible" } : { level: "full", visibility: "visible", actions: v })]));
const BASICS: Record<string, Short> = { dashboard: "view", process_guide: "edit", process_analytics: "view", appearance: "full", welcome_experience: "edit", languages: "full", notifications: ["view"] };

/** The 360° dashboard of a bid, for roles that open bids. Prices, costs and margins follow their own rights. */
const BID_360: Record<string, Short> = Object.fromEntries(BID360_FEATURES.map((k) => [k, "view"]));

export const ACCESS_TEMPLATES: AccessTemplateDef[] = [
  { key: "full_admin", name: "Full Access Administrator", description: "Everything an Admin can have, including people and access. Permanent Delete is given separately.", icon: "shield", tone: "#6366f1", role: "admin", access: {} },
  { key: "limited_admin", name: "Limited Access Administrator", description: "Looks after people and bids. No prices behind the bid, no exports, no settings.", icon: "user-cog", tone: "#0ea5e9", role: "admin",
    access: make({ ...BASICS, ...BID_360, work_status: "view", emp_perf: "view", emp_contribution: "view", emp_alerts: "view", emp_history: "view", users: ["view", "create", "edit"], rfqs: "edit", rfq_assignment: "edit", bids: ["view", "create", "edit"], clients: ["view", "create", "edit"], client_contacts: "full", client_documents: "view", master_data: "edit", vendors: "view", bid_dashboard: "view", tat: "view", team_performance: "view", workload: "view", follow_up_tasks: "edit", audit: "view" }) },
  { key: "bid_manager", name: "Bid Manager", description: "Runs bids from request to result, assigns the team and approves quotations.", icon: "file-text", tone: "#f59e0b", role: "admin",
    access: make({ ...BASICS, ...BID_360, work_status: "edit", emp_perf: "edit", emp_contribution: "view", emp_compare: "view", emp_reports: "view", emp_alerts: "view", emp_history: "view", emp_appraisals: "edit", emp_confidential: "view", bid_dashboard: "view", tat: "edit", dashboard_export: "view", rfqs: "full", rfq_assignment: "full", rfq_override: "full", bulk_operations: "edit", bid_import: "edit", bids: "full", approvals: "full", clients: "edit", client_contacts: "full", client_terms: "view", client_documents: "edit", client_import: "edit", master_data: "full", vendors: "view", view_selling: "view", view_costs: "view", view_margins: "view", costing: "full", rate_card_pricing: "edit", procurement: "full", vendor_pricing: "edit", vendor_compare: "edit", vendor_links: "edit", bid_markup: "edit", vendor_coordination: "full", submissions: "full", follow_up_tasks: "full", follow_ups: "edit", follow_up_policy: "view", follow_up_templates: "edit", follow_up_control: "edit", pdf_documents: "edit", smtp: "edit", mailer: "edit", templates: "edit", terms: "view", rate_cards: "view", feasibility: "edit", team_performance: "view", workload: "view", client_history: "view", lost_analysis: "view", bi: "view", bi_overview: "view", bi_bids: "view", bi_tat: "view", bi_people: "view", bi_clients: "view", reports: "edit", design_studio: "view", rp: "view", rp_people: "view", rp_portfolio: "view", rp_ownership: "view", rp_export: "view" }) },
  { key: "bid_executive", name: "Bid Executive", description: "Works on assigned bids: create, price, submit and follow up. Approves nothing.", icon: "file-text", tone: "#f97316", role: "member",
    access: make({ ...BASICS, ...BID_360, work_status: "view", emp_perf: "view", emp_contribution: "view", emp_alerts: "view", emp_history: "view", emp_appraisals: "view", bid_dashboard: "view", tat: "view", rfqs: "edit", bids: ["view", "create", "edit", "manage"], master_data: "edit", clients: "view", client_contacts: "edit", client_documents: "view", vendors: "view", view_selling: "view", costing: "edit", rate_card_pricing: "view", vendor_coordination: "edit", submissions: "edit", follow_up_tasks: "edit", follow_ups: "edit", follow_up_templates: "view", pdf_documents: "view", smtp: "edit", templates: "view", feasibility: "edit", client_history: "view", design_studio: "view", rp: "view", rp_export: "view" }) },
  { key: "vendor_manager", name: "Vendor Manager", description: "Vendor directory, requests, costings, orders and performance.", icon: "truck", tone: "#10b981", role: "admin",
    access: make({ ...BASICS, rfqs: "view", vendor_dashboard: "view", vendors: "full", vendor_terms: "edit", vendor_documents: "edit", vendor_import: "edit", master_data: "edit", procurement: "full", bids: ["view"], vendor_pricing: "edit", vendor_compare: "view", vendor_links: "edit", view_costs: "view", vendor_rate_history: "view", vendor_coordination: "full", vendor_onboarding: "edit", rate_cards: "view", dashboard_export: "view", bi: "view", bi_vendors: "view", smtp: "edit" }) },
  { key: "finance_user", name: "Finance User", description: "Sees prices, costs, margins and revenue, and downloads reports. Changes no bids.", icon: "calculator", tone: "#14b8a6", role: "member",
    access: make({ ...BASICS, ...BID_360, rfqs: "view", bids: ["view", "export"], clients: "view", client_contacts: "view", client_terms: "view", client_documents: "view", vendor_terms: "view", vendor_documents: "view", vendors: "view", view_selling: "view", view_costs: "view", view_margins: "view", costing: "view", procurement: "view", contracts: "view", rate_cards: "view", bi: "view", bi_costing: "view", bi_revenue: "view", reports: ["view", "export"], dashboard_export: "view", rp: "view", rp_revenue: "edit", rp_export: "view" }) },
  { key: "project_viewer", name: "Project Viewer", description: "Follows projects and won bids. Reads only.", icon: "folder", tone: "#8b5cf6", role: "member",
    access: make({ ...BASICS, ...BID_360, pm_dashboard: "view", samptrek: "view", rfqs: "view", bids: ["view"], bi: "view", bi_projects: "view" }) },
  { key: "custom_member", name: "Custom Member", description: "Starts with the basics only. Add the modules this person needs.", icon: "user-plus", tone: "#64748b", role: "member", access: make(BASICS) },
];

/** Rights that no ready-made role contains: somebody gives them on purpose. */
const BY_HAND = ["permanent_delete", "vendor_bank"];

/**
 * A template as complete access for one person: what it does not mention is off. Cut to what the organisation has, what the
 * role can hold and what the giver has.
 */
export function templateGrants(catalog: ConsoleFeature[], allocation: Iterable<string>, role: RoleLevel, access: Grants, everything: boolean, giver?: Record<string, EffectiveFeature> | null): { access: Grants; cut: string[] } {
  const allocated = new Set(allocation);
  const base = everything ? Object.fromEntries(Object.entries(defaultGrants(catalog, allocated, "super")).filter(([k]) => !BY_HAND.includes(k) && catalog.find((f) => f.key === k)?.levels.includes(role))) : access;
  const out: Grants = {}; const cut: string[] = [];
  for (const f of catalog) {
    if (!f.enabled || !allocated.has(f.key) || !f.levels.includes(role) || f.maxLevel === "none") { if (!everything && base[f.key]) cut.push(f.key); continue; }
    const want = base[f.key];
    if (!want || want.level === "none" || want.visibility === "hidden") { out[f.key] = { level: "none", visibility: "hidden" }; continue; }
    let g = cleanGrant(f.key, { ...want, level: minLevel(want.level, f.maxLevel), ...(want.actions || f.only ? { actions: grantedActions(f.key, want).filter((a) => !f.only || f.only.includes(a)) } : {}) }, f.maxLevel);
    const mine = giver?.[f.key];
    if (giver && givesMore(f.key, g, mine)) {
      if (!everything) cut.push(f.key);
      g = !mine || mine.level === "none" ? { level: "none", visibility: "hidden" } : cleanGrant(f.key, { level: minLevel(g.level, mine.level), visibility: "visible", actions: grantedActions(f.key, g).filter((a) => grantedActions(f.key, mine).includes(a)) }, minLevel(g.level, mine.level));
    }
    out[f.key] = g;
  }
  return { access: out, cut };
}
