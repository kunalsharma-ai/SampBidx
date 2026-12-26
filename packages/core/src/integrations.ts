/**
 * Sampledge family integrations. Endpoint paths are defaults Super Admins can change
 * once the other team confirms its API. Nothing is ever reported as connected until a real test succeeds.
 */
export type ProviderKey = "sampforce" | "samptrek" | "sampconnect";
export type IntegrationStatus = "CONNECTED" | "NOT_CONNECTED" | "CONFIGURATION_REQUIRED" | "CONNECTION_ERROR" | "DISABLED_BY_CONSOLE";

export interface EndpointDef { key: string; method: "GET" | "POST" | "PUT"; path: string; label: string }
export interface ProviderDef {
  key: ProviderKey; name: string; tagline: string; feature: string;
  sends: string[]; receives: string[];
  endpoints: EndpointDef[];
  /** true: the other application creates the webhook signing secret and it is entered here; otherwise SampBidx creates it. */
  providerSecret?: boolean;
  webhookEvents: { event: string; label: string }[];
  options: { key: string; label: string; type: "boolean" | "number"; default: boolean | number; help: string }[];
}

export const PROVIDERS: ProviderDef[] = [
  {
    key: "sampforce", name: "SampForce", feature: "sampforce",
    tagline: "CRM: requests, clients and company profiles flow in; clients, profiles, bids and documents flow back.",
    receives: ["Requests", "Clients", "Company profiles"],
    sends: ["Clients", "Company profiles", "Bid information", "Quotation documents"],
    endpoints: [
      { key: "health", method: "GET", path: "/api/v1/sampbidx/health", label: "Health check" },
      { key: "listRfqs", method: "GET", path: "/api/v1/sampbidx/rfqs?updated_since={since}", label: "List requests changed since" },
      { key: "listClients", method: "GET", path: "/api/v1/sampbidx/clients?updated_since={since}", label: "List clients changed since" },
      { key: "listProfiles", method: "GET", path: "/api/v1/sampbidx/company-profiles?updated_since={since}", label: "List company profiles changed since" },
      { key: "pushClient", method: "POST", path: "/api/v1/sampbidx/clients", label: "Create or update a client" },
      { key: "pushProfile", method: "POST", path: "/api/v1/sampbidx/company-profiles", label: "Create or update a company profile" },
      { key: "pushBid", method: "POST", path: "/api/v1/sampbidx/bids", label: "Send bid information" },
      { key: "pushDocument", method: "POST", path: "/api/v1/sampbidx/documents", label: "Send a quotation document" },
      // Asked for in the SampForce specification. Until SampForce offers it, the status goes out with the bid.
      { key: "pushRfqStatus", method: "POST", path: "/api/v1/sampbidx/rfqs/{id}/status", label: "Tell the status of a request (asked for, not published yet)" },
    ],
    webhookEvents: [
      { event: "rfq.created", label: "New request" }, { event: "rfq.updated", label: "Request changed" },
      { event: "client.upserted", label: "Client created or changed" }, { event: "company_profile.upserted", label: "Company profile created or changed" },
      { event: "activity.upserted", label: "Work of a salesperson: call, meeting, note, follow-up or document" },
      { event: "sampforce.ping", label: "Test message from SampForce (answered, nothing stored)" },
    ],
    options: [
      { key: "autoRfqs", label: "Turn requests into bids automatically", type: "boolean", default: true, help: "Off: new requests wait under Incoming requests until somebody transfers them." },
      { key: "clientSync", label: "Synchronize clients", type: "boolean", default: true, help: "Off: clients and company profiles from SampForce are not read." },
      { key: "sendBidStatus", label: "Tell SampForce the bid status", type: "boolean", default: true, help: "Received, under review, in progress, submitted, approved, won or lost. Never a price." },
      { key: "autoSync", label: "Automatic sync", type: "boolean", default: false, help: "Pull changes on a schedule in addition to real-time webhooks." },
      { key: "syncEveryMinutes", label: "Sync every (minutes)", type: "number", default: 30, help: "15 to 1440 minutes." },
    ],
  },
  {
    key: "samptrek", name: "SampTrek", feature: "samptrek",
    tagline: "Project execution: won bids become SampTrek projects; status, progress, payment and closure come back for visibility.",
    sends: ["Won bid and project data"],
    receives: ["Projects and their status", "Progress", "Payment status", "Closure"],
    endpoints: [
      { key: "health", method: "GET", path: "/api/v1/integration/health", label: "Health check" },
      { key: "token", method: "POST", path: "/oauth/token", label: "Get an access token (OAuth 2.0 only)" },
      { key: "createProject", method: "POST", path: "/api/v1/projects", label: "Create project from a won bid" },
      { key: "listProjects", method: "GET", path: "/api/v1/projects", label: "List all projects (first sync)" },
      { key: "updatedSince", method: "GET", path: "/api/v1/projects/updated-since?since={since}", label: "List projects changed since" },
      { key: "getProject", method: "GET", path: "/api/v1/projects/{project_id}", label: "Read one project" },
      { key: "statusSummary", method: "GET", path: "/api/v1/projects/status-summary", label: "Number of projects per status" },
    ],
    webhookEvents: [
      { event: "project.created", label: "Project created" }, { event: "project.updated", label: "Project changed" },
      { event: "project.status_changed", label: "Project status changed" }, { event: "project.progress_updated", label: "Progress updated" },
      { event: "project.payment_updated", label: "Payment status updated" }, { event: "project.closed", label: "Project closed" },
    ],
    options: [
      { key: "autoPushWonBids", label: "Send won bids automatically", type: "boolean", default: true, help: "When a bid is marked Won or Partially won it is sent to SampTrek." },
      { key: "needsRelease", label: "Ask for a release before each transfer", type: "boolean", default: false, help: "On: a won bid waits until a Super Admin or an Admin releases it for SampTrek." },
      { key: "autoSync", label: "Automatic sync", type: "boolean", default: true, help: "Read changed projects on a schedule for the PM Dashboard, in addition to real-time webhooks." },
      { key: "syncEveryMinutes", label: "Sync every (minutes)", type: "number", default: 15, help: "5 to 1440 minutes." },
    ],
  },
  {
    key: "sampconnect", name: "SampConnect", feature: "sampconnect",
    tagline: "Communication: chat with the people of your organisation and about each bid and client, opened already signed in.",
    sends: ["Names and emails of your people", "Bid and client titles with a link back", "Team names and who is in them"],
    receives: ["Chat of the record", "New message notices, without the text"],
    // SampConnect's module API, as published in its repository (docs/sampledge-modules.md). It makes its own webhook secret.
    providerSecret: true,
    endpoints: [
      { key: "health", method: "GET", path: "/api/v1/integration/me", label: "Check the key" },
      { key: "linkUser", method: "PUT", path: "/api/v1/integration/identities", label: "Link a person" },
      { key: "openRecord", method: "PUT", path: "/api/v1/integration/records", label: "Open the chat of a record" },
      { key: "launch", method: "POST", path: "/api/v1/integration/launch", label: "Sign a person in" },
      { key: "findRecord", method: "GET", path: "/api/v1/integration/records/{type}/{id}", label: "Find a group chat" },
      { key: "personSession", method: "POST", path: "/api/v1/integration/widget-sessions", label: "Act for a person who opens a one-to-one chat" },
      { key: "openDirect", method: "POST", path: "/api/v1/conversations", label: "Open a one-to-one chat" },
      { key: "endSession", method: "POST", path: "/api/v1/auth/logout", label: "End that person's session" },
    ],
    webhookEvents: [{ event: "message.created", label: "New message in a linked chat" }],
    options: [
      { key: "privateChats", label: "New record channels are set to Private in SampConnect", type: "boolean", default: false, help: "SampConnect makes them public to the whole organisation unless its administrator changes this. SampBidx cannot check it, so the chat buttons stay hidden until you confirm it here." },
    ],
  },
];

