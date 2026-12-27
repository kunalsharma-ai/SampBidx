import type { When } from "./bid360";
import type { OrgRole, RoleLevel } from "./permissions";

/**
 * Workflow & Process Guide: the way a bid takes through an organisation.
 *
 * A process is a list of stages an organisation can change; every change is a new version. A stage is finished by records of the
 * application (signals), never by a picture of it. Only a stage no module of SampBidx records is confirmed by hand, and that
 * confirmation is a record of its own. Everything that is drawn, counted or explained comes from here, so that the guide, the
 * single bid and the figures can never disagree.
 */

export const PROCESS_ROLE: Record<OrgRole, string> = { SUPER_ADMIN: "Super Admin", ADMIN: "Bid Manager", MEMBER: "Bid Executive" };

// ------------------------------------------------------------------ What the application records
/** `reset`: counts again from the start after the quotation was taken back for a revision. */
export const PROCESS_SIGNALS = {
  captured: { label: "Request entered", text: "The bid exists with its number.", group: "Request" },
  source_kept: { label: "Original request kept", text: "The client's text or files are stored with the bid.", group: "Request" },
  classified: { label: "Industry and service chosen", text: "An industry, service or project category is set.", group: "Request" },
  reviewed: { label: "Requirement reviewed", text: "Somebody saved the requirement review.", group: "Request" },
  feasibility: { label: "Feasibility checked", text: "The feasibility check or the technical feasibility in the review is filled in.", group: "Request" },
  assigned: { label: "Bid assigned", text: "The bid has a responsible person.", group: "Team" },
  opened: { label: "Opened by the responsible person", text: "The person opened the bid after it was assigned.", group: "Team" },
  vendor_asked: { label: "Vendors asked", text: "A request went to a vendor or a vendor contact was recorded.", group: "Vendors" },
  vendor_quoted: { label: "Vendor quotation received", text: "At least one vendor quotation is recorded.", group: "Vendors" },
  vendor_chosen: { label: "Vendor chosen", text: "A vendor was selected for the bid.", group: "Vendors" },
  costed: { label: "Costs entered", text: "A cost sheet or costing is saved.", group: "Quotation", reset: true },
  priced: { label: "Quotation priced", text: "Prices of the quotation are saved.", group: "Quotation", reset: true },
  approval_asked: { label: "Approval asked", text: "The quotation was handed in for approval.", group: "Quotation", reset: true },
  approved: { label: "Quotation approved", text: "An approver, or the approval policy, approved the quotation.", group: "Quotation", reset: true },
  sent: { label: "Quotation sent", text: "The mail server accepted the quotation, or a submission is recorded.", group: "Client", reset: true },
  followup_planned: { label: "Follow-up planned", text: "A follow-up is planned or done.", group: "Client" },
  followup_done: { label: "Client followed up", text: "A follow-up after the submission is finished.", group: "Client" },
  response: { label: "Client response recorded", text: "The client's answer or feedback is written down.", group: "Client" },
  negotiated: { label: "Negotiation recorded", text: "The bid was in negotiation, or an offer of the client is recorded.", group: "Client" },
  revised: { label: "Quotation revised", text: "The quotation was taken back and changed.", group: "Client" },
  decided: { label: "Result recorded", text: "Won, lost, cancelled or no bid is recorded.", group: "Result" },
  reason: { label: "Reason of the result recorded", text: "Why the bid was won or lost is written down.", group: "Result" },
  handover: { label: "Handed over to the project team", text: "The won bid is in SampTrek or was turned into a project.", group: "Result" },
  closed: { label: "Bid closed", text: "The bid has its final status.", group: "Result" },
} as const satisfies Record<string, { label: string; text: string; group: string; reset?: true }>;
export type ProcessSignal = keyof typeof PROCESS_SIGNALS;
export const PROCESS_SIGNAL_KEYS = Object.keys(PROCESS_SIGNALS) as ProcessSignal[];
const resets = (s: ProcessSignal) => "reset" in PROCESS_SIGNALS[s];

/** Information a stage can ask for. Read from the bid, never typed in here. */
export const PROCESS_INFO = {
  client: "Client", contact: "Contact person", description: "Description of the request", industry: "Industry", service: "Service or project category", deadline: "Submission deadline", countries: "Countries",
  specification: "Specification", budget: "Budget or estimated value", files: "Files of the client", owner: "Responsible person", price: "Quotation prices", terms: "Payment terms", reason: "Reason of the result",
} as const;
export type ProcessInfo = keyof typeof PROCESS_INFO;

