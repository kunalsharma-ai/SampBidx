/**
 * What can be done inside a feature, one action at a time. A person normally gets a level (view, edit, full);
 * an administrator can choose single actions instead. Every action listed here is checked by the API
 * (apps/api/src/common/route-access.ts), and a test fails when one is listed that no address uses.
 */
import type { AccessLevel } from "./permissions";

export const ACCESS_ACTIONS = ["view", "create", "edit", "delete", "approve", "export", "import", "manage", "configure"] as const;
export type AccessAction = (typeof ACCESS_ACTIONS)[number];

export const ACTION_INFO: Record<AccessAction, { name: string; text: string }> = {
  view: { name: "View", text: "Open and read" },
  create: { name: "Create", text: "Add new records" },
  edit: { name: "Edit", text: "Change existing records" },
  delete: { name: "Delete", text: "Archive or remove records" },
  approve: { name: "Approve", text: "Approve, return or decide" },
  export: { name: "Export", text: "Download as a file" },
  import: { name: "Import", text: "Bring in records from a file or another system" },
  manage: { name: "Manage", text: "Assign, send, hand over and steer" },
  configure: { name: "Configure", text: "Change rules and settings" },
};

/** Clearer names for features whose actions mean something of their own. */
export const FEATURE_ACTION_INFO: Record<string, Partial<Record<AccessAction, { name: string; text: string }>>> = {
  client_workspaces: { view: { name: "View", text: "See the workspaces of clients, their figures and history" }, create: { name: "Create workspaces", text: "Open a workspace for one of the clients" }, edit: { name: "Edit workspaces", text: "Change details, modules, permissions and people" }, manage: { name: "Manage credentials", text: "Set passwords, send invitations, lock accounts, end sessions, suspend and reactivate" }, delete: { name: "Revoke access", text: "End the access of a workspace for good" } },
  vendor_workspaces: { view: { name: "View", text: "See the workspaces of vendors, their figures and history" }, create: { name: "Create workspaces", text: "Open a workspace for one of the vendors" }, edit: { name: "Edit workspaces", text: "Change details, modules, permissions and people" }, manage: { name: "Manage credentials", text: "Set passwords, send invitations, lock accounts, end sessions, suspend and reactivate" }, delete: { name: "Revoke access", text: "End the access of a workspace for good" } },
  external_release: { view: { name: "View releases", text: "See what was released to workspaces and what waits" }, create: { name: "Prepare", text: "Prepare a quotation or a vendor request and ask for its release" }, approve: { name: "Approve release", text: "Release it, or send it back with a reason" } },
  external_messages: { view: { name: "Read", text: "Read the messages with clients and vendors" }, create: { name: "Answer", text: "Write to clients and vendors in their workspaces" } },
  process_guide: { view: { name: "Read", text: "See people, stages and the way of the bids one can open" }, edit: { name: "Confirm stages", text: "Confirm, skip, block or reopen a stage by hand" } },
  process_config: { view: { name: "View", text: "See the workflows and their versions" }, create: { name: "Add workflows", text: "Make a workflow for an industry or service" }, edit: { name: "Change stages", text: "Save a new version of a workflow" }, manage: { name: "Move bids", text: "Move a bid to another version" }, delete: { name: "Retire workflows", text: "Take a workflow out of use and back" } },
  follow_up_policy: { view: { name: "View settings", text: "See the follow-up policy and its history" }, edit: { name: "Edit settings", text: "Change working days, times, permissions and closing rules" }, configure: { name: "Change intervals", text: "Change when follow-ups are due and how many there are" }, create: { name: "Create rules", text: "Add and change rules for kinds of bids and clients" } },
  follow_up_templates: { view: { name: "Use templates", text: "See and use the follow-up e-mails" }, edit: { name: "Modify templates", text: "Change the company's follow-up e-mails" }, create: { name: "Create templates", text: "Add follow-up e-mails" }, approve: { name: "Activate templates", text: "Switch follow-up e-mails on and off" }, delete: { name: "Delete templates", text: "Remove follow-up e-mails" } },
  rate_card_pricing: { view: { name: "Use rate cards", text: "Price a bid from the rate cards" }, edit: { name: "Change rates", text: "Change a rate or quantity by hand, with a reason" } },
  vendor_pricing: { view: { name: "View quotations", text: "See the vendor quotations of a bid" }, create: { name: "Ask vendors", text: "Choose a vendor and prepare a request" }, import: { name: "Ask several vendors", text: "Choose more than one vendor for a bid" }, manage: { name: "Send vendor e-mails", text: "Send requests, reminders and questions" }, edit: { name: "Record quotations", text: "Enter quotations and answers by hand" } },
  vendor_compare: { view: { name: "Compare quotations", text: "See the quotations side by side" }, export: { name: "Export", text: "Download a comparison as Excel, CSV or PDF" }, edit: { name: "Evaluate", text: "Give marks, write notes, shortlist and ask for revisions" }, configure: { name: "Scoring", text: "Change the weights and save scoring templates" }, approve: { name: "Select preferred", text: "Select a vendor, and choose or reject a quotation" } },
  vendor_links: { view: { name: "See links", text: "See the shared link of a request and how often it was opened" }, create: { name: "Create links", text: "Create, renew and share the link of a request" }, manage: { name: "Close links", text: "Change the expiry and close a shared link" } },
  bid_markup: { view: { name: "Open", text: "See how the price is built" }, edit: { name: "Apply markup", text: "Set markup, margin and contingency" } },
  follow_up_control: { view: { name: "View team", text: "See the figures of each person" }, manage: { name: "Manage assignments", text: "Give follow-ups to another person" }, edit: { name: "Override dates", text: "Change the date of any follow-up" }, approve: { name: "Pause and resume", text: "Pause and resume automatic follow-ups" }, configure: { name: "Manage escalations", text: "Decide when and to whom late follow-ups are reported" } },
  feedback: { view: { name: "Read", text: "Open the Feedback Centre and the own submissions" }, create: { name: "Send", text: "Send feedback" }, edit: { name: "Answer", text: "Answer, add information and reopen" }, delete: { name: "Withdraw", text: "Take back an own submission" } },
  feedback_manage: { view: { name: "Read", text: "See the feedback of the company" }, create: { name: "Answer", text: "Write to the person who sent it" }, edit: { name: "Change", text: "Change status and priority and write internal notes" }, manage: { name: "Assign", text: "Make somebody responsible" }, delete: { name: "Archive", text: "Archive and restore feedback" } },
};
export const actionInfo = (feature: string, a: AccessAction) => FEATURE_ACTION_INFO[feature]?.[a] ?? ACTION_INFO[a];