export const providerByKey = (k: string) => PROVIDERS.find((p) => p.key === k);

export const INTEGRATION_STATUS_LABEL: Record<IntegrationStatus, string> = {
  CONNECTED: "Connected", NOT_CONNECTED: "Not connected", CONFIGURATION_REQUIRED: "Configuration required",
  CONNECTION_ERROR: "Connection error", DISABLED_BY_CONSOLE: "Disabled by Console Admin",
};

/** Maps the stored connection state to the status shown on cards. */
export function integrationStatus(allocated: boolean, conn: { status: string; baseUrl?: string | null; enabled?: boolean } | null): IntegrationStatus {
  if (!allocated) return "DISABLED_BY_CONSOLE";
  if (!conn || !conn.baseUrl || conn.status === "NOT_CONFIGURED" || conn.enabled === false) return "NOT_CONNECTED";
  if (conn.status === "CONNECTED") return "CONNECTED";
  if (conn.status === "ERROR") return "CONNECTION_ERROR";
  return "CONFIGURATION_REQUIRED";
}

/** Endpoint paths used before the SampForce team published its API (16 Dec 2026). Stored copies are upgraded to the current defaults. */
export const LEGACY_ENDPOINT_PATHS: Record<string, Record<string, string>> = {
  sampforce: {
    health: "/api/v1/health", listRfqs: "/api/v1/rfqs?updated_since={since}", listClients: "/api/v1/clients?updated_since={since}",
    listProfiles: "/api/v1/company-profiles?updated_since={since}", pushClient: "/api/v1/clients", pushProfile: "/api/v1/company-profiles",
    pushBid: "/api/v1/bids", pushDocument: "/api/v1/documents",
  },
  sampconnect: { health: "/api/v1/health" },
};