/** The parts of SampBidx a stage happens in. The page shows only those a person can open. */
export const PROCESS_MODULES: Record<string, { label: string; path: string; feature: string }> = {
  new_bid: { label: "Add new bid", path: "/bids/new", feature: "bids" }, requests: { label: "RFQ management", path: "/bids/requests", feature: "rfqs" }, bids: { label: "Bids", path: "/bids", feature: "bids" },
  tasks: { label: "My tasks", path: "/tasks", feature: "rfqs" }, workload: { label: "Workload", path: "/workload", feature: "workload" }, clients: { label: "Client Dashboard", path: "/dashboards/clients", feature: "clients" },
  vendors: { label: "Vendor directory", path: "/vendors", feature: "vendors" }, vendor_requests: { label: "Vendor RFQs", path: "/vendors/requests", feature: "procurement" }, vendor_compare: { label: "Compare vendor quotations", path: "/vendors/compare", feature: "procurement" },
  rate_cards: { label: "Rate cards", path: "/rate-cards", feature: "rate_cards" }, approvals: { label: "Approvals", path: "/approvals", feature: "approvals" }, submissions: { label: "Submissions", path: "/submissions", feature: "submissions" }, email: { label: "Email", path: "/email", feature: "smtp" },
  follow_ups: { label: "Client follow-ups", path: "/follow-up-tasks", feature: "follow_up_tasks" }, projects: { label: "Won bids in SampTrek", path: "/projects", feature: "samptrek" }, project_status: { label: "Project status", path: "/dashboards/projects", feature: "pm_dashboard" },
  won_lost: { label: "Won and lost bids", path: "/analytics/won-lost", feature: "lost_analysis" }, performance: { label: "Productivity & Performance", path: "/productivity", feature: "emp_perf" }, terms: { label: "Terms & Conditions", path: "/terms", feature: "terms" }, contracts: { label: "Contracts", path: "/contracts", feature: "contracts" },
};

export const PROCESS_ICONS = ["inbox", "search", "user-check", "truck", "calculator", "shield", "send", "messages", "trophy", "chart", "file", "phone", "flask", "globe", "scale", "stamp", "wallet", "flag"] as const;
export const PROCESS_TONES = ["#2563eb", "#0891b2", "#7c3aed", "#0d9488", "#d97706", "#db2777", "#4f46e5", "#ea580c", "#16a34a", "#64748b"] as const;

// ------------------------------------------------------------------ Stages
export interface ProcessActivity { key: string; label: string; /** The record that shows it was done. Null: nothing in SampBidx records it. */ signal: ProcessSignal | null; roles: OrgRole[]; /** The stage is only finished with it */ needed: boolean }
export interface ProcessStage {
  key: string; name: string; description: string; icon: string; tone: string; enabled: boolean;
  /** Who is answerable for the stage */ roles: OrgRole[]; activities: ProcessActivity[];
  /** Must be there before the stage can be confirmed or the quotation handed in */ info: ProcessInfo[]; modules: string[];
  /** Stages that come first. Stages without a common order run side by side. */ after: string[];
  /** May be left out */ optional: boolean;
  /** A stage confirmed by hand also needs the yes of this role */ approval: "ADMIN" | "SUPER_ADMIN" | null;
  /** Hours after its start until it counts as delayed */ slaHours: number | null;
  /** Hours after that until somebody is told */ escalateHours: number | null; escalateTo: "ADMIN" | "SUPER_ADMIN";
  /** Has to be finished before a quotation is handed in for approval */ gate: boolean;
  onDelay: string; onReject: string;
}
export interface ProcessScope { industryKeys: string[]; serviceKeys: string[]; categories: string[] }
export const WHOLE_COMPANY: ProcessScope = { industryKeys: [], serviceKeys: [], categories: [] };

const E: OrgRole[] = ["MEMBER"], M: OrgRole[] = ["ADMIN"], EM: OrgRole[] = ["MEMBER", "ADMIN"], MS: OrgRole[] = ["ADMIN", "SUPER_ADMIN"];
const a = (key: string, label: string, signal: ProcessSignal | null, roles: OrgRole[], needed = false): ProcessActivity => ({ key, label, signal, roles, needed });
const stage = (key: string, name: string, icon: string, tone: string, roles: OrgRole[], after: string[], description: string, activities: ProcessActivity[], info: ProcessInfo[], modules: string[], onDelay: string, onReject: string, more: Partial<ProcessStage> = {}): ProcessStage =>
  ({ key, name, description, icon, tone, enabled: true, roles, activities, info, modules, after, optional: false, approval: null, slaHours: null, escalateHours: null, escalateTo: "ADMIN", gate: false, onDelay, onReject, ...more });

