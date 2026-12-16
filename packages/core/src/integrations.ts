/**
 * Sampledge family integrations. Endpoint paths are defaults the Super Workspace can change
 * once the other team confirms its API. Nothing is ever reported as connected until a real test succeeds.
 */
export type ProviderKey = "sampforce" | "samptrek" | "sampconnect";
export type IntegrationStatus = "CONNECTED" | "NOT_CONNECTED" | "CONFIGURATION_REQUIRED" | "CONNECTION_ERROR" | "DISABLED_BY_CONSOLE";

export interface EndpointDef { key: string; method: "GET" | "POST" | "PUT"; path: string; label: string }
export interface ProviderDef {
  key: ProviderKey; name: string; tagline: string; feature: string;
  sends: string[]; receives: string[];
  endpoints: EndpointDef[];
  webhookEvents: { event: string; label: string }[];
  options: { key: string; label: string; type: "boolean" | "number"; default: boolean | number; help: string }[];
}

export const PROVIDERS: ProviderDef[] = [
  {
    key: "sampforce", name: "SAMPFORCE", feature: "sampforce",
    tagline: "CRM: RFQs, clients and company profiles flow in; clients, profiles, bids and documents flow back.",
    receives: ["RFQs", "Clients", "Company profiles"],
    sends: ["Clients", "Company profiles", "Bid information", "Quotation documents"],
    endpoints: [
      { key: "health", method: "GET", path: "/api/v1/health", label: "Health check" },
      { key: "listRfqs", method: "GET", path: "/api/v1/rfqs?updated_since={since}", label: "List RFQs changed since" },
      { key: "listClients", method: "GET", path: "/api/v1/clients?updated_since={since}", label: "List clients changed since" },
      { key: "listProfiles", method: "GET", path: "/api/v1/company-profiles?updated_since={since}", label: "List company profiles changed since" },
      { key: "pushClient", method: "POST", path: "/api/v1/clients", label: "Create or update a client" },
      { key: "pushProfile", method: "POST", path: "/api/v1/company-profiles", label: "Create or update a company profile" },
      { key: "pushBid", method: "POST", path: "/api/v1/bids", label: "Send bid information" },
      { key: "pushDocument", method: "POST", path: "/api/v1/documents", label: "Send a quotation document" },
    ],
    webhookEvents: [
      { event: "rfq.created", label: "New RFQ" }, { event: "rfq.updated", label: "RFQ changed" },
      { event: "client.upserted", label: "Client created or changed" }, { event: "company_profile.upserted", label: "Company profile created or changed" },
    ],
    options: [
      { key: "autoSync", label: "Automatic sync", type: "boolean", default: false, help: "Pull changes on a schedule in addition to real-time webhooks." },
      { key: "syncEveryMinutes", label: "Sync every (minutes)", type: "number", default: 30, help: "15 to 1440 minutes." },
    ],
  },
  {
    key: "samptrek", name: "SAMPTREK", feature: "samptrek",
    tagline: "Project execution: won bids become SAMPTREK projects; status, progress, payment and closure come back for visibility.",
    sends: ["Won bid and project data"],
    receives: ["Project status", "Progress", "Payment status", "Closure"],
    endpoints: [
      { key: "health", method: "GET", path: "/api/v1/health", label: "Health check" },
      { key: "createProject", method: "POST", path: "/api/v1/projects", label: "Create project from a won bid" },
      { key: "getProject", method: "GET", path: "/api/v1/projects/{id}", label: "Read project status" },
    ],
    webhookEvents: [
      { event: "project.status_changed", label: "Project status changed" }, { event: "project.progress_updated", label: "Progress updated" },
      { event: "project.payment_updated", label: "Payment status updated" }, { event: "project.closed", label: "Project closed" },
    ],
    options: [
      { key: "autoPushWonBids", label: "Send won bids automatically", type: "boolean", default: true, help: "When a bid is marked Won or Partially won it is sent to SAMPTREK." },
    ],
  },
  {
    key: "sampconnect", name: "SAMPCONNECT", feature: "sampconnect",
    tagline: "Communication: chat and call links, user sync, references and notifications.",
    sends: ["Users", "Chat and call requests", "Record references", "Notifications"],
    receives: ["Chat and call links", "Delivery events"],
    endpoints: [
      { key: "health", method: "GET", path: "/api/v1/health", label: "Health check" },
      { key: "syncUsers", method: "POST", path: "/api/v1/users/sync", label: "Sync users" },
      { key: "chatLink", method: "POST", path: "/api/v1/links/chat", label: "Create chat link" },
      { key: "callLink", method: "POST", path: "/api/v1/links/call", label: "Create call link" },
      { key: "notify", method: "POST", path: "/api/v1/notifications", label: "Send notification" },
    ],
    webhookEvents: [{ event: "user.linked", label: "User linked" }, { event: "message.received", label: "Message received" }],
    options: [{ key: "forwardNotifications", label: "Forward SampBidX notifications", type: "boolean", default: false, help: "Also deliver bell notifications through SAMPCONNECT." }],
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
