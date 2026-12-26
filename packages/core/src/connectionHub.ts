import { rfqTarget } from "./rfqIntake";
import { applyRule, type MapRules, type ValueKind } from "./fieldRules";
import { flattenAnswers, readPath, type Answer, type FieldMap } from "./onboardingHub";

/** Exactly as Kunal writes them. */
/** The application a notification speaks for, by name: SampTrek reports projects and payments, a failed connection names its own. */
export function noteAppName(type: string, params: Record<string, unknown> = {}): string | null {
  if (type === "project.update" || type === "payment.update") return "SampTrek";
  return type === "integration.failure" && typeof params.provider === "string" ? params.provider : null;
}

export const APP_NAMES = { sampforce: "SampForce", samptrek: "SampTrek", sampconnect: "SampConnect", sampbidx: "SampBidx" } as const;

/** What a card of the hub says about one application or source. "Connecting" exists only on the screen, while a test runs. */
export const CONNECTION_STATES = {
  NOT_CONNECTED: { label: "Not connected", tone: "neutral" }, READY_TO_TEST: { label: "Set up, not tested yet", tone: "warn" }, WAITING: { label: "Set up, waiting for the first submission", tone: "info" }, SYNCING: { label: "Synchronization in progress", tone: "info" },
  CONNECTED: { label: "Connected", tone: "ok" }, SYNCED: { label: "Successfully synchronized", tone: "ok" }, ATTENTION: { label: "Attention required", tone: "warn" }, EXPIRED: { label: "Connection expired", tone: "bad" }, ERROR: { label: "Connection error", tone: "bad" }, DISCONNECTED: { label: "Disconnected", tone: "neutral" },
} as const;
export type ConnectionState = keyof typeof CONNECTION_STATES;
export const isLive = (s: ConnectionState) => ["SYNCING", "CONNECTED", "SYNCED", "ATTENTION"].includes(s);

/** Never says connected unless the last real test passed. */
export function connectionState(c: { status: string; baseUrl?: string | null; enabled?: boolean; credentialsEnc?: unknown; syncingSince?: Date | null; lastFailureCode?: number | null; disconnectedAt?: Date | null; lastSyncAt?: Date | null } | null, o: { failed?: number; now?: Date } = {}): ConnectionState {
  const now = +(o.now ?? new Date());
  if (c?.disconnectedAt) return "DISCONNECTED";
  if (!c || !c.baseUrl || c.status === "NOT_CONFIGURED") return "NOT_CONNECTED";
  if (c.enabled === false) return "DISCONNECTED";
  if (c.status === "ERROR") return c.lastFailureCode === 401 ? "EXPIRED" : "ERROR";
  if (c.status !== "CONNECTED") return "READY_TO_TEST";
  if (c.syncingSince && now - +c.syncingSince < 30 * 60_000) return "SYNCING";
  if (o.failed) return "ATTENTION";
  return c.lastSyncAt && now - +c.lastSyncAt < 10 * 60_000 ? "SYNCED" : "CONNECTED";
}
/** The same for the forms, which are proven by a submission that arrived and not by a test call. */
export function formState(list: { enabled: boolean; lastSuccessAt: Date | null; lastFailureAt: Date | null }[], failed = 0): ConnectionState {
  if (!list.length) return "NOT_CONNECTED";
  const on = list.filter((i) => i.enabled);
  if (!on.length) return "DISCONNECTED";
  if (on.some((i) => i.lastFailureAt && (!i.lastSuccessAt || i.lastFailureAt > i.lastSuccessAt)) || failed) return "ATTENTION";
  return on.some((i) => i.lastSuccessAt) ? "CONNECTED" : "WAITING";
}