/** What every organisation starts with. As soon as somebody changes it, the changed version is the organisation's own. */
export const STANDARD_STAGES: ProcessStage[] = [
  stage("reception", "RFQ reception", "inbox", PROCESS_TONES[0], EM, [], "A client asks for a price. Whoever receives the request enters it, or pastes the e-mail and lets SampBidx read the details.", [
    a("receive", "Receive the RFQ and enter it", "captured", EM, true), a("keep", "Keep the client's original text and files", "source_kept", EM)],
  ["client", "deadline"], ["new_bid", "requests", "clients"], "Enter the request as soon as it arrives. The turnaround time starts with it.", "A request that does not fit is closed as No bid, with a reason."),
  stage("assessment", "Registration & assessment", "search", PROCESS_TONES[1], EM, ["reception"], "The request is put into the right industry and service, and somebody checks whether it can be done in time.", [
    a("classify", "Choose industry and service", "classified", EM, true), a("evaluate", "Evaluate the requirement", "reviewed", EM, true), a("feasible", "Check the feasibility", "feasibility", EM)],
  ["industry", "service", "description"], ["requests", "bids"], "Ask the client for what is missing right away. A clarification can be recorded on the bid.", "Not feasible: record No bid with the reason."),
  stage("assignment", "Bid assignment", "user-check", PROCESS_TONES[2], M, ["reception"], "A Bid Manager gives the bid to the person who will prepare it, with a deadline and instructions.", [
    a("assign", "Assign the work", "assigned", M, true), a("open", "Open the bid and start", "opened", E)],
  ["owner", "deadline"], ["workload", "requests", "tasks"], "The Bid Manager gives the bid to somebody with free capacity.", "A person who cannot take the bid tells the Bid Manager, who assigns it again."),
  stage("vendors", "Research & vendor coordination", "truck", PROCESS_TONES[3], E, ["assessment", "assignment"], "Where outside partners are needed, vendors are asked for prices and feasibility. This runs beside the costing.", [
    a("research", "Research and ask vendors", "vendor_asked", E), a("collect", "Coordinate vendors and collect quotations", "vendor_quoted", E, true), a("choose", "Choose the vendor", "vendor_chosen", EM)],
  ["countries", "specification"], ["vendors", "vendor_requests", "vendor_compare"], "Remind the vendor or ask another one.", "A vendor quotation that does not fit is rejected and another vendor is asked.", { optional: true }),
  stage("costing", "Costing & proposal", "calculator", PROCESS_TONES[4], E, ["assessment", "assignment"], "Rate cards, vendor prices and own costs become the price of the quotation.", [
    a("cost", "Prepare the costing", "costed", E), a("quote", "Prepare the quotation", "priced", E, true)],
  ["specification", "price"], ["bids", "rate_cards", "terms"], "Tell the Bid Manager early when a price is missing.", "The quotation comes back with a comment. Change it and hand it in again."),
  stage("approval", "Review & approval", "shield", PROCESS_TONES[5], MS, ["vendors", "costing"], "The quotation is checked by somebody else before the client sees it. Who decides follows the approval rules of the organisation.", [
    a("hand_in", "Hand in the proposal for review", "approval_asked", E), a("approve", "Review and approve the final submission", "approved", MS, true)],
  ["price", "terms"], ["approvals", "bids"], "The approver is reminded. An Admin can pass the decision on to a Super Admin.", "Returned or rejected: the responsible person changes the quotation and hands it in again. Every decision stays in the history."),
  stage("submission", "Client submission", "send", PROCESS_TONES[6], E, ["approval"], "The approved quotation goes to the client by e-mail or through the client's portal, and the next follow-up is planned.", [
    a("submit", "Send the quotation to the client", "sent", E, true), a("plan", "Plan the follow-up", "followup_planned", E)],
  ["contact"], ["submissions", "email", "follow_ups"], "Send an approved quotation the same day. Tell the client when the deadline cannot be kept.", "An e-mail that came back is sent again to a correct address."),
  stage("response", "Client response & negotiation", "messages", PROCESS_TONES[7], EM, ["submission"], "The client's answer is written down. Questions are answered, and a changed quotation goes through costing and approval again.", [
    a("follow", "Follow up with the client", "followup_done", E), a("answer", "Record the client's response", "response", EM, true), a("negotiate", "Negotiate", "negotiated", M), a("revise", "Revise the quotation", "revised", E)],
  [], ["follow_ups", "submissions", "email"], "Follow up again, and ask the client when a decision can be expected.", "The client wants changes: take the quotation back and revise it."),
  stage("outcome", "Outcome & project handover", "trophy", PROCESS_TONES[8], M, ["submission"], "The result is recorded. A won bid is handed over to the project team with its documents and prices.", [
    a("result", "Record won, lost, cancelled or no bid", "decided", EM, true), a("handover", "Hand over the won project", "handover", M)],
  [], ["bids", "projects", "project_status"], "Ask the client for the decision and record it.", "A lost bid is closed with its reason, so that everybody learns from it."),
  stage("closure", "Closure & performance", "chart", PROCESS_TONES[9], MS, ["outcome"], "The bid is closed. Turnaround time, conversion and contribution are worked out from what was recorded on the way.", [
    a("close", "Close the bid", "closed", MS, true), a("learn", "Record the reason of the result", "reason", EM)],
  ["reason"], ["won_lost", "performance"], "Record the reason of the result as long as it is fresh.", "A cancelled or declined bid can be opened again when the client returns."),
];

