import Decimal from "decimal.js";

/**
 * Bid operations rules shared by the API and the web app: RFQ lifecycle, priorities, duplicate scoring,
 * workload, approval policy, project costing, pasted e-mails and the lists used on forms.
 * Everything here is deterministic: written rules and arithmetic, no models and no outside services.
 */

// ------------------------------------------------------------------ Lifecycle
export const RFQ_STAGES = [
  "RECEIVED", "REGISTERED", "INITIAL_REVIEW", "UNASSIGNED", "ASSIGNED", "REQUIREMENT_ANALYSIS", "VENDOR_COORDINATION", "AWAITING_VENDOR",
  "COSTING", "QUOTATION_PREP", "AWAITING_APPROVAL", "APPROVED", "SUBMITTED", "AWAITING_CLIENT", "NEGOTIATION", "WON", "LOST", "CANCELLED", "NO_BID", "ON_HOLD",
] as const;
export type RfqStage = (typeof RFQ_STAGES)[number];

export const RFQ_STAGE_LABELS: Record<RfqStage, string> = {
  RECEIVED: "Received", REGISTERED: "Registered", INITIAL_REVIEW: "Under initial review", UNASSIGNED: "Unassigned", ASSIGNED: "Assigned",
  REQUIREMENT_ANALYSIS: "Requirement analysis", VENDOR_COORDINATION: "Vendor coordination", AWAITING_VENDOR: "Awaiting vendor quotation", COSTING: "Costing preparation",
  QUOTATION_PREP: "Quotation preparation", AWAITING_APPROVAL: "Awaiting approval", APPROVED: "Approved for submission", SUBMITTED: "Bid submitted",
  AWAITING_CLIENT: "Awaiting client response", NEGOTIATION: "Negotiation", WON: "Won", LOST: "Lost", CANCELLED: "Cancelled", NO_BID: "No bid", ON_HOLD: "On hold",
};

/** Stages a Super Admin may switch off. The others carry approval, submission or outcome rules and always exist. */
export const OPTIONAL_STAGES: RfqStage[] = ["INITIAL_REVIEW", "VENDOR_COORDINATION", "AWAITING_VENDOR", "COSTING", "NEGOTIATION", "ON_HOLD"];
/** Reached only through the bid itself (submit, approve, record the submission, record the outcome), never by picking a stage. */
export const BID_DRIVEN_STAGES: RfqStage[] = ["AWAITING_APPROVAL", "APPROVED", "SUBMITTED", "AWAITING_CLIENT", "NEGOTIATION", "WON", "LOST"];
export const TERMINAL_STAGES: RfqStage[] = ["WON", "LOST", "CANCELLED", "NO_BID"];
export const OPEN_STAGES: RfqStage[] = RFQ_STAGES.filter((s) => !TERMINAL_STAGES.includes(s));
/** Still to be quoted: the submission deadline matters. */
export const PRE_SUBMISSION_STAGES: RfqStage[] = ["RECEIVED", "REGISTERED", "INITIAL_REVIEW", "UNASSIGNED", "ASSIGNED", "REQUIREMENT_ANALYSIS", "VENDOR_COORDINATION", "AWAITING_VENDOR", "COSTING", "QUOTATION_PREP", "AWAITING_APPROVAL", "APPROVED", "ON_HOLD"];
const WORKING: RfqStage[] = ["REQUIREMENT_ANALYSIS", "VENDOR_COORDINATION", "AWAITING_VENDOR", "COSTING", "QUOTATION_PREP"];