type Need = Partial<Record<AccessAction, AccessLevel>>;
const need = (e: Need): Need => ({ view: "view", ...e });

/** The actions of a feature and the lowest level that includes each of them. */
const TABLE: Record<string, Need> = {
  client_workspaces: need({ export: "view", create: "edit", edit: "edit", manage: "edit", delete: "full" }),
  vendor_workspaces: need({ export: "view", create: "edit", edit: "edit", manage: "edit", delete: "full" }),
  external_release: need({ create: "edit", approve: "full" }),
  external_messages: need({ create: "edit" }),
  process_guide: need({ edit: "edit" }),
  process_analytics: need({}),
  process_config: need({ create: "full", edit: "full", manage: "full", delete: "full" }),
  rfqs: need({ create: "edit", edit: "edit", delete: "full" }),
  rfq_assignment: need({ manage: "edit", configure: "full" }),
  rfq_override: need({ manage: "full" }),
  bulk_operations: need({ export: "view", edit: "edit" }),
  bids: need({ export: "view", create: "edit", edit: "edit", manage: "edit", configure: "edit", delete: "full", approve: "full" }),
  approvals: need({ approve: "full" }),
  procurement: need({ export: "view", create: "edit", edit: "edit", delete: "edit", manage: "edit", approve: "edit" }),
  pdf_documents: need({ export: "view", create: "edit" }),
  feasibility: need({ edit: "edit" }),
  change_orders: need({ create: "edit", edit: "edit", approve: "edit" }),
  vendor_coordination: need({ create: "edit", edit: "edit", delete: "edit" }),
  costing: need({ edit: "edit" }),
  bid_360_summary: need({ export: "view" }),
  rate_card_pricing: need({ edit: "edit" }),
  vendor_pricing: need({ create: "edit", import: "edit", manage: "edit", edit: "edit" }),
  vendor_compare: need({ approve: "edit", edit: "edit", export: "view", configure: "edit" }),
  vendor_links: need({ create: "edit", manage: "edit" }),
  bid_markup: need({ edit: "edit" }),
  submissions: need({ create: "edit", edit: "edit" }),
  clients: need({ create: "edit", edit: "edit", delete: "full" }),
  // Edit adds people, as whoever writes bids may do. Full also changes them, chooses primary and CC contacts and deactivates.
  client_contacts: need({ create: "edit", edit: "full", manage: "full", delete: "full" }),
  client_terms: need({ edit: "edit" }),
  client_documents: need({ create: "edit", edit: "edit", delete: "edit" }),
  vendor_terms: need({ edit: "edit" }),
  vendor_documents: need({ create: "edit", edit: "edit", delete: "edit" }),
  vendor_bank: need({ edit: "edit" }),
  vendors: need({ export: "view", create: "edit", edit: "edit", delete: "full", configure: "full" }),
  client_import: need({ import: "edit" }),
  bid_import: need({ import: "edit" }),
  master_import: need({ import: "edit" }),
  master_data: need({ create: "edit", edit: "full", delete: "full" }),
  permanent_delete: need({ delete: "view" }),
  vendor_import: need({ import: "edit", edit: "edit" }),
  client_export: need({ export: "view" }),
  vendor_export: need({ export: "view" }),
  client_ownership: need({ manage: "edit" }),
  vendor_ratings: need({ create: "edit", approve: "full" }),
  partner_classes: need({ edit: "edit" }),
  partner_rules: need({ configure: "edit" }),
  rate_cards: need({ export: "view", create: "edit", edit: "edit", delete: "edit", import: "edit", approve: "full" }),
  // Edit prepares clauses, templates and rules. Full publishes them, decides about exceptions, sends without terms (manage) and sets the engine up (configure).
  terms: need({ create: "edit", edit: "edit", delete: "edit", approve: "full", import: "full", manage: "full", configure: "full" }),
  contracts: need({ create: "edit", edit: "edit", delete: "full", approve: "edit" }),
  company_setup: need({ edit: "edit", configure: "full" }),
  users: need({ export: "view", create: "edit", edit: "edit", delete: "edit", manage: "edit", configure: "full" }),
  reports: need({ export: "view", create: "edit", edit: "edit", delete: "edit", manage: "edit" }),
  mailer: need({ manage: "edit", configure: "full" }),
  templates: need({ export: "view", create: "edit", edit: "edit", delete: "edit", import: "edit", approve: "edit" }),
  scheduling: need({ edit: "edit", manage: "edit", configure: "full" }),
  follow_ups: need({ create: "edit", edit: "edit" }),
  follow_up_tasks: need({ create: "edit", edit: "edit" }),
  follow_up_policy: need({ edit: "edit", create: "edit", configure: "edit" }),
  follow_up_templates: need({ create: "edit", edit: "edit", approve: "edit", delete: "full" }),
  follow_up_control: need({ manage: "edit", edit: "edit", approve: "edit", configure: "full" }),
  workflows: need({ create: "edit", edit: "edit", delete: "full" }),
  design_studio: need({ create: "edit", edit: "edit", delete: "edit", export: "view", configure: "full" }),
  smtp: need({ create: "edit", edit: "edit", delete: "edit", manage: "edit", configure: "full" }),
  sampforce: need({ import: "edit", manage: "edit", configure: "full" }),
  samptrek: need({ manage: "edit", configure: "full" }),
  sampconnect: need({ configure: "full" }),
  client_onboarding: need({ export: "view", create: "edit", edit: "edit", delete: "full", approve: "full" }),
  vendor_onboarding: need({ export: "view", create: "edit", edit: "edit", delete: "full", approve: "full" }),
  onboarding_connections: need({ create: "edit", edit: "edit", delete: "edit", import: "edit", configure: "full" }),
  client_portal: need({ create: "edit", delete: "edit" }),
  log_archive: need({ export: "view", manage: "edit", delete: "full", configure: "full" }),
  storage: need({ delete: "view" }),
  branding: need({ edit: "edit" }),
  tat: need({ manage: "edit", configure: "full", export: "view" }),
  team_status: need({}),
  work_status: need({ export: "view", manage: "edit", configure: "full" }),
  emp_perf: need({ manage: "edit" }),
  emp_contribution: need({}),
  emp_compare: need({}),
  emp_reports: need({ export: "view" }),
  emp_alerts: need({ configure: "full" }),
  emp_history: need({ export: "view" }),
  emp_appraisals: need({ export: "view", create: "edit", manage: "edit" }),
  emp_confidential: need({ create: "view" }),
  team_profiles: need({}),
  notifications: need({ configure: "full" }),
  welcome_experience: need({ configure: "edit" }),
  pm_dashboard: need({ export: "view", manage: "full" }),
  rp_owners: need({ create: "edit", edit: "edit", manage: "full" }),
  rp_ownership: need({ manage: "edit" }),
  rp_revenue: need({ create: "edit", delete: "full" }),
  rp_targets: need({ create: "edit", edit: "edit", delete: "edit" }),
  rp_commissions: need({ manage: "edit", configure: "full", approve: "full" }),
  rp_incentives: need({ create: "edit", edit: "edit", approve: "full" }),
  rp_ranking: need({ manage: "edit", configure: "full" }),
  rp_export: need({ export: "view" }),
  rp_export_money: need({ export: "view" }),
  feedback: need({ create: "edit", edit: "edit", delete: "edit" }),
  feedback_manage: need({ export: "view", create: "edit", edit: "edit", manage: "edit", delete: "full" }),
  api_access: need({ create: "edit", edit: "edit", delete: "edit" }),
};
const LOOK: Need = { view: "view" };