/** Older saved stages are completed and anything unknown is dropped, so that a stored version always can be read. */
const str = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const keyOf = (v: unknown) => (typeof v === "string" && /^[a-z][a-z0-9_-]{0,39}$/.test(v) ? v : "");
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const only = <T extends string>(v: unknown, known: readonly T[]) => [...new Set(arr(v).filter((x): x is T => known.includes(x as T)))];
const ROLES: OrgRole[] = ["SUPER_ADMIN", "ADMIN", "MEMBER"];
const hours = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 8760 ? v : null);
export function cleanStages(input: unknown): ProcessStage[] {
  const keys = new Set<string>();
  return arr(input).slice(0, 40).flatMap((x, i) => {
    const s = (x ?? {}) as Partial<ProcessStage>; const key = keyOf(s.key); if (!key || keys.has(key)) return []; keys.add(key); const seen = new Set<string>();
    return [{
      key, name: str(s.name, 60), description: str(s.description, 600), icon: (PROCESS_ICONS as readonly string[]).includes(s.icon as string) ? (s.icon as string) : "flag", tone: (PROCESS_TONES as readonly string[]).includes(s.tone as string) ? (s.tone as string) : PROCESS_TONES[i % PROCESS_TONES.length], enabled: s.enabled !== false,
      roles: only(s.roles, ROLES), info: only(s.info, Object.keys(PROCESS_INFO) as ProcessInfo[]), modules: only(s.modules, Object.keys(PROCESS_MODULES)), after: [...new Set(arr(s.after).map(keyOf).filter(Boolean))],
      activities: arr(s.activities).slice(0, 12).flatMap((y) => { const t = (y ?? {}) as Partial<ProcessActivity>; const k = keyOf(t.key), label = str(t.label, 120); if (!k || !label || seen.has(k)) return []; seen.add(k); const signal = t.signal && t.signal in PROCESS_SIGNALS ? t.signal : null; return [{ key: k, label, signal, roles: only(t.roles, ROLES), needed: !!t.needed && !!signal }]; }),
      optional: !!s.optional, approval: s.approval === "ADMIN" || s.approval === "SUPER_ADMIN" ? s.approval : null, slaHours: hours(s.slaHours), escalateHours: s.escalateHours === 0 ? 0 : hours(s.escalateHours), escalateTo: s.escalateTo === "SUPER_ADMIN" ? "SUPER_ADMIN" as const : "ADMIN" as const, gate: !!s.gate, onDelay: str(s.onDelay, 400), onReject: str(s.onReject, 400),
    }];
  });
}
/** Confirmed by a person, because no record of SampBidx shows it. */
export const byHand = (s: Pick<ProcessStage, "activities">) => !s.activities.some((x) => x.needed && x.signal);

/** What stands in the way of saving, in words a person can act on. */
export function processProblems(stages: ProcessStage[]): string[] {
  const out: string[] = [], by = new Map(stages.map((s) => [s.key, s])); const on = stages.filter((s) => s.enabled); const names = new Map<string, number>();
  if (on.length < 2) out.push("Keep at least two stages switched on.");
  for (const s of stages) {
    const name = s.name || "A stage without a name"; if (!s.name) out.push("Every stage needs a name."); else { const k = s.name.toLowerCase(); names.set(k, (names.get(k) ?? 0) + 1); if (names.get(k) === 2) out.push(`Two stages are called "${s.name}".`); }
    if (s.enabled && !s.roles.length) out.push(`${name}: choose who is responsible.`);
    for (const d of s.after) if (!by.has(d)) out.push(`${name}: it follows a stage that no longer exists.`); else if (d === s.key) out.push(`${name}: a stage cannot follow itself.`);
    if (s.escalateHours !== null && s.slaHours === null) out.push(`${name}: set the time limit before the escalation.`);
    if (s.gate && beforeApproval(s) === false) out.push(`${name}: a stage that approves, sends or closes the quotation cannot be asked for before the approval.`);
  }
  const busy = new Set<string>(), done = new Set<string>(); const circle = (k: string): boolean => { if (done.has(k)) return false; if (busy.has(k)) return true; busy.add(k); const hit = (by.get(k)?.after ?? []).filter((x) => x !== k).some(circle); busy.delete(k); done.add(k); return hit; };
  if (stages.some((s) => circle(s.key))) out.push("The stages follow each other in a circle. Check what comes first.");
  if (!out.length) { const gates = on.filter((s) => s.gate).map((s) => s.key), late = new Set(on.filter((s) => beforeApproval(s) === false).map((s) => s.key)), way = links(stages); for (const g of gates) { const up = above(way, g); if ([...up].some((k) => late.has(k))) out.push(`${by.get(g)!.name}: it can only start after the approval, so it cannot be asked for before it.`); } }
  return [...new Set(out)];
}
const LATE: ProcessSignal[] = ["approval_asked", "approved", "sent", "followup_done", "response", "negotiated", "revised", "decided", "reason", "handover", "closed"];
const beforeApproval = (s: ProcessStage) => !s.activities.some((x) => x.needed && x.signal && LATE.includes(x.signal));