const STAGE_T: Record<RfqStage, RfqStage[]> = {
  RECEIVED: ["REGISTERED", "INITIAL_REVIEW", "UNASSIGNED", "ASSIGNED", "CANCELLED", "NO_BID"],
  REGISTERED: ["INITIAL_REVIEW", "UNASSIGNED", "ASSIGNED", "ON_HOLD", "CANCELLED", "NO_BID"],
  INITIAL_REVIEW: ["UNASSIGNED", "ASSIGNED", "ON_HOLD", "CANCELLED", "NO_BID"],
  UNASSIGNED: ["INITIAL_REVIEW", "ASSIGNED", "ON_HOLD", "CANCELLED", "NO_BID"],
  ASSIGNED: ["REQUIREMENT_ANALYSIS", "UNASSIGNED", "ON_HOLD", "CANCELLED", "NO_BID"],
  REQUIREMENT_ANALYSIS: ["VENDOR_COORDINATION", "COSTING", "QUOTATION_PREP", "ON_HOLD", "CANCELLED", "NO_BID"],
  VENDOR_COORDINATION: ["REQUIREMENT_ANALYSIS", "AWAITING_VENDOR", "COSTING", "QUOTATION_PREP", "ON_HOLD", "CANCELLED", "NO_BID"],
  AWAITING_VENDOR: ["VENDOR_COORDINATION", "COSTING", "QUOTATION_PREP", "ON_HOLD", "CANCELLED", "NO_BID"],
  COSTING: ["REQUIREMENT_ANALYSIS", "VENDOR_COORDINATION", "AWAITING_VENDOR", "QUOTATION_PREP", "ON_HOLD", "CANCELLED", "NO_BID"],
  QUOTATION_PREP: ["REQUIREMENT_ANALYSIS", "VENDOR_COORDINATION", "COSTING", "AWAITING_APPROVAL", "ON_HOLD", "CANCELLED", "NO_BID"],
  AWAITING_APPROVAL: ["APPROVED", "QUOTATION_PREP"],
  APPROVED: ["SUBMITTED", "QUOTATION_PREP", "CANCELLED"],
  SUBMITTED: ["AWAITING_CLIENT", "NEGOTIATION", "WON", "LOST", "CANCELLED"],
  AWAITING_CLIENT: ["NEGOTIATION", "WON", "LOST", "CANCELLED"],
  NEGOTIATION: ["QUOTATION_PREP", "WON", "LOST", "CANCELLED"],
  ON_HOLD: ["INITIAL_REVIEW", "UNASSIGNED", "ASSIGNED", "REQUIREMENT_ANALYSIS", "CANCELLED", "NO_BID"],
  CANCELLED: ["REGISTERED"], NO_BID: ["REGISTERED"], WON: [], LOST: [],
};
/** Every lifecycle move the platform knows. */
export const canMoveStage = (from: RfqStage, to: RfqStage) => (STAGE_T[from] ?? []).includes(to);

export interface StageConfig { label?: string; enabled?: boolean; slaHours?: number | null }
export type StageSettings = Partial<Record<RfqStage, StageConfig>>;
export const stageEnabled = (s: RfqStage, cfg: StageSettings = {}) => !(OPTIONAL_STAGES.includes(s) && cfg[s]?.enabled === false);
export const stageLabel = (s: string, cfg: StageSettings = {}) => cfg[s as RfqStage]?.label?.trim() || RFQ_STAGE_LABELS[s as RfqStage] || s;
/** Stages a person can pick by hand from here. Bid-driven stages and assignment have their own actions. */
export const manualStages = (from: RfqStage, assigned: boolean, cfg: StageSettings = {}) =>
  (STAGE_T[from] ?? []).filter((s) => !BID_DRIVEN_STAGES.includes(s) && s !== "ASSIGNED" && stageEnabled(s, cfg) && !(assigned && s === "UNASSIGNED"));

/** The older coarse RFQ status, kept in step so earlier screens, reports, escalation rules and workflows keep working. */
export function statusForStage(s: RfqStage): string {
  if (s === "RECEIVED" || s === "REGISTERED") return "NEW";
  if (s === "INITIAL_REVIEW" || s === "UNASSIGNED") return "IN_REVIEW";
  if (s === "ASSIGNED") return "ASSIGNED";
  if (s === "SUBMITTED" || s === "AWAITING_CLIENT" || s === "NEGOTIATION") return "QUOTED";
  if (s === "NO_BID") return "NO_BID";
  if (TERMINAL_STAGES.includes(s)) return "CLOSED";
  return "IN_PROGRESS";
}
export const STAGE_FOR_STATUS: Record<string, RfqStage> = { NEW: "REGISTERED", IN_REVIEW: "INITIAL_REVIEW", ASSIGNED: "ASSIGNED", IN_PROGRESS: "REQUIREMENT_ANALYSIS", QUOTED: "SUBMITTED", CLOSED: "CANCELLED", NO_BID: "NO_BID" };

const BID_STAGE: Record<string, RfqStage> = {
  draft: "REQUIREMENT_ANALYSIS", under_analysis: "REQUIREMENT_ANALYSIS", procurement_pending: "VENDOR_COORDINATION", quotation_prepared: "QUOTATION_PREP", approval_pending: "AWAITING_APPROVAL",
  approved: "APPROVED", scheduled: "APPROVED", quotation_sent: "SUBMITTED", awaiting_response: "AWAITING_CLIENT", expired: "AWAITING_CLIENT", negotiation: "NEGOTIATION", revised: "QUOTATION_PREP",
  won: "WON", partially_won: "WON", converted_to_project: "WON", lost: "LOST", cancelled: "CANCELLED", no_bid: "NO_BID", on_hold: "ON_HOLD",
};
const order = (s: RfqStage) => RFQ_STAGES.indexOf(s);

