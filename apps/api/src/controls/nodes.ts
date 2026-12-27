import { MASTER_LISTS, type ConsoleFeature, type Manifest, type NodeKind } from "@sampbidx/core";

/** One thing the Console Admin can control, as the control centre lists it. */
export interface NodeRow { key: string; kind: NodeKind; name: string; parent: string | null; feature: string | null; search: string; data: Record<string, unknown> }

/** Modules whose features connect SampBidx with something outside. */
const OUTSIDE = new Set(["integrations", "onboarding", "communication"]);
const ALSO = new Set(["mailer", "client_portal", "currency_rates", "company_logos", "scheduling"]);
export const isIntegration = (f: { key: string; module: string }) => OUTSIDE.has(f.module) || ALSO.has(f.key);
/** Operations whose area does not say which feature they belong to */
const words = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, " ").trim().toLowerCase();
const VERB: Record<string, string> = { GET: "Read", POST: "Create or run", PUT: "Save", PATCH: "Change", DELETE: "Remove" };
const AREA: Record<string, string> = { auth: "Sign-in and account", people: "Presence and profile", notifications: "Notifications", master: "Master Data", records: "Archive and deletion", files: "Files", subscription: "Subscription", organisation: "Organisation and people", access: "Access management", meta: "Platform", support: "Support", chat: "Chat", imports: "Import", rfqs: "Requests", ops: "Bid operations" };

/** Everything in the program as a list. `routes`: the feature an address needs according to route-access.ts. */
export function nodesOf(m: Manifest, features: (ConsoleFeature | { key: string; module: string; name: string; description: string; dependsOn: string[] })[], modules: { key: string; name: string }[], routes: (method: string, path: string, feature?: string) => string | null): NodeRow[] {
  const out: NodeRow[] = [], names = new Map<string, string>();
  const add = (r: Omit<NodeRow, "search"> & { more?: string }) => { const { more, ...n } = r; names.set(n.key, n.name); out.push({ ...n, search: words(`${n.name} ${n.key.slice(n.key.indexOf(":") + 1)} ${n.parent ? names.get(n.parent) ?? "" : ""} ${more ?? ""}`) }); };
  for (const x of modules) add({ key: `module:${x.key}`, kind: "module", name: x.name, parent: null, feature: null, data: {} });
  for (const f of features) add({ key: `feature:${f.key}`, kind: "feature", name: f.name, parent: `module:${f.module}`, feature: f.key, data: { description: f.description, ...(isIntegration(f) ? { integration: true } : {}) }, more: f.description });
  for (const e of m.menu) add({ key: `${e.kind}:${e.key}`, kind: e.kind, name: e.name, parent: e.parent ? `section:${e.parent}` : null, feature: null, data: {} });
  const kindOf = new Map(m.menu.map((e) => [e.key, e.kind]));
  for (const p of m.pages) add({ key: `page:${p.path}`, kind: "page", name: p.name, parent: p.entry ? `${kindOf.get(p.entry) ?? "entry"}:${p.entry}` : p.under ? `page:${p.under}` : null, feature: p.features[0] ?? null, data: { path: p.path, features: p.features }, more: p.path });
  for (const f of m.forms) {
    add({ key: `form:${f.key}`, kind: "form", name: f.name, parent: f.pages[0] ? `page:${f.pages[0]}` : null, feature: null, data: { pages: f.pages, saves: f.sends?.length ?? 0, ...(f.outside ? { outside: true } : {}) }, more: "form" });
    for (const x of f.fields) add({ key: `field:${x.id}`, kind: "field", name: x.label, parent: `form:${f.key}`, feature: null, data: { saved: !!x.saves?.length, ...(x.must ? { must: true } : {}), ...(x.list ? { list: x.list } : {}), ...(x.control ? { control: x.control } : {}) }, more: `field ${x.prop ?? ""} ${f.name}` });
  }
  for (const w of m.widgets) add({ key: `widget:${w.key}`, kind: "widget", name: w.name, parent: null, feature: null, data: { board: w.key.split(".")[0] }, more: "dashboard part" });
  for (const l of [...MASTER_LISTS, { key: "countries", label: "Countries", hint: "All countries with phone code and currency" }]) add({ key: `list:${l.key}`, kind: "list", name: l.label, parent: "feature:master_data", feature: "master_data", data: { hint: l.hint }, more: `${l.hint} dropdown list master data` });
  for (const o of m.operations) {
    if (o.kind === "console") continue; const feature = routes(o.method, o.path, o.feature), outside = o.kind === "public" || /^\/(v1|hooks|integration)/.test(o.path);
    add({ key: `operation:${o.method} ${o.path}`, kind: "operation", name: `${VERB[o.method] ?? o.method}: ${o.path.split("/").filter((s) => s && !s.startsWith(":")).join(" / ").replace(/-/g, " ")}`, parent: feature ? `feature:${feature}` : null, feature, data: { method: o.method, path: o.path, area: AREA[o.area] ?? o.area.charAt(0).toUpperCase() + o.area.slice(1), ...(o.kind === "public" ? { public: true } : {}), ...(outside ? { integration: true } : {}) }, more: `api ${o.area}` });
  }
  return out;
}
