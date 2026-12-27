/**
 * External workspaces: portals for people of a client or of a vendor. They have accounts of their own and are never part of the
 * organisation's Super Admins, Admins and Members. Pure rules only; the API enforces them, the screens show them.
 */
export type ExtSide = "CLIENT" | "VENDOR";
export const EXT_SIDES: ExtSide[] = ["CLIENT", "VENDOR"];
export const EXT_SIDE_LABEL: Record<ExtSide, string> = { CLIENT: "Client Workspace", VENDOR: "Vendor Workspace" };
/** The part of the address that names the side: /client-workspace/<address> and /vendor-workspace/<address>. */
export const EXT_PATH: Record<ExtSide, string> = { CLIENT: "client-workspace", VENDOR: "vendor-workspace" };
export const extSide = (s: string): ExtSide => (/^vendor/i.test(s) ? "VENDOR" : "CLIENT");
export const EXT_FEATURE: Record<ExtSide, string> = { CLIENT: "client_workspaces", VENDOR: "vendor_workspaces" };

export interface ExtPart { key: string; name: string; text: string }
/** What a workspace as a whole can do. A module that is off is closed for everybody in the workspace, whatever their own permissions say. */
export const EXT_MODULES: Record<ExtSide, ExtPart[]> = {
  CLIENT: [
    { key: "rfqs", name: "Requests", text: "Send new requests, save drafts and follow them" },
    { key: "quotations", name: "Quotations", text: "Open released quotations and answer them" },
    { key: "projects", name: "Projects", text: "See approved, ongoing and completed projects" },
    { key: "messages", name: "Messages", text: "Write with the account manager and share files" },
    { key: "team", name: "Own team", text: "The client adds and manages accounts of colleagues" },
  ],
  VENDOR: [
    { key: "rfqs", name: "Requests", text: "Receive requests and accept or decline them" },
    { key: "quotations", name: "Quotations", text: "Prepare, send and revise quotations" },
    { key: "awards", name: "Awards", text: "See and acknowledge awarded projects" },
    { key: "messages", name: "Messages", text: "Write with the vendor manager and share files" },
    { key: "team", name: "Own team", text: "The vendor adds and manages accounts of colleagues" },
  ],
};
export interface ExtPermission extends ExtPart { module: string }
export const EXT_PERMISSIONS: Record<ExtSide, ExtPermission[]> = {
  CLIENT: [
    { key: "rfq.view", module: "rfqs", name: "See requests", text: "All requests of the company" },
    { key: "rfq.submit", module: "rfqs", name: "Send requests", text: "Write drafts and send new requests" },
    { key: "quote.view", module: "quotations", name: "See quotations", text: "Prices, terms and documents" },
    { key: "quote.decide", module: "quotations", name: "Answer quotations", text: "Accept, reject, put on hold or ask for a revision" },
    { key: "project.view", module: "projects", name: "See projects", text: "Status of approved projects" },
    { key: "message.send", module: "messages", name: "Messages", text: "Read and write messages" },
    { key: "team.manage", module: "team", name: "Manage colleagues", text: "Add accounts, set permissions and lock them" },
  ],
  VENDOR: [
    { key: "rfq.view", module: "rfqs", name: "See requests", text: "Requests sent to the company" },
    { key: "rfq.respond", module: "rfqs", name: "Accept or decline", text: "Answer an invitation to quote" },
    { key: "quote.view", module: "quotations", name: "See own quotations", text: "Prices and all versions" },
    { key: "quote.submit", module: "quotations", name: "Send quotations", text: "Write drafts, send and revise quotations" },
    { key: "award.view", module: "awards", name: "See awards", text: "Awarded projects and agreed terms" },
    { key: "award.acknowledge", module: "awards", name: "Acknowledge awards", text: "Confirm an awarded project" },
    { key: "message.send", module: "messages", name: "Messages", text: "Read and write messages" },
    { key: "team.manage", module: "team", name: "Manage colleagues", text: "Add accounts, set permissions and lock them" },
  ],
};
/** A permission is worth nothing without the one it builds on. */
const EXT_NEEDS: Record<string, string> = { "rfq.submit": "rfq.view", "rfq.respond": "rfq.view", "quote.decide": "quote.view", "quote.submit": "quote.view", "award.acknowledge": "award.view" };