/** RFQ stage that follows from its bids. A won bid wins; otherwise the furthest open bid; closed only when every bid is closed. Null when there is nothing to follow. */
export function stageFromBids(current: RfqStage, bidStatuses: string[]): RfqStage | null {
  if (!bidStatuses.length) return null;
  const st = bidStatuses.map((b) => BID_STAGE[b]).filter(Boolean);
  if (st.includes("WON")) return "WON";
  const open = st.filter((s) => !TERMINAL_STAGES.includes(s));
  if (!open.length) return st.includes("LOST") ? "LOST" : st.includes("NO_BID") ? "NO_BID" : "CANCELLED";
  const active = open.filter((s) => s !== "ON_HOLD");
  if (!active.length) return "ON_HOLD";
  const top = active.sort((a, b) => order(b) - order(a))[0];
  // Work done by hand on the RFQ (costing, waiting for vendors) is not pulled back by an earlier bid status.
  if (WORKING.includes(top) && WORKING.includes(current) && order(current) > order(top)) return current;
  return top;
}

// ------------------------------------------------------------------ Lists
/** Stored values stay as they were; people see Critical, High, Medium, Low. */
export const PRIORITY_LABELS: Record<string, string> = { URGENT: "Critical", HIGH: "High", NORMAL: "Medium", LOW: "Low" };
export const PRIORITIES = ["URGENT", "HIGH", "NORMAL", "LOW"] as const;

export const DEFAULT_PROJECT_CATEGORIES = [
  "Quantitative Research", "Qualitative Research", "CATI", "CAWI", "CAPI", "PAPI", "Online Surveys", "B2B Research", "B2C Research", "Healthcare Research", "Mystery Shopping",
  "Focus Group Discussions", "In-depth Interviews", "Recruitment Projects", "Data Collection", "Data Processing",
];

export const VENDOR_STATUS_LABELS = {
  NOT_CONTACTED: "Not contacted", CONTACTED: "Contacted", AWAITING_RESPONSE: "Awaiting response", RESPONSE_RECEIVED: "Response received", QUOTATION_RECEIVED: "Quotation received",
  NEGOTIATION: "Negotiation", SELECTED: "Selected", REJECTED: "Rejected",
} as const;
export type VendorCoordStatus = keyof typeof VENDOR_STATUS_LABELS;

export const FOLLOWUP_TASK_TYPES = {
  INITIAL: "Initial follow-up", QUOTATION: "Quotation follow-up", PROPOSAL: "Proposal follow-up", CLARIFICATION: "Clarification follow-up", NEGOTIATION: "Negotiation follow-up", FINAL: "Final follow-up",
} as const;
export const FOLLOWUP_TASK_STATUS = { PENDING: "Pending", COMPLETED: "Completed", RESCHEDULED: "Rescheduled", OVERDUE: "Overdue", CANCELLED: "Cancelled" } as const;
/** "Overdue" is worked out from the due time, so it is always right without a background job. */
export const followUpState = (t: { status: string; dueAt: Date | string }, now = new Date()) =>
  ["PENDING", "RESCHEDULED"].includes(t.status) && new Date(t.dueAt) < now ? "OVERDUE" : t.status;

export const SUBMISSION_METHODS = { EMAIL: "E-mail", CLIENT_PORTAL: "Client portal", TENDER_PORTAL: "Tender or procurement portal", COURIER: "Courier or hand delivery", OTHER: "Other" } as const;
export const SUBMISSION_STATUS_FOR_BID: Record<string, string> = {
  draft: "Draft", under_analysis: "Draft", procurement_pending: "Draft", quotation_prepared: "Under review", revised: "Under review", approval_pending: "Awaiting approval", approved: "Ready for submission",
  scheduled: "Ready for submission", quotation_sent: "Submitted", awaiting_response: "Awaiting client response", expired: "Awaiting client response", negotiation: "Negotiation",
  won: "Won", partially_won: "Won", converted_to_project: "Won", lost: "Lost", cancelled: "Cancelled", no_bid: "Cancelled", on_hold: "On hold",
};

