import { applyRule, extraLabel, isExtra, type MapProblem, type MapRules, type ValueKind } from "./fieldRules";
import { flattenAnswers, readPath, words, type Answer, type FieldMap } from "./onboardingHub";

/** Requests that arrive from another application (SampForce today, others through the API) and the bid fields they fill. */
export interface RfqTarget { key: string; label: string; kind: ValueKind; max?: number; always?: boolean }
const T = (key: string, label: string, kind: ValueKind = "text", o: Partial<RfqTarget> = {}): RfqTarget => ({ key, label, kind, max: 200, ...o });
export const RFQ_TARGETS: RfqTarget[] = [
  T("title", "Project name", "text", { always: true }), T("reference", "Request number there"), T("clientCompany", "Client name"), T("contactName", "Contact person", "text", { max: 120 }), T("contactEmail", "Contact email", "email"), T("contactPhone", "Contact phone", "phone", { max: 40 }),
  T("salesRep", "Sales representative"), T("salesRepEmail", "Sales representative's email", "email"), T("receivedAt", "Received on", "date"), T("dueAt", "Submission deadline", "date"), T("priority", "Priority", "priority"),
  T("description", "Description", "long", { max: 50_000 }), T("instructions", "Special instructions", "long", { max: 5000 }), T("countries", "Countries", "countries"), T("industry", "Industry", "text", { max: 400 }), T("projectCategory", "Project category", "text", { max: 80 }),
  T("sampleSize", "Sample size", "number"), T("audience", "Target audience", "long", { max: 2000 }), T("methodology", "Methodology", "text", { max: 500 }), T("ir", "Incidence rate (%)", "number"), T("loi", "Length of interview (minutes)", "number"), T("targetCompletes", "Completes per country or group", "long", { max: 1000 }),
  T("languages", "Languages", "text", { max: 300 }), T("timeline", "Timeline", "text", { max: 500 }), T("scope", "Scope of work", "long", { max: 5000 }), T("projectStartAt", "Project start", "date"), T("projectDuration", "Project duration", "text", { max: 80 }),
  T("budget", "Client budget", "number"), T("currency", "Currency", "currency"), T("sourceStatus", "Status there", "text", { max: 80 }),
];
const TARGET = new Map(RFQ_TARGETS.map((t) => [t.key, t]));
export const rfqTarget = (key: string) => TARGET.get(key);

/** The field names of SampForce's published API, and the ones asked for in the SampForce specification. */
export const RFQ_DEFAULT_MAP: FieldMap = {
  title: "title", reference_number: "reference", "contact.name": "contactName", "contact.email": "contactEmail", "contact.phone": "contactPhone", contact_person: "contactName", contact_email: "contactEmail", contact_phone: "contactPhone",
  "client.name": "clientCompany", client_name: "clientCompany", "client.contact_person": "contactName", "client.email": "contactEmail", "client.phone": "contactPhone", "sales_rep.name": "salesRep", "sales_rep.email": "salesRepEmail", "owner.name": "salesRep", "owner.email": "salesRepEmail",
  received_at: "receivedAt", publication_date: "receivedAt", due_at: "dueAt", priority: "priority", description: "description", special_instructions: "instructions", instructions: "instructions", countries: "countries", industry: "industry", service_category: "projectCategory",
  sample_size: "sampleSize", target_audience: "audience", audience: "audience", methodology: "methodology", incidence_rate: "ir", length_of_interview: "loi", target_completes: "targetCompletes", languages: "languages", timeline: "timeline", scope_of_work: "scope",
  project_start_date: "projectStartAt", project_duration: "projectDuration", estimated_budget: "budget", currency: "currency", status: "sourceStatus",
};
/** Read on their own, never as one field */
const PARTS = /^(id|attachments|communication_history|updated_at|created_at|sent_at|sent_by|client_id|archived)(\.|$)|^client\.(id|sampbidx_id)$|^(sales_rep|owner)\.id$/;
/** What a request from SampForce looks like, for the preview before the first one arrives. Invented. */
export const SAMPLE_RFQ = {
  id: "sample-1", title: "Coffee habits in Northern Europe", reference_number: "RFQ-0042", client: { id: "sample-client", name: "Example Foods" }, contact: { name: "Ada Example", email: "ada@example.com", phone: "+49 30 0000000" },
  sales_rep: { name: "Sam Example", email: "sam@example.com" }, received_at: "2027-01-04T09:00:00Z", due_at: "2027-01-08T17:00:00Z", description: "Usage and attitudes, 15 minutes online.", scope_of_work: "DE · Coffee drinkers · 500 completes · LOI 15 min", countries: ["DE", "SE"], industry: "Food and beverages",
  service_category: "QUANTITATIVE · CAWI", sample_size: 1000, status: "RECEIVED", attachments: [{ name: "brief.pdf" }], cost_centre: "CC-17",
};