/** Turns an error body from a Sampledge API into one readable line. SampForce: {"error":{"code","message","requestId","details":[{path,message}]}}. */
export function describeApiError(status: number, text: string): { code: string | null; message: string; requestId: string | null } {
  try {
    const j = JSON.parse(text) as { error?: { code?: string; message?: string; requestId?: string; details?: unknown } | string; message?: string };
    if (j.error && typeof j.error === "object") {
      const list = (Array.isArray(j.error.details) ? j.error.details : []) as { path?: string; message?: string }[];
      const det = list.map((d) => (d.path ? `${d.path}: ${d.message}` : d.message)).filter(Boolean).join("; ");
      return { code: j.error.code ?? null, message: `${j.error.message ?? `HTTP ${status}`}${det ? ` (${det})` : ""}`, requestId: j.error.requestId ?? null };
    }
    if (typeof j.message === "string") return { code: typeof j.error === "string" ? j.error : null, message: j.message, requestId: null };
  } catch { /* not JSON */ }
  return { code: null, message: text ? text.slice(0, 200) : `HTTP ${status}`, requestId: null };
}

/**
 * Joins a configured base URL and an endpoint path without doubling the shared part, so both
 * "https://host" and "https://host/api/v1/sampbidx" (or a hosting prefix such as "https://host/sf") work
 * with the path "/api/v1/sampbidx/health". Query strings in the path are kept.
 */
export function joinBaseUrl(base: string, path: string): string {
  const u = new URL(base);
  const [p, q] = path.split("?");
  const baseSeg = u.pathname.split("/").filter(Boolean);
  const pathSeg = p.split("/").filter(Boolean);
  let overlap = 0;
  for (let k = Math.min(baseSeg.length, pathSeg.length); k > 0; k--) {
    if (baseSeg.slice(baseSeg.length - k).join("/") === pathSeg.slice(0, k).join("/")) { overlap = k; break; }
  }
  u.pathname = "/" + [...baseSeg, ...pathSeg.slice(overlap)].join("/") + (p.endsWith("/") && pathSeg.length ? "/" : "");
  u.search = q ? `?${q}` : "";
  return u.toString();
}

/**
 * Reads SampConnect's signature header: "t=<unix seconds>,v1=<hex HMAC-SHA256 of t.body>". While a secret is
 * being changed there can be more than one v1 value.
 */
export function parseSampledgeSignature(header: string | null | undefined): { timestamp: number; signatures: string[] } | null {
  let timestamp = NaN;
  const signatures: string[] = [];
  for (const part of (header ?? "").split(",")) {
    const [k, v] = part.trim().split("=", 2);
    if (k === "t" && v) timestamp = Number(v);
    else if (k === "v1" && v && /^[0-9a-f]{64}$/.test(v)) signatures.push(v);
  }
  return Number.isFinite(timestamp) && signatures.length ? { timestamp, signatures } : null;
}