export const REVIEW_KINDS = {
  FEASIBILITY: "Project feasibility", VENDOR_QUOTE: "Vendor quotation", COSTING: "Internal costing", PRICE_REVISION: "Pricing revision", SUBMISSION_READINESS: "Submission readiness", SPECIAL_COMMERCIAL: "Special commercial request",
} as const;
export type ReviewKind = keyof typeof REVIEW_KINDS;

export const NOTE_KINDS = { COMMENT: "Comment", CLARIFICATION: "Clarification request", INSTRUCTION: "Instruction", MANAGEMENT: "Confidential management note" } as const;

// ------------------------------------------------------------------ Duplicates
const STOP = new Set(["rfq", "request", "for", "quote", "quotation", "proposal", "rfp", "the", "a", "an", "and", "of", "in", "re", "fw", "fwd", "to", "new", "study", "project", "research", "survey"]);
export const normText = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export const titleTokens = (s: string) => [...new Set(normText(s).split(" ").filter((w) => w && !STOP.has(w)))];
/** Shared words over all words, 0 to 1. */
export function titleSimilarity(a: string, b: string) {
  const x = titleTokens(a), y = titleTokens(b);
  if (!x.length || !y.length) return normText(a) === normText(b) && normText(a) ? 1 : 0;
  const both = x.filter((w) => y.includes(w)).length;
  return both / (x.length + y.length - both);
}

export interface DupInput { title: string; clientId?: string | null; clientEmail?: string | null; textHash?: string | null; countries?: string[]; sampleSize?: number | null; dueAt?: Date | string | null }
const FREE_MAIL = /@(gmail|yahoo|outlook|hotmail|live|icloud|proton|protonmail|aol)\./i;
const domain = (e?: string | null) => (e && e.includes("@") && !FREE_MAIL.test(e) ? e.split("@")[1].toLowerCase() : null);

/** How likely two RFQs are the same opportunity, 0 to 100, with the reasons a person can check. 60 and above is treated as a duplicate. */
export const DUPLICATE_AT = 60;
export function duplicateScore(a: DupInput, b: DupInput): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  if (a.textHash && a.textHash === b.textHash) return { score: 100, reasons: ["The request text is identical"] };
  let score = 0;
  const sim = titleSimilarity(a.title, b.title);
  if (sim === 1) { score += 45; reasons.push("Same title"); } else if (sim >= 0.5) { score += Math.round(sim * 40); reasons.push(`Similar title (${Math.round(sim * 100)}% of words)`); }
  const sameClient = !!a.clientId && a.clientId === b.clientId;
  const sameMail = !!a.clientEmail && a.clientEmail.toLowerCase() === b.clientEmail?.toLowerCase();
  const sameDomain = !!domain(a.clientEmail) && domain(a.clientEmail) === domain(b.clientEmail);
  if (sameClient) { score += 25; reasons.push("Same client"); } else if (sameMail) { score += 25; reasons.push("Same sender e-mail"); } else if (sameDomain) { score += 15; reasons.push("Same client e-mail domain"); }
  else if (a.clientId && b.clientId) score -= 20;
  const ca = [...new Set(a.countries ?? [])].sort(), cb = [...new Set(b.countries ?? [])].sort();
  if (ca.length && cb.length) { if (ca.join() === cb.join()) { score += 15; reasons.push("Same countries"); } else if (!ca.some((c) => cb.includes(c))) score -= 15; }
  if (a.sampleSize && b.sampleSize) { if (a.sampleSize === b.sampleSize) { score += 10; reasons.push("Same sample size"); } else score -= 5; }
  if (a.dueAt && b.dueAt && new Date(a.dueAt).toISOString().slice(0, 10) === new Date(b.dueAt).toISOString().slice(0, 10)) { score += 10; reasons.push("Same submission deadline"); }
  // The same client often sends several studies with equal size, country and deadline; without a similar title that is not a duplicate.
  return { score: Math.max(0, Math.min(sim >= 0.5 ? 99 : DUPLICATE_AT - 1, score)), reasons };
}