export interface RfqFile { name: string; url: string | null; mime: string | null; size: number | null }
export interface RfqMessage { at: string | null; from: string | null; channel: string | null; text: string }
export interface ReadRfq {
  values: Record<string, string | string[] | number>;
  /** Everything without a bid field, with the name people see. Shown on the bid, never dropped. */
  extra: Answer[];
  problems: MapProblem[];
  files: RfqFile[]; messages: RfqMessage[];
  used: Record<string, string>;
}
const s = (v: unknown, n = 300) => (typeof v === "string" || typeof v === "number" ? String(v).trim().slice(0, n) || null : null);
const objects = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : []);

/** Turns one request into bid fields by the organisation's own mapping, falling back to the default names. */
export function readRfq(item: Record<string, unknown>, map: FieldMap = {}, rules: MapRules = {}): ReadRfq {
  const values: ReadRfq["values"] = {}, extra: Answer[] = [], problems: MapProblem[] = [], used: Record<string, string> = {}, given = new Map<string, unknown>();
  for (const a of flattenAnswers(item)) {
    if (PARTS.test(a.path)) continue;
    const to = map[a.path] ?? RFQ_DEFAULT_MAP[a.path];
    if (!to || isExtra(to) || !TARGET.has(to)) { extra.push({ ...a, label: extraLabel(to) ?? a.label }); continue; }
    if (given.has(to)) { if (JSON.stringify(given.get(to)) !== JSON.stringify(a.value)) extra.push(a); continue; }
    given.set(to, a.value); used[a.path] = to;
  }
  for (const t of RFQ_TARGETS) {
    const rule = rules[t.key] ?? {}, res = applyRule(t.kind, given.get(t.key), rule);
    if (res.problem) {
      problems.push({ field: t.key, message: `${t.label}: ${res.problem}`, blocking: false });
      extra.push({ path: `unread.${t.key}`, label: `${t.label} (as sent)`, value: given.get(t.key) as string });
    }
    let v = res.value;
    if (typeof v === "string") v = v.slice(0, t.max);
    if (t.key === "ir" && typeof v === "number" && (v < 0 || v > 100)) v = null;
    if (v !== null && v !== "" && !(Array.isArray(v) && !v.length)) values[t.key] = v;
    if ((t.always || rule.required) && values[t.key] === undefined) problems.push({ field: t.key, message: `${t.label} is missing`, blocking: true });
  }
  const files = objects(readPath(item, "attachments")).slice(0, 30).map((f) => ({ name: s(f.name ?? f.file_name) ?? "file", url: s(f.url, 4000), mime: s(f.content_type ?? f.mime, 100), size: Number(f.size_bytes ?? f.size) || null }));
  const messages = objects(readPath(item, "communication_history")).slice(0, 200).map((m) => ({ at: s(m.at ?? m.sent_at ?? m.date, 40), from: s(m.from ?? m.author ?? m.name), channel: s(m.channel ?? m.type, 40), text: s(m.text ?? m.body ?? m.summary, 5000) ?? "" })).filter((m) => m.text);
  return { values, extra, problems, files, messages, used };
}
export const rfqPathLabel = (path: string) => { const w = words(path.replace(/\./g, " ")); return w.charAt(0).toUpperCase() + w.slice(1); };

/** Bid status words sent back to the application a request came from. They never name a price. */
export const SENT_BACK_STATUS: Record<string, string> = {
  RECEIVED: "RFQ_RECEIVED", REGISTERED: "RFQ_RECEIVED", UNASSIGNED: "RFQ_RECEIVED", INITIAL_REVIEW: "UNDER_REVIEW", ASSIGNED: "BID_IN_PROGRESS", REQUIREMENT_ANALYSIS: "BID_IN_PROGRESS", VENDOR_COORDINATION: "BID_IN_PROGRESS", AWAITING_VENDOR: "BID_IN_PROGRESS", COSTING: "BID_IN_PROGRESS", QUOTATION_PREP: "BID_IN_PROGRESS",
  AWAITING_APPROVAL: "AWAITING_APPROVAL", APPROVED: "BID_APPROVED", SUBMITTED: "BID_SUBMITTED", AWAITING_CLIENT: "BID_SUBMITTED", NEGOTIATION: "NEGOTIATION", WON: "BID_WON", LOST: "BID_LOST", CANCELLED: "CANCELLED", NO_BID: "NO_BID", ON_HOLD: "ON_HOLD",
};