/** What comes directly before each switched-on stage. A switched-off stage hands its own predecessors on. */
export function links(stages: ProcessStage[]): Map<string, string[]> {
  const by = new Map(stages.map((s) => [s.key, s])); const real = (k: string, seen: Set<string>): string[] => { const s = by.get(k); if (!s || seen.has(k)) return []; seen.add(k); return s.enabled ? [k] : s.after.flatMap((x) => real(x, seen)); };
  return new Map(stages.filter((s) => s.enabled).map((s) => [s.key, [...new Set(s.after.flatMap((x) => real(x, new Set([s.key]))))]]));
}
const above = (l: Map<string, string[]>, k: string) => { const out = new Set<string>(); const go = (x: string) => { for (const y of l.get(x) ?? []) if (!out.has(y)) { out.add(y); go(y); } }; go(k); return out; };
/** Stages in rows: what stands in one row can happen at the same time. */
export function processRows<T extends ProcessStage>(stages: T[]): T[][] {
  const l = links(stages), depth = new Map<string, number>(); const of = (k: string, seen: string[] = []): number => { if (depth.has(k)) return depth.get(k)!; if (seen.includes(k)) return 0; const d = Math.max(-1, ...(l.get(k) ?? []).map((x) => of(x, [...seen, k]))) + 1; depth.set(k, d); return d; };
  const rows: T[][] = []; for (const s of stages) if (s.enabled) (rows[of(s.key)] ??= []).push(s); return rows.filter(Boolean);
}
/** What can come next after a stage. */
export const nextStages = (stages: ProcessStage[], key: string) => { const l = links(stages); return stages.filter((s) => s.enabled && l.get(s.key)?.includes(key)); };

// ------------------------------------------------------------------ Which process and version a bid follows
export interface ProcessVersionRef { id: string | null; workflowId: string | null; number: number; at: Date | string; scope: ProcessScope }
export interface ProcessRef { id: string; isDefault: boolean; createdAt: Date | string; archivedAt: Date | string | null; /** Earlier times out of use */ pauses?: { from: Date | string; to: Date | string }[]; versions: ProcessVersionRef[] }
export interface BidKind { createdAt: Date | string; industryKey: string | null; serviceKeys: string[]; category: string | null }
export const STANDARD_VERSION: ProcessVersionRef = { id: null, workflowId: null, number: 0, at: new Date(0), scope: WHOLE_COMPANY };
/** How closely a scope fits, or -1. A service says more than a category, a category more than an industry. */
export function scopeFit(s: ProcessScope, b: BidKind): number {
  const same = (x: string, y: string) => x.toLowerCase() === y.toLowerCase();
  if (s.serviceKeys.length && !s.serviceKeys.some((k) => b.serviceKeys.includes(k))) return -1;
  if (s.categories.length && !s.categories.some((k) => !!b.category && same(k, b.category))) return -1;
  if (s.industryKeys.length && !s.industryKeys.some((k) => k === b.industryKey)) return -1;
  return (s.serviceKeys.length ? 4 : 0) + (s.categories.length ? 2 : 0) + (s.industryKeys.length ? 1 : 0);
}
/** The version that was in force when the bid was created. Later changes therefore never touch it. */
export function processFor(list: ProcessRef[], b: BidKind): ProcessVersionRef {
  const t = +new Date(b.createdAt); let best = STANDARD_VERSION, score = -1;
  for (const p of [...list].sort((x, y) => +new Date(x.createdAt) - +new Date(y.createdAt))) {
    if ((p.archivedAt && +new Date(p.archivedAt) <= t) || p.pauses?.some((x) => +new Date(x.from) <= t && t < +new Date(x.to))) continue;
    const v = [...p.versions].filter((x) => +new Date(x.at) <= t).sort((x, y) => y.number - x.number)[0]; if (!v) continue;
    const n = p.isDefault ? 0 : scopeFit(v.scope, b); if (n > score && (p.isDefault || n > 0)) { best = v; score = n; }
  }
  return best;
}

// ------------------------------------------------------------------ The progress of one bid
export interface ProcessMark { at: When; by: string | null; byName?: string | null; note?: string | null; n?: number }
export const MARK_ACTIONS = ["DONE", "APPROVED", "REJECTED", "SKIPPED", "BLOCKED", "REOPENED"] as const;
export type MarkAction = (typeof MARK_ACTIONS)[number];
export interface HandMark { stageKey: string; action: MarkAction; at: When; by: string; note: string | null }
export interface ProcessFacts {
  createdAt: When; signals: Partial<Record<ProcessSignal, ProcessMark | null>>;
  /** Signals that were there before the quotation was taken back, and have to be reached again */ again: ProcessSignal[];
  /** 1 for the first quotation */ round: number;
  onHold: ProcessMark | null; /** The last approval was refused and not asked for again */ returned: ProcessMark | null;
  negotiating: boolean; closed: boolean; result: string | null; /** Until when the quotation has to be sent */ deadline: When | null;
  info: ProcessInfo[]; marks: HandMark[];
}
export type StageState = "done" | "active" | "waiting" | "delayed" | "blocked" | "rejected" | "skipped" | "pending";
export const STAGE_STATE: Record<StageState, { label: string; tone: "ok" | "accent" | "info" | "bad" | "warn" | "neutral"; color: string }> = {
  done: { label: "Completed", tone: "ok", color: "#16a34a" }, active: { label: "In progress", tone: "accent", color: "#2563eb" }, waiting: { label: "Waiting for approval", tone: "info", color: "#7c3aed" }, delayed: { label: "Delayed", tone: "bad", color: "#dc2626" },
  blocked: { label: "Blocked", tone: "warn", color: "#b45309" }, rejected: { label: "Returned", tone: "bad", color: "#be185d" }, skipped: { label: "Skipped", tone: "neutral", color: "#94a3b8" }, pending: { label: "Not started", tone: "neutral", color: "#64748b" },
};
export interface StageProgress { key: string; state: StageState; startedAt: When | null; doneAt: When | null; doneBy: string | null; note: string | null; dueAt: When | null; late: boolean; /** Hours from start to end, or until now */ hours: number | null; round: number; byHand: boolean; missing: ProcessInfo[]; activities: { key: string; done: boolean; at: When | null; by: string | null; byName: string | null; n: number }[] }
export interface ProcessProgress { stages: StageProgress[]; percent: number; /** Stages somebody has to work on now */ current: string[]; delayed: boolean }
const OPEN: StageState[] = ["active", "waiting", "delayed", "blocked", "rejected"];
export const isOpenState = (s: StageState) => OPEN.includes(s);
const H = 3600_000, ms = (d: When) => +new Date(d);