// ------------------------------------------------------------------ Workload
export interface WorkItem { priority: string; dueAt?: Date | string | null }
/** Points for one open item: 1 to start with, more for high priority, a close deadline or being overdue. */
export function workPoints(i: WorkItem, now = new Date()) {
  let p = 1 + (({ URGENT: 1, HIGH: 0.5 } as Record<string, number>)[i.priority] ?? 0);
  if (i.dueAt) { const h = (new Date(i.dueAt).getTime() - now.getTime()) / 3600_000; if (h < 0) p += 1; else if (h <= 48) p += 0.5; }
  return p;
}
export interface PersonLoad { id: string; name: string; capacity: number; items: WorkItem[]; categories: string[]; department?: string | null; active: boolean }
export function loadOf(p: PersonLoad, now = new Date()) {
  const points = Math.round(p.items.reduce((s, i) => s + workPoints(i, now), 0) * 10) / 10;
  const pct = p.capacity > 0 ? Math.round((points / p.capacity) * 100) : 0;
  return { points, percent: pct, band: pct > 100 ? "over" as const : pct >= 75 ? "busy" as const : pct >= 25 ? "balanced" as const : "light" as const };
}
/** Who to give an RFQ to: lowest load first, with a bonus when the person covers the RFQ's category. Reasons are shown with every suggestion. */
export function suggestAssignees(people: PersonLoad[], rfq: { projectCategory?: string | null; priority: string; dueAt?: Date | string | null }, now = new Date()) {
  return people.filter((p) => p.active).map((p) => {
    const l = loadOf(p, now);
    const match = !!rfq.projectCategory && p.categories.includes(rfq.projectCategory);
    const after = p.capacity > 0 ? Math.round(((l.points + workPoints(rfq, now)) / p.capacity) * 100) : 999;
    return { id: p.id, name: p.name, load: l.percent, after, match, rank: after - (match ? 25 : 0), reasons: [`${l.percent}% loaded now, ${after}% with this bid`, ...(match ? [`Handles ${rfq.projectCategory}`] : [])] };
  }).sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
}
/** Spreads several unassigned RFQs: most urgent first, each to the best person after the ones already placed. */
export function balanceRfqs(people: PersonLoad[], rfqs: { id: string; priority: string; dueAt?: Date | string | null; projectCategory?: string | null }[], now = new Date()) {
  const pool = people.map((p) => ({ ...p, items: [...p.items] }));
  const sorted = [...rfqs].sort((a, b) => workPoints(b, now) - workPoints(a, now) || +new Date(a.dueAt ?? "9999-01-01") - +new Date(b.dueAt ?? "9999-01-01"));
  return sorted.flatMap((r) => {
    const s = suggestAssignees(pool, r, now)[0];
    if (!s) return [];
    pool.find((p) => p.id === s.id)!.items.push(r);
    return [{ rfqId: r.id, userId: s.id, name: s.name, reasons: s.reasons }];
  });
}

// ------------------------------------------------------------------ Approval policy
export interface ApprovalPolicy {
  /** ALWAYS: every quotation waits for an approver. OVER_LIMIT: quotations up to autoApproveUpTo with no commercial exceptions are approved by the policy. */
  mode: "ALWAYS" | "OVER_LIMIT";
  autoApproveUpTo: number | null;
  /** Above this, only a Super Admin can approve. Null: Admins approve any value. */
  adminLimit: number | null;
  requireCostSheet: boolean;
  /** A Super Admin may approve a quotation they prepared themselves. Everybody else always needs a second person. */
  superApprovesOwn?: boolean;
}
export const DEFAULT_APPROVAL_POLICY: ApprovalPolicy = { mode: "ALWAYS", autoApproveUpTo: null, adminLimit: null, requireCostSheet: false, superApprovesOwn: true };

/** valueBase is the quotation total in the organisation's reporting currency, or null when no exchange rate is stored. Unknown always means a person decides, at the higher level. */
export function approvalRoute(p: ApprovalPolicy, valueBase: number | null, hasExceptions: boolean): { auto: boolean; level: "ADMIN" | "SUPER"; reason: string } {
  if (p.adminLimit !== null && (valueBase === null || valueBase > p.adminLimit)) return { auto: false, level: "SUPER", reason: valueBase === null ? "No exchange rate to compare with the Admin limit" : "Above the Admin approval limit" };
  if (p.mode === "OVER_LIMIT" && p.autoApproveUpTo !== null && valueBase !== null && valueBase <= p.autoApproveUpTo && !hasExceptions) return { auto: true, level: "ADMIN", reason: "Within the automatic approval limit, no commercial exceptions" };
  return { auto: false, level: "ADMIN", reason: hasExceptions ? "Has commercial exceptions" : "Needs approval" };
}