export interface ExtPreset { key: string; name: string; permissions: Record<ExtSide, string[]> }
const all = (s: ExtSide) => EXT_PERMISSIONS[s].map((p) => p.key);
export const EXT_PRESETS: ExtPreset[] = [
  { key: "OWNER", name: "Workspace owner", permissions: { CLIENT: all("CLIENT"), VENDOR: all("VENDOR") } },
  { key: "PROCUREMENT", name: "Procurement manager", permissions: { CLIENT: ["rfq.view", "rfq.submit", "quote.view", "quote.decide", "project.view", "message.send"], VENDOR: ["rfq.view", "rfq.respond", "quote.view", "quote.submit", "award.view", "award.acknowledge", "message.send"] } },
  { key: "PROJECT", name: "Project manager", permissions: { CLIENT: ["rfq.view", "rfq.submit", "project.view", "message.send"], VENDOR: ["rfq.view", "award.view", "award.acknowledge", "message.send"] } },
  { key: "FINANCE", name: "Finance", permissions: { CLIENT: ["quote.view", "project.view", "message.send"], VENDOR: ["quote.view", "award.view", "message.send"] } },
  { key: "VIEWER", name: "Viewer", permissions: { CLIENT: ["rfq.view", "project.view"], VENDOR: ["rfq.view", "award.view"] } },
];
export const extPreset = (key: string) => EXT_PRESETS.find((p) => p.key === key);

export const cleanModules = (side: ExtSide, keys: readonly string[]) => EXT_MODULES[side].map((m) => m.key).filter((k) => keys.includes(k));
/** Known permissions only, each with the one it builds on. */
export function cleanPermissions(side: ExtSide, keys: readonly string[]): string[] {
  const own = keys.filter((k) => EXT_PERMISSIONS[side].some((p) => p.key === k)), set = new Set(own); for (const k of own) if (EXT_NEEDS[k]) set.add(EXT_NEEDS[k]);
  return EXT_PERMISSIONS[side].map((p) => p.key).filter((k) => set.has(k));
}
/** What somebody can really do: the own permissions, cut by the modules of the workspace. */
export const extEffective = (side: ExtSide, modules: readonly string[], permissions: readonly string[]) => EXT_PERMISSIONS[side].filter((p) => modules.includes(p.module) && permissions.includes(p.key)).map((p) => p.key);

export const EXT_MFA = { OFF: "Not offered", OPTIONAL: "Each person decides", REQUIRED: "Required for everybody" } as const;
export type ExtMfa = keyof typeof EXT_MFA;

// ------------------------------------------------------------------ state of a workspace
export type ExtState = "ACTIVE" | "PENDING" | "SCHEDULED" | "SUSPENDED" | "EXPIRED" | "REVOKED";
export const EXT_STATE_LABEL: Record<ExtState, string> = { ACTIVE: "Active", PENDING: "Invitation pending", SCHEDULED: "Starts later", SUSPENDED: "Suspended", EXPIRED: "Expired", REVOKED: "Access revoked" };
/** Status is what people set (ACTIVE, SUSPENDED, REVOKED); dates and the first sign-in decide the rest. */
export function extState(w: { status: string; startsAt: Date | string | null; expiresAt: Date | string | null; activatedAt?: Date | string | null }, now = new Date()): ExtState {
  if (w.status === "REVOKED") return "REVOKED"; if (w.status === "SUSPENDED") return "SUSPENDED";
  if (w.expiresAt && new Date(w.expiresAt) <= now) return "EXPIRED"; if (w.startsAt && new Date(w.startsAt) > now) return "SCHEDULED";
  return w.activatedAt ? "ACTIVE" : "PENDING";
}
/** People can sign in only while the workspace is open. Nothing here says whether a company exists: it is shown after the right password. */
export const extClosedText = (s: ExtState): string | null => s === "SUSPENDED" ? "This workspace is paused at the moment. Please contact your account manager." : s === "REVOKED" ? "Access to this workspace has ended. Please contact your account manager." : s === "EXPIRED" ? "Access to this workspace has expired. Please contact your account manager." : s === "SCHEDULED" ? "This workspace is not open yet. Please contact your account manager." : null;

// ------------------------------------------------------------------ usernames
export const EXT_USERNAME = /^[a-z0-9](?:[a-z0-9._-]{1,38}[a-z0-9])$/;
export const suggestUsername = (name: string) => { const s = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "").slice(0, 40).replace(/\.+$/, ""); return s.length >= 3 ? s : `${s || "user"}.01`; };
export const slugPart = (name: string) => name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32).replace(/-+$/, "") || "workspace";

// ------------------------------------------------------------------ requests of a client
export const EXT_RESEARCH_TYPES = { quantitative: "Quantitative", qualitative: "Qualitative", mixed: "Quantitative and qualitative", other: "Other" } as const;
export const EXT_AUDIENCES = { B2C: "Consumers (B2C)", B2B: "Business (B2B)", HEALTHCARE: "Healthcare" } as const;
export const EXT_URGENCY = { LOW: "No hurry", NORMAL: "Normal", HIGH: "Soon", URGENT: "Urgent" } as const;
export const EXT_RFQ_DOCS = { questionnaire: "Questionnaire", brief: "Project brief", sample: "Sample specifications", reference: "Reference document", other: "Other attachment" } as const;