/**
 * The stages of a bid from its records.
 *  - done: every needed activity is recorded, or the stage was confirmed by hand (and approved, where that is asked for)
 *  - skipped: left out by a person, or a later stage is finished although nobody recorded this one
 *  - active: everything before it is behind the bid. Several stages can be active at the same time.
 *  - an optional stage nobody started stays "not started" and holds nothing up
 */
export function processProgress(all: ProcessStage[], f: ProcessFacts, now: Date = new Date()): ProcessProgress {
  const stages = all.filter((s) => s.enabled), l = links(all), sent = f.signals.sent;
  const own = new Map(stages.map((s) => {
    const acts = s.activities.map((x) => { const m = x.signal ? f.signals[x.signal] ?? null : null; return { key: x.key, done: !!m, at: m?.at ?? null, by: m?.by ?? null, byName: m?.byName ?? null, n: m ? m.n ?? 1 : 0 }; });
    const need = s.activities.filter((x) => x.needed && x.signal), hand = byHand(s); const marks = f.marks.filter((m) => m.stageKey === s.key).sort((x, y) => ms(x.at) - ms(y.at)); const last = marks.at(-1) ?? null;
    const recorded = !hand && need.every((x) => f.signals[x.signal!]); const ends = need.map((x) => f.signals[x.signal!]).filter((x): x is ProcessMark => !!x).sort((x, y) => ms(y.at) - ms(x.at))[0] ?? null;
    const confirmed = hand && (last?.action === "APPROVED" || (last?.action === "DONE" && !s.approval)) ? last : null;
    const talking = f.negotiating && !f.closed && s.activities.some((x) => x.signal === "negotiated");
    const done = talking ? null : recorded ? { at: ends!.at, by: ends!.by, note: ends!.note ?? null } : confirmed ? { at: confirmed.at, by: confirmed.by, note: confirmed.note } : null;
    const redo = !recorded && need.some((x) => f.again.includes(x.signal!));
    return [s.key, { s, acts, last, done, redo, talking, begun: talking || acts.some((x) => x.done), hand }] as const;
  }));
  const below = new Set<string>(); for (const s of stages) if (own.get(s.key)!.done) for (const k of above(l, s.key)) below.add(k);
  const order = processRows(all).flat(), res = new Map<string, StageProgress>();
  for (const s of order) {
    const o = own.get(s.key)!, before = (l.get(s.key) ?? []).map((k) => res.get(k)).filter((x): x is StageProgress => !!x);
    const free = before.every((b) => b.state === "done" || b.state === "skipped" || (b.state === "pending" && own.get(b.key)!.s.optional)); const ends = before.map((b) => b.doneAt).filter((x): x is When => !!x).map(ms);
    let startedAt: When | null = ends.length ? new Date(Math.max(...ends)) : f.createdAt; if (o.last?.action === "REOPENED" && ms(o.last.at) > ms(startedAt)) startedAt = o.last.at;
    const quoteStage = !sent && s.activities.every((x) => !x.needed || !x.signal || !["followup_done", "response", "negotiated", "revised", "decided", "closed", "handover", "reason"].includes(x.signal)) && !above(l, s.key).has(stages.find((x) => x.activities.some((y) => y.signal === "sent" && y.needed))?.key ?? "");
    const dues = [s.slaHours !== null ? ms(startedAt) + s.slaHours * H : null, quoteStage && f.deadline ? ms(f.deadline) : null].filter((x): x is number => x !== null); const due = dues.length ? Math.min(...dues) : null;
    let state: StageState, note: string | null = null; const manual = o.last?.action;
    if (o.done) { state = "done"; note = o.done.note; }
    else if (manual === "SKIPPED") { state = "skipped"; note = o.last!.note; }
    else if (f.closed) state = "skipped";
    else if (below.has(s.key) && !o.redo && !o.talking && !(s.gate && !sent)) state = "skipped"; // what the organisation insists on is never passed over in silence
    else if (!free && !o.redo && !o.talking) state = "pending";
    else if (s.optional && !o.begun && !manual) state = "pending";
    else if (f.onHold) { state = "blocked"; note = f.onHold.note ?? "On hold"; }
    else if (manual === "BLOCKED") { state = "blocked"; note = o.last!.note; }
    else if (f.returned && s.activities.some((x) => x.signal === "approved")) { state = "rejected"; note = f.returned.note ?? null; }
    else if (manual === "REJECTED") { state = "rejected"; note = o.last!.note; }
    else if ((manual === "DONE" && s.approval) || (f.signals.approval_asked && !f.signals.approved && s.activities.some((x) => x.signal === "approved" && x.needed))) state = due !== null && due < +now ? "delayed" : "waiting";
    else state = due !== null && due < +now ? "delayed" : "active";
    const started = state === "pending" || (state === "skipped" && !o.begun) ? null : startedAt; const doneAt = o.done?.at ?? null;
    const at = started ? Math.min(ms(started), ...(doneAt ? [ms(doneAt)] : [])) : null;
    res.set(s.key, { key: s.key, state, startedAt: at === null ? null : new Date(at), doneAt, doneBy: o.done?.by ?? null, note, dueAt: due === null || state === "skipped" ? null : new Date(due), late: !!doneAt && s.slaHours !== null && ms(doneAt) > ms(startedAt) + s.slaHours * H, hours: at === null ? null : Math.max(0, Math.round((((doneAt ? ms(doneAt) : +now) - at) / H) * 10) / 10), round: o.redo || (f.round > 1 && s.activities.some((x) => x.signal && resets(x.signal))) ? f.round : 1, byHand: o.hand, missing: s.info.filter((k) => !f.info.includes(k)), activities: o.acts });
  }
  const list = stages.map((s) => res.get(s.key)!); const count = list.filter((x) => x.state !== "skipped" && !(x.state === "pending" && own.get(x.key)!.s.optional)); const current = list.filter((x) => isOpenState(x.state)).map((x) => x.key);
  return { stages: list, percent: f.closed ? 100 : count.length ? Math.round((count.filter((x) => x.state === "done").length / count.length) * 100) : 0, current, delayed: list.some((x) => x.state === "delayed") };
}
/** Why a stage cannot be confirmed yet, or null. */
export function confirmProblem(stages: ProcessStage[], p: ProcessProgress, key: string): string | null {
  const s = stages.find((x) => x.key === key && x.enabled), now = p.stages.find((x) => x.key === key); if (!s || !now) return "This stage is not part of the process of this bid.";
  if (!now.byHand) return "This stage is finished by the records of the bid. Do the work in its module and it changes by itself.";
  const name = (k: string) => stages.find((x) => x.key === k)?.name ?? k; const open = (links(stages).get(key) ?? []).filter((k) => { const x = p.stages.find((y) => y.key === k); return x && x.state !== "done" && x.state !== "skipped" && !(x.state === "pending" && stages.find((y) => y.key === k)?.optional); });
  if (open.length) return `First finish: ${open.map(name).join(", ")}.`; if (now.missing.length) return `Still missing on the bid: ${now.missing.map((k) => PROCESS_INFO[k]).join(", ")}.`; return null;
}
/** What the process of a bid still asks for before its quotation may be handed in for approval. */
export function gateProblems(stages: ProcessStage[], p: ProcessProgress): string[] {
  return stages.filter((s) => s.enabled && s.gate).flatMap((s) => { const x = p.stages.find((y) => y.key === s.key)!; if (x.state === "skipped") return []; return x.state !== "done" ? [`"${s.name}" is not finished`] : x.missing.length ? [`"${s.name}" needs ${x.missing.map((k) => PROCESS_INFO[k].toLowerCase()).join(", ")}`] : []; });
}