// ------------------------------------------------------------------ Project costing
export const COST_KINDS = {
  VENDOR: "Vendor cost", FIELDWORK: "Fieldwork cost", PROGRAMMING: "Programming cost", TRANSLATION: "Translation cost", DATA_PROCESSING: "Data processing cost", PROJECT_MANAGEMENT: "Project management cost",
  OPERATIONS: "Operational cost", RESOURCES: "Employee and resource cost", TRAVEL: "Travel and logistics", OVERHEAD: "Overheads", RATE_CARD: "Rate card cost", OTHER: "Other expenses",
} as const;
export type CostKind = keyof typeof COST_KINDS;
export interface CostItem { id: string; kind: CostKind; label: string; quantity: string; unitCost: string; currency: string }
export interface CostSheetInput { currency: string; items: CostItem[]; contingencyPercent: string; /** Rate from each item currency to the bid currency, e.g. { EUR: "1.08" } */ rates: Record<string, string> }

/** Totals in the bid currency. Profit compares with the quoted price before tax. A currency with no rate is reported, never guessed, and leaves the totals open. */
export function calculateCostSheet(i: CostSheetInput, quotedNet: string | null) {
  const byKind: Partial<Record<CostKind, string>> = {};
  const missing = new Set<string>();
  let sum = new Decimal(0);
  const items = i.items.map((x) => {
    const own = new Decimal(x.quantity || 0).mul(x.unitCost || 0);
    const rate = x.currency === i.currency ? new Decimal(1) : i.rates[x.currency] ? new Decimal(i.rates[x.currency]) : null;
    if (!rate) { missing.add(x.currency); return { ...x, total: own.toFixed(2), totalBid: null as string | null }; }
    const t = own.mul(rate).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    sum = sum.add(t); byKind[x.kind] = new Decimal(byKind[x.kind] ?? 0).add(t).toFixed(2);
    return { ...x, total: own.toFixed(2), totalBid: t.toFixed(2) as string | null };
  });
  const contingency = sum.mul(i.contingencyPercent || 0).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const total = sum.add(contingency);
  const complete = missing.size === 0;
  const q = quotedNet !== null && complete ? new Decimal(quotedNet) : null;
  const profit = q ? q.sub(total) : null;
  return {
    currency: i.currency, items, byKind, subtotal: complete ? sum.toFixed(2) : null, contingency: complete ? contingency.toFixed(2) : null, totalCost: complete ? total.toFixed(2) : null,
    quotedNet, grossProfit: profit?.toFixed(2) ?? null, marginPercent: profit && q && !q.isZero() ? profit.div(q).mul(100).toDecimalPlaces(2).toFixed(2) : null, missingRates: [...missing],
  };
}

// ------------------------------------------------------------------ Pasted e-mails
/** Reads the header lines people copy with an e-mail (From, Sent or Date, Subject). The body is left exactly as pasted. */
export function parsePastedEmail(text: string): { subject?: string; senderName?: string; senderEmail?: string; receivedAt?: string; body: string } {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: { subject?: string; senderName?: string; senderEmail?: string; receivedAt?: string; body: string } = { body: text };
  let last = -1;
  for (let i = 0; i < Math.min(lines.length, 40); i++) {
    const m = lines[i].match(/^\s*\*?(from|sent|date|subject|to|cc|reply-to)\*?\s*:\s*\*?\s*(.*)$/i);
    if (!m) { if (last >= 0 && lines[i].trim() === "") break; if (last >= 0 && i - last > 2) break; continue; }
    last = i;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === "subject" && !out.subject) out.subject = v.slice(0, 300);
    if (k === "from" && !out.senderEmail && !out.senderName) {
      const e = v.match(/[\w.+'-]+@[\w-]+(\.[\w-]+)+/);
      if (e) out.senderEmail = e[0].toLowerCase();
      const n = v.replace(/<[^>]*>|\[mailto:[^\]]*\]/gi, "").replace(e?.[0] ?? "\0", "").replace(/["']/g, "").trim();
      if (n) out.senderName = n.slice(0, 120);
    }
    if ((k === "sent" || k === "date") && !out.receivedAt) { const d = new Date(v.replace(/\s+at\s+/i, " ").replace(/^[a-z]+,\s*/i, "")); if (!isNaN(+d) && d.getUTCFullYear() > 2000) out.receivedAt = d.toISOString(); }
  }
  if (last >= 0) out.body = lines.slice(last + 1).join("\n").trim() || text;
  return out;
}

export const winRate = (won: number, lost: number) => (won + lost > 0 ? Math.round((won / (won + lost)) * 1000) / 10 : null);