/** Actions a feature offers. Features added in the Console later, without a list of their own, offer what their highest level allows. */
export function featureActions(key: string, maxLevel: AccessLevel = "full"): AccessAction[] {
  const t = needsOf(key, maxLevel);
  return ACCESS_ACTIONS.filter((a) => t[a]);
}
const RANK: Record<AccessLevel, number> = { none: 0, view: 1, edit: 2, full: 3 };
export function needsOf(key: string, maxLevel: AccessLevel = "full"): Need {
  const t = TABLE[key] ?? LOOK;
  return Object.fromEntries(Object.entries(t).filter(([, l]) => RANK[l as AccessLevel] <= RANK[maxLevel])) as Need;
}
/** The lowest level that includes an action, or null when the feature does not have it. */
export const actionLevel = (key: string, a: AccessAction): AccessLevel | null => TABLE[key]?.[a] ?? (a === "view" ? "view" : null);
export const ACTION_FEATURES = Object.keys(TABLE);

/** The actions a level includes. */
export const actionsAt = (key: string, level: AccessLevel): AccessAction[] => (level === "none" ? [] : featureActions(key, level));
/** The level behind a set of single actions: the highest one of them needs. */
export function levelFor(key: string, actions: readonly AccessAction[]): AccessLevel {
  let out: AccessLevel = "none";
  for (const a of actions) { const l = actionLevel(key, a); if (l && RANK[l] > RANK[out]) out = l; }
  return out;
}
/** Keeps what the feature really has, adds View, and says null when the set is exactly a plain level. */
export function tidyActions(key: string, actions: readonly AccessAction[], maxLevel: AccessLevel = "full"): { level: AccessLevel; actions?: AccessAction[] } {
  const has = featureActions(key, maxLevel).filter((a) => a === "view" || actions.includes(a));
  if (!actions.length) return { level: "none" };
  const level = levelFor(key, has);
  return actionsAt(key, level).length === has.length ? { level } : { level, actions: has };
}