// ------------------------------------------------------------------ Getting Started
/** `proof`: a record of the application finishes the step. Without one the person confirms that they read it. */
export interface GuideStep { key: string; title: string; text: string; where: string; path: string; feature: string | null; /** Needs more than looking */ edit?: boolean; levels: RoleLevel[]; proof: string | null; icon: string }
const ANY: RoleLevel[] = ["super", "admin", "member"], MGMT: RoleLevel[] = ["super", "admin"];
const g = (key: string, title: string, text: string, where: string, path: string, feature: string | null, levels: RoleLevel[], proof: string | null, icon: string, edit = false): GuideStep => ({ key, title, text, where, path, feature, levels, proof, icon, ...(edit ? { edit } : {}) });
export const GUIDE_STEPS: GuideStep[] = [
  g("profile", "Introduce yourself", "Add your photo and a few words, so that colleagues know who you are.", "Home > My Profile", "/profile", null, ANY, "You saved your profile", "user"),
  g("navigate", "Find your way around", "The menu on the left holds every module you can use, in eight coloured sections, one for each subject. Ctrl+K jumps to any page by its name.", "Menu", "", null, ANY, null, "compass"),
  g("modules", "See your modules", "My access lists what you can open and do. Ask for more there when something is missing.", "Home > My Profile > My access", "/access/mine", null, ANY, null, "key"),
  g("process", "Understand how a bid moves", "Look at the stages from the request to the project, and who is responsible for each of them.", "Home > Workflow & Process Guide", "/guide/workflow", "process_guide", ANY, null, "route"),
  g("open_bid", "Open an assigned bid", "Your bids are under My bids. Opening one tells your manager that you have seen it.", "Bids & Projects > My bids", "/bids", "rfqs", ["member"], "You opened a bid assigned to you", "inbox"),
  g("team", "Add your people", "Invite Super Admins, Bid Managers and Bid Executives. They get an e-mail and choose their own password.", "Administration > Users & members", "/people", "users", ["super"], "You added a colleague", "users", true),
  g("first_bid", "Enter a bid", "Paste the client's e-mail or fill in the form. SampBidx gives the bid its number and starts the turnaround time.", "Bids & Projects > Add new bid", "/bids/new", "bids", ANY, "You created a bid", "plus", true),
  g("assign", "Assign a bid", "Give the bid to a Bid Executive with a deadline and instructions. Workload shows who has room.", "Bids & Projects > Workload & assignment", "/workload", "rfq_assignment", MGMT, "You assigned a bid", "user-check", true),
  g("review", "Review the requirement", "Open Requirement review on the bid and say whether everything is clear and feasible.", "On the bid", "/tasks", "rfqs", ["member"], "You reviewed a requirement or moved a bid on", "search", true),
  g("vendors", "Know clients and vendors", "The directories hold contacts, terms and history. Vendors are asked for prices from inside the bid.", "The sections Clients and Vendors", "/vendors", "vendors", ANY, null, "truck"),
  g("quote", "Prepare a quotation", "Enter prices from a rate card or a vendor quotation on the Pricing tab of the bid.", "On the bid > Pricing", "/bids", "bids", ["member"], "You saved prices of a bid", "calculator", true),
  g("approve", "Decide about a quotation", "Quotations that wait for you are under Approvals. Approve them, or return them with a comment.", "Bids & Projects > Approvals", "/approvals", "approvals", MGMT, "You decided about a quotation", "shield", true),
  g("hand_in", "Hand in finished work", "Submit for approval sends the quotation to your approver. After the approval it goes to the client.", "On the bid > Quotation", "/submissions", "bids", ["member"], "You handed in a quotation for approval", "send", true),
  g("follow", "Keep an eye on deadlines", "Follow-ups and deadlines are listed with their date. Finish a follow-up with its result.", "Bids & Projects > Follow-Up Center", "/follow-up-tasks", "follow_up_tasks", ANY, "You finished a follow-up", "calendar", true),
  g("notifications", "Watch your notifications", "The bell tells you about new work, decisions and deadlines.", "Home > Notifications", "/notifications", "notifications", ANY, "You read a notification", "bell"),
  g("talk", "Talk to your team", "Write a comment on a bid. The people you mention are told at once.", "On the bid > Discussion", "/bids", "rfqs", ANY, "You wrote a comment on a bid", "messages"),
];