export interface ClientRequest {
  title: string; description?: string; objective?: string; industry?: string; researchType?: keyof typeof EXT_RESEARCH_TYPES; methodology?: string; category?: string;
  countries: string[]; region?: string; state?: string; city?: string;
  audience?: string; profile?: string; sampleSize?: number | null; ir?: number | null; loi?: number | null; demographics?: string; quotas?: string; audienceTypes?: (keyof typeof EXT_AUDIENCES)[]; languages?: string;
  budget?: string; currency?: string; breakdown?: string; expectations?: string; tax?: string;
  quoteBy?: string; startAt?: string; fieldworkBy?: string; deliveryBy?: string; urgency?: keyof typeof EXT_URGENCY;
  documents: { id: string; name: string; kind: keyof typeof EXT_RFQ_DOCS }[];
}
export const dayText = (d?: string) => d && new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
/** The whole request in plain words, in the order of the form. People inside read it as the text of the bid. */
export function requestText(r: ClientRequest, countryName: (code: string) => string = (c) => c): { title: string; rows: [string, string][] }[] {
  const row = (k: string, v: unknown): [string, string][] => (v === undefined || v === null || v === "" ? [] : [[k, String(v)]]);
  return [
    { title: "Project", rows: [...row("Objective", r.objective), ...row("Description", r.description), ...row("Industry", r.industry), ...row("Research type", r.researchType && EXT_RESEARCH_TYPES[r.researchType]), ...row("Methodology", r.methodology), ...row("Category", r.category)] },
    { title: "Geography", rows: [...row(r.countries.length > 1 ? "Countries" : "Country", r.countries.map(countryName).join(", ")), ...row("Region", r.region), ...row("State", r.state), ...row("City", r.city)] },
    { title: "Sample", rows: [...row("Audience", r.audienceTypes?.map((k) => EXT_AUDIENCES[k]).join(", ")), ...row("Target audience", r.audience), ...row("Respondent profile", r.profile), ...row("Sample size", r.sampleSize), ...row("Incidence rate", r.ir != null ? `${r.ir}%` : null), ...row("Interview length", r.loi != null ? `${r.loi} minutes` : null), ...row("Demographics", r.demographics), ...row("Quotas", r.quotas), ...row("Languages", r.languages)] },
    { title: "Commercial", rows: [...row("Budget", r.budget && `${r.currency ?? ""} ${r.budget}`.trim()), ...row("Currency", r.budget ? null : r.currency), ...row("Cost breakdown wanted", r.breakdown), ...row("Commercial expectations", r.expectations), ...row("Tax", r.tax)] },
    { title: "Timeline", rows: [...row("Quotation needed by", dayText(r.quoteBy)), ...row("Project start", dayText(r.startAt)), ...row("Fieldwork deadline", dayText(r.fieldworkBy)), ...row("Delivery deadline", dayText(r.deliveryBy)), ...row("Urgency", r.urgency && EXT_URGENCY[r.urgency])] },
  ].filter((s) => s.rows.length);
}
export const requestPlain = (r: ClientRequest, countryName?: (code: string) => string) => requestText(r, countryName).map((s) => `${s.title}\n${s.rows.map(([k, v]) => `${k}: ${v}`).join("\n")}`).join("\n\n");

/** How far a client's request is, in words for the client. Internal stages, reviews and approvals are never named. */
export const CLIENT_STATES = { SUBMITTED: "Submitted", UNDER_REVIEW: "Under review", QUOTED: "Quotation received", CLARIFY: "Your answer is needed", REVISING: "Revision in progress", ON_HOLD: "On hold", APPROVED: "Approved", ONGOING: "Project in progress", COMPLETED: "Completed", REJECTED: "Rejected", EXPIRED: "Quotation expired", CLOSED: "Closed" } as const;
export type ClientState = keyof typeof CLIENT_STATES;
export interface ClientFacts { stage: string; bidStatus?: string | null; release?: { status: string; response: string | null; expired: boolean } | null; project?: { completed: boolean; running: boolean } | null; question?: boolean }
export function clientState(f: ClientFacts): ClientState {
  const b = f.bidStatus ?? "", r = f.release, a = r?.response;
  if (f.project?.completed) return "COMPLETED"; if (f.project?.running) return "ONGOING";
  if (["won", "partially_won", "converted_to_project"].includes(b) || a === "ACCEPTED") return "APPROVED";
  if (a === "REJECTED" || (b === "lost" && !!r)) return "REJECTED";
  if (["lost", "cancelled", "no_bid"].includes(b) || ["LOST", "CANCELLED", "NO_BID", "CLOSED", "DUPLICATE", "REJECTED"].includes(f.stage)) return "CLOSED";
  if (f.question) return "CLARIFY"; if (a === "ON_HOLD") return "ON_HOLD"; if (a === "REVISION") return "REVISING";
  if (r?.status === "RELEASED") return r.expired ? "EXPIRED" : "QUOTED";
  return b || !["RECEIVED", "REGISTERED", "UNASSIGNED"].includes(f.stage) ? "UNDER_REVIEW" : "SUBMITTED";
}
export const CLIENT_ANSWERS = { ACCEPTED: "Accepted", REJECTED: "Rejected", ON_HOLD: "On hold", REVISION: "Revision requested" } as const;
export type ClientAnswer = keyof typeof CLIENT_ANSWERS;

