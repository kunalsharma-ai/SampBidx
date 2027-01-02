/**
 * What SampBidX offers the Master Samp Console, in the shape of its integration contract (version 1). Read-only: no write
 * scopes and no commands. Like the Console itself, it has nothing about RFQs, bids or their prices, not even a count.
 */
export const MASTER_APP_KEY = "sampbidx";
export const CONNECTION_SCOPE = "connection";
export const STATS_SCOPE = "stats.read";

const SCOPES = [
  { key: "clients.read", label: "See client companies, with their contact email address", area: "clients" },
  { key: "registrations.read", label: "See requests for new companies, with contact details", area: "clients" },
  { key: "users.read", label: "See users of every client, with their email addresses", area: "users" },
  { key: "admins.read", label: "See the Console Admin account", area: "admins" },
  { key: "plans.read", label: "See subscription plans and what they cost", area: "plans" },
  { key: "features.read", label: "See features, and whether they are on", area: "features" },
  { key: "tickets.read", label: "See account requests of clients, without the messages", area: "tickets" },
  { key: "enquiries.read", label: "See website enquiries, with contact details", area: "enquiries" },
  { key: "audit.read", label: "See the Console audit log", area: "audit" },
  { key: STATS_SCOPE, label: "See counts", area: "stats" },
].map((s) => ({ ...s, access: "read" }));

type Kind = "text" | "number" | "date" | "status" | "boolean";
const cols = (c: Record<string, [label: string, kind?: Kind]>) => Object.entries(c).map(([key, [label, kind = "text"]]) => ({ key, label, kind }));
export const LISTS = [
  { resource: "organisations", label: "Clients", scope: "clients.read", columns: cols({ name: ["Company"], plan: ["Plan"], status: ["Status", "status"], subscription: ["Subscription", "status"], endsAt: ["Ends", "date"], users: ["Active users", "number"], capacity: ["Users in the plan", "number"], email: ["Contact email"], country: ["Country"], createdAt: ["Registered", "date"] }) },
  { resource: "registrations", label: "New company requests", scope: "registrations.read", columns: cols({ ref: ["Number"], company: ["Company"], name: ["Name"], email: ["Email"], phone: ["Phone"], country: ["Country"], status: ["Status", "status"], source: ["Came from"], createdAt: ["Received", "date"], decidedAt: ["Decided", "date"] }) },
  { resource: "users", label: "Users", scope: "users.read", columns: cols({ name: ["Name"], email: ["Email"], client: ["Client"], role: ["Role"], status: ["Status", "status"], twoStep: ["Two-step sign-in", "boolean"], lastLoginAt: ["Last sign-in", "date"], createdAt: ["Added", "date"] }) },
  { resource: "admins", label: "Console Admin", scope: "admins.read", columns: cols({ name: ["Name"], email: ["Email"], status: ["Status", "status"], twoStep: ["Two-step sign-in", "boolean"], lastLoginAt: ["Last sign-in", "date"] }) },
  { resource: "plans", label: "Plans", scope: "plans.read", columns: cols({ name: ["Plan"], status: ["Status", "status"], price: ["Price"], billing: ["Billing"], discount: ["Discount, %", "number"], trialDays: ["Trial days", "number"], users: ["Users", "number"], features: ["Features", "number"], clients: ["Clients on it", "number"], custom: ["Made for one client", "boolean"] }) },
  { resource: "features", label: "Features", scope: "features.read", columns: cols({ name: ["Feature"], module: ["Module"], status: ["Status", "status"], clients: ["Clients with it", "number"] }) },
  { resource: "tickets", label: "Account requests", scope: "tickets.read", columns: cols({ number: ["Number", "number"], subject: ["Subject"], client: ["Client"], raisedBy: ["From"], priority: ["Priority"], status: ["Status", "status"], createdAt: ["Sent", "date"], lastMessageAt: ["Last message", "date"], resolvedAt: ["Resolved", "date"] }) },
  { resource: "enquiries", label: "Website enquiries", scope: "enquiries.read", columns: cols({ ref: ["Number"], name: ["Name"], company: ["Company"], email: ["Email"], phone: ["Phone"], country: ["Country"], kind: ["Kind"], subject: ["Subject"], message: ["Message"], status: ["Status", "status"], source: ["Came from"], createdAt: ["Received", "date"] }) },
  { resource: "audit", label: "Console audit log", scope: "audit.read", columns: cols({ at: ["When", "date"], who: ["Who"], what: ["What"], client: ["Client"], ip: ["IP address"] }) },
] as const;
export type ListKey = (typeof LISTS)[number]["resource"];

const env = process.env.NODE_ENV ?? "";
export const manifest = (modules: { key: string; label: string }[]) => ({
  contract: 1,
  application: { key: MASTER_APP_KEY, name: "SampBidX", version: process.env.SAMPBIDX_VERSION || "local", environment: ["production", "staging", "test"].includes(env) ? env : "development" },
  modules, scopes: SCOPES, resources: LISTS, commands: [],
});