/** What a role does, said by the process itself: the activities it carries in each stage. */
export function dutiesOf(stages: ProcessStage[], role: OrgRole): { key: string; name: string; icon: string; tone: string; lead: boolean; activities: string[] }[] {
  return stages.filter((s) => s.enabled).map((s) => ({ key: s.key, name: s.name, icon: s.icon, tone: s.tone, lead: s.roles.includes(role), activities: s.activities.filter((x) => (x.roles.length ? x.roles : s.roles).includes(role)).map((x) => x.label) })).filter((s) => s.lead || s.activities.length);
}

// ------------------------------------------------------------------ Who reports to whom
export interface OrgPerson { id: string; role: OrgRole; managedById: string | null; teamId: string | null }
/** `recorded`: set on the account. `team`: the Bid Manager who looks after the team. `organisation`: directly below the Super Admins. */
export type ReportBasis = "recorded" | "team" | "organisation" | "top";
export function reportingLines(people: OrgPerson[], teamAdminsOf: (teamId: string | null) => string[], primaryId: string | null): Map<string, { to: string | null; basis: ReportBasis }> {
  const by = new Map(people.map((p) => [p.id, p])); const supers = people.filter((p) => p.role === "SUPER_ADMIN"); const top = primaryId && by.has(primaryId) ? primaryId : supers[0]?.id ?? null;
  const RANK: Record<OrgRole, number> = { SUPER_ADMIN: 0, ADMIN: 1, MEMBER: 2 };
  const out = new Map(people.map((p): [string, { to: string | null; basis: ReportBasis }] => {
    if (p.id === top) return [p.id, { to: null, basis: "top" }];
    const m = p.managedById && p.managedById !== p.id ? by.get(p.managedById) : null; if (m && RANK[m.role] <= RANK[p.role] && !(p.role === "MEMBER" && m.role === "SUPER_ADMIN" && teamAdminsOf(p.teamId).length)) return [p.id, { to: m.id, basis: "recorded" }];
    if (p.role === "MEMBER") { const t = teamAdminsOf(p.teamId).find((x) => by.has(x) && x !== p.id); if (t) return [p.id, { to: t, basis: "team" }]; }
    return [p.id, { to: top, basis: "organisation" }];
  }));
  // Two people recorded above each other would never be drawn: such a pair hangs below the top.
  for (const p of people) { const seen = new Set([p.id]); let x = out.get(p.id)!.to; while (x) { if (seen.has(x)) { out.set(p.id, { to: p.id === top ? null : top, basis: "organisation" }); break; } seen.add(x); x = out.get(x)?.to ?? null; } }
  return out;
}