// ------------------------------------------------------------------ approval before something leaves the house
export const RELEASE_KINDS = { QUOTATION: "Quotation to a client", VENDOR_RFQ: "Request to vendors" } as const;
export const RELEASE_STATES = { PENDING: "Waiting for approval", RELEASED: "Released", RETURNED: "Sent back", CANCELLED: "Withdrawn", REPLACED: "Replaced by a newer one" } as const;
/**
 * Whether something may leave without a second person. A Bid Manager releases directly; what a Bid Executive prepares waits,
 * unless a person already approved exactly this quotation or the workspace does not ask for approval.
 */
export const mayReleaseNow = (o: { canApprove: boolean; needsApproval: boolean; approvedByPerson: boolean }) => o.canApprove || !o.needsApproval || o.approvedByPerson;

export const EXT_MESSAGE_KINDS = { GENERAL: "General", RFQ: "About a request", PRICING: "About pricing", CLARIFICATION: "Clarification" } as const;
export type ExtMessageKind = keyof typeof EXT_MESSAGE_KINDS;

// ------------------------------------------------------------------ the vendor's side of a request
/** How far a request is, in words for the vendor. Other vendors, scores and internal notes have no part in it. */
export const VENDOR_STATES = { NEW: "New", VIEWED: "Viewed", CONSIDERING: "Under consideration", DRAFTING: "Quotation in progress", SUBMITTED: "Submitted", REVISED: "Revised quotation submitted", UNDER_REVIEW: "Under review", CLARIFY: "Clarification required", REVISION: "Revision requested", SHORTLISTED: "Shortlisted", APPROVED: "Approved", AWARDED: "Awarded", REJECTED: "Rejected", DECLINED: "Declined", CLOSED: "Closed" } as const;
export type VendorState = keyof typeof VENDOR_STATES;
export interface VendorFacts { status: string; phase?: string | null; evalStatus?: string | null; viewed: boolean; draft: boolean; quotes: number; revisionAsked: boolean; question: boolean; requestStatus: string; overdue: boolean; awarded: boolean }
export function vendorState(f: VendorFacts): VendorState {
  if (f.awarded) return "AWARDED"; if (f.status === "SELECTED") return "APPROVED"; if (f.status === "DECLINED") return "DECLINED";
  if (f.status === "NOT_SELECTED") return f.quotes ? "REJECTED" : "CLOSED"; if (f.requestStatus === "CANCELLED") return "CLOSED";
  if (f.quotes) {
    if (f.revisionAsked) return "REVISION"; if (f.question) return "CLARIFY"; if (f.evalStatus === "REJECTED") return "REJECTED";
    if (f.evalStatus === "SHORTLISTED" || f.evalStatus === "PREFERRED") return "SHORTLISTED"; if (f.evalStatus === "UNDER_EVALUATION" || f.phase === "UNDER_REVIEW") return "UNDER_REVIEW";
    return f.quotes > 1 ? "REVISED" : "SUBMITTED";
  }
  if (f.requestStatus !== "SENT" || f.overdue) return "CLOSED"; if (f.question) return "CLARIFY"; if (f.draft) return "DRAFTING";
  return f.phase === "ACKNOWLEDGED" ? "CONSIDERING" : f.viewed ? "VIEWED" : "NEW";
}
/** The states in which the vendor still has something to do. */
export const VENDOR_TODO: VendorState[] = ["NEW", "VIEWED", "CONSIDERING", "DRAFTING", "CLARIFY", "REVISION"];
export const AWARD_STATES = { AWARDED: "Waiting for your confirmation", ACKNOWLEDGED: "Confirmed", CANCELLED: "Withdrawn" } as const;