/** Which application owns which data. One owner for each, so two applications never overwrite each other. */
export const DATA_OWNERSHIP: { data: string; owner: string; provider: "sampforce" | "samptrek" | "sampconnect" | "forms" | "bidx"; direction: string; edit: string; conflict: string }[] = [
  { data: "Clients and their contacts", owner: "SampForce", provider: "sampforce", direction: "SampForce to SampBidx, and back when somebody sends a client", edit: "Both. SampBidx may complete a client.", conflict: "A value a person wrote in SampBidx stays. The value from SampForce is shown next to it." },
  { data: "Request details, files and deadline", owner: "SampForce", provider: "sampforce", direction: "SampForce to SampBidx", edit: "SampBidx may correct the bid.", conflict: "Fields nobody changed follow SampForce. Changed fields stay. Closed bids never change." },
  { data: "Request status in the CRM", owner: "SampForce", provider: "sampforce", direction: "SampForce to SampBidx, for information", edit: "Only SampForce", conflict: "It never moves the status of a bid." },
  { data: "Bid status, prices and approvals", owner: "SampBidx", provider: "bidx", direction: "SampBidx to SampForce: the status only, no price", edit: "Only SampBidx", conflict: "SampForce shows it and cannot change it." },
  { data: "Vendors, costs and margins", owner: "SampBidx", provider: "bidx", direction: "Stays in SampBidx", edit: "Only SampBidx", conflict: "Never sent to another application." },
  { data: "Project, tasks, progress and closure", owner: "SampTrek", provider: "samptrek", direction: "SampTrek to SampBidx", edit: "Only SampTrek", conflict: "SampBidx shows the last state. An older message never replaces a newer one." },
  { data: "Won bid data for a new project", owner: "SampBidx", provider: "samptrek", direction: "SampBidx to SampTrek, once per bid", edit: "SampBidx until the transfer, then SampTrek", conflict: "A bid that has a project is refused a second time." },
  { data: "Conversations, calls and files in a chat", owner: "SampConnect", provider: "sampconnect", direction: "SampBidx opens them, nothing is copied", edit: "Only SampConnect", conflict: "None: there is one copy." },
  { data: "Client onboarding answers", owner: "Client Onboarding Form", provider: "forms", direction: "Form to SampBidx", edit: "Reviewers in SampBidx", conflict: "Reviewers' edits stay when the form is sent again. The original answers are kept." },
  { data: "Vendor onboarding answers", owner: "Vendor Onboarding Form", provider: "forms", direction: "Form to SampBidx", edit: "Reviewers in SampBidx", conflict: "Reviewers' edits stay when the form is sent again. The original answers are kept." },
];

/** Client fields by the names of SampForce's API, for organisations whose SampForce uses other fields. */
export const CLIENT_TARGETS: { key: string; label: string; kind: ValueKind }[] = [
  ["name", "Company name"], ["website", "Website"], ["industry", "Industry"], ["country", "Country", "country"], ["state", "State or province"], ["city", "City"], ["time_zone", "Time zone"], ["business_category", "Business category"], ["company_type", "Company type"], ["company_size", "Company size"], ["address", "Registered address"], ["billing_address", "Billing address"],
  ["registration_number", "Registration number"], ["tax_id", "Tax ID"], ["gstin", "GSTIN"], ["pan", "PAN"], ["currency", "Currency", "currency"], ["payment_terms", "Payment terms"], ["contact_person", "Contact person"], ["email", "Contact email", "email"], ["phone", "Contact phone", "phone"], ["designation", "Designation"], ["department", "Department"], ["code", "Client number there"], ["relationship", "Relationship"],
].map(([key, label, kind]) => ({ key, label, kind: (kind ?? "text") as ValueKind }));
const CLIENT_KNOWN = new Set(CLIENT_TARGETS.map((t) => t.key)), CLIENT_PARTS = /^(id|sampbidx_id|contacts|owner|archived|updated_at|created_at|profile|documents|portfolio|capabilities|services|certifications|description)(\.|$)/;
export const SAMPLE_CLIENT = { id: "sample-client", name: "Example Foods", website: "example.com", industry: "Food and beverages", country: "DE", city: "Berlin", contact_person: "Ada Example", email: "ada@example.com", phone: "+49 30 0000000", account_tier: "Gold" };
/** A client in the names SampBidx reads. `extra` are the fields nobody mapped: they are kept and shown on the client. */
export function readClient(item: Record<string, unknown>, map: FieldMap = {}, rules: MapRules = {}): { item: Record<string, unknown>; extra: Answer[]; problems: { field: string; message: string; blocking: boolean }[] } {
  const out = { ...item }, extra: Answer[] = [], problems: { field: string; message: string; blocking: boolean }[] = [];
  for (const [path, to] of Object.entries(map)) { const v = readPath(item, path); if (CLIENT_KNOWN.has(to) && v !== undefined && v !== null && v !== "") out[to] = v; }
  for (const a of flattenAnswers(item)) if (!CLIENT_PARTS.test(a.path) && !CLIENT_KNOWN.has(a.path) && !CLIENT_KNOWN.has(map[a.path])) extra.push({ ...a, label: map[a.path]?.startsWith("_extra:") ? map[a.path].slice(7) : a.label });
  for (const t of CLIENT_TARGETS) {
    const rule = rules[t.key]; if (!rule) continue;
    const res = applyRule(t.kind, out[t.key], rule);
    if (res.problem) problems.push({ field: t.key, message: `${t.label}: ${res.problem}`, blocking: false }); else if (res.value !== null) out[t.key] = res.value;
    if (rule.required && !out[t.key]) problems.push({ field: t.key, message: `${t.label} is missing`, blocking: true });
  }
  return { item: out, extra, problems };
}
export const mappingLabel = (kind: "rfq" | "client", key: string) => (kind === "rfq" ? rfqTarget(key)?.label : CLIENT_TARGETS.find((t) => t.key === key)?.label) ?? key;
