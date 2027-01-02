import { BadRequestException, NotFoundException } from "@nestjs/common";
import type { Feature, Plan } from "@prisma/client";
import { ACCESS_LEVELS, LIMITS, type LimitKey } from "@sampbidx/core";
import type { MasterDesk } from "../desk";
import { area, change, cols, edit, list, many, num, only, options, pick, row, text, whole, words, yes, type Command, type Field, type List, type Values } from "../kit";

// ---------------------------------------------------------------- plans
const AMOUNTS = LIMITS.filter((l) => l.key !== "rfqsPerMonth"), FIXED = ["users", "storageGb"];
const CYCLE = options({ MONTHLY: "Monthly", QUARTERLY: "Quarterly", ANNUAL: "Annual", CUSTOM: "Own number of days" });
type Limits = Partial<Record<LimitKey, number | null>>;
const planForm = (p: Omit<Plan, "price" | "discountPercent"> & { price: unknown; discountPercent: unknown }): Values => ({
  name: p.name, description: p.description, price: String(p.price), currency: p.currency, billingCycle: p.billingCycle, customCycleDays: p.customCycleDays, trialDays: p.trialDays, discountPercent: Number(p.discountPercent), category: p.category, listed: p.listed, features: p.features.join(","),
  ...Object.fromEntries(AMOUNTS.map((l) => [`limit_${l.key}`, (p.limits as Limits)[l.key] ?? null])),
});
const PLAN = (c: { features: { value: string; label: string }[] }): Field[] => [
  text("name", "Name", { required: true }), area("description", "Description"), text("price", "Price", { required: true, help: "Such as 499 or 499.00" }), text("currency", "Currency", { required: true, help: "Three letters, such as USD" }), pick("billingCycle", "Billing", { required: true, options: CYCLE }), num("customCycleDays", "Days of an own cycle", { min: 1, max: 3650 }),
  num("trialDays", "Trial days", { min: 0, max: 365 }), num("discountPercent", "Discount, %", { min: 0, max: 100 }), text("category", "Category"), yes("listed", "Clients can see and ask for it"), many("features", "Features", { options: c.features }),
  ...AMOUNTS.map((l) => num(`limit_${l.key}`, `Limit: ${l.label}`, FIXED.includes(l.key) ? { required: true, min: l.key === "users" ? 1 : 0 } : { min: l.key === "superAdmins" ? 1 : 0, help: "Empty: no limit" })),
];
const planBody = (n: Values, had: Limits = {}) => ({
  name: n.name, description: n.description ?? "", price: n.price, currency: n.currency, billingCycle: n.billingCycle, customCycleDays: n.customCycleDays ?? null, trialDays: n.trialDays ?? 0, discountPercent: n.discountPercent ?? 0, category: n.category ?? "", listed: n.listed ?? false, features: list(n.features),
  limits: { ...("rfqsPerMonth" in had ? { rfqsPerMonth: had.rfqsPerMonth } : {}), ...Object.fromEntries(AMOUNTS.filter((l) => (n[`limit_${l.key}`] ?? null) !== null || l.key in had).map((l) => [l.key, n[`limit_${l.key}`] ?? null])) },
});
const plan = async (d: MasterDesk, id: string) => { const p = await d.prisma.plan.findUnique({ where: { id }, include: { _count: { select: { tenants: true } } } }); if (!p) throw new NotFoundException("Plan not found"); return p; };
const onIt = (n: number) => (n ? [`${n} ${n === 1 ? "client is" : "clients are"} on this plan. The change counts for them at once.`] : []);

const plans: List = {
  resource: "plans", label: "Plans", group: "Plans and features", scope: "plans.read",
  columns: cols({ name: ["Plan"], status: ["Status", "status"], price: ["Price"], billing: ["Billing"], discount: ["Discount, %", "number"], trialDays: ["Trial days", "number"], users: ["Users", "number"], features: ["Features", "number"], clients: ["Clients on it", "number"], custom: ["Made for one client", "boolean"] }),
  page: async (d, q) => whole((await d.console.plans()).map((p) => row(p.id, p.name, {
    name: p.name, status: words(p.status), price: `${p.currency} ${p.price}`, billing: p.billingCycle === "CUSTOM" ? `Every ${p.customCycleDays ?? 30} days` : words(p.billingCycle), discount: Number(p.discountPercent), trialDays: p.trialDays, users: (p.limits as Limits).users, features: p.features.length, clients: p.clients, custom: !!p.forTenantId,
  }, { ...planForm(p), status: p.status })), q),
};
const planCommands: Command[] = [
  { type: "plan.create", label: "Add a plan", scope: "plans.write", target: null, list: "plans", fields: PLAN, plan: async ({ d, u, p }) => ({ label: String(p.name), basis: null, changes: [change("name", "Plan", null, p.name), change("price", "Price", null, `${p.currency} ${p.price}`), change("features", "Features", null, list(p.features).length)], run: async () => { await d.console.createPlan(u, planBody(p)); } }) },
  edit({ type: "plan.update", label: "Edit plan", scope: "plans.write", target: "plans", sensitive: true, fields: PLAN, read: async (d, id) => { const p = await plan(d, id); return { label: p.name, now: planForm(p) }; }, warn: async ({ d, id }) => onIt((await plan(d, id))._count.tenants),
    save: async ({ d, u, id }, n, c) => { const p = await plan(d, id), all = planBody(n, p.limits as Limits), keys = new Set(c.map((k) => (k.startsWith("limit_") ? "limits" : k))); await d.console.updatePlan(u, id, Object.fromEntries(Object.entries(all).filter(([k]) => keys.has(k)))); } }),
  { type: "plan.status", label: "Change status", description: "An archived plan cannot be given to a client any more", scope: "plans.write", target: "plans", fields: [{ ...pick("status", "Status", { required: true, options: options(["ACTIVE", "INACTIVE", "ARCHIVED"]) }), from: "f_status" }],
    async plan({ d, u, id, p }) { const x = await plan(d, id); if (x.status === p.status) throw new BadRequestException("The plan has this status already"); return { label: x.name, basis: x.version, changes: [change("status", "Status", words(x.status), words(String(p.status)))], warnings: p.status !== "ACTIVE" && x._count.tenants ? [`${x._count.tenants} ${x._count.tenants === 1 ? "client keeps" : "clients keep"} this plan.`] : [], run: async () => { await d.console.updatePlan(u, id, { status: p.status }); } }; } },
  { type: "plan.duplicate", label: "Duplicate", scope: "plans.write", target: "plans", fields: [], async plan({ d, u, id }) { const x = await plan(d, id); return { label: x.name, basis: x.version, changes: [change("name", "New plan", null, `${x.name} (copy)`), change("status", "Status", null, "Inactive")], run: async () => { await d.console.duplicatePlan(u, id); } }; } },
];

// ---------------------------------------------------------------- features
const LEVEL = options(ACCESS_LEVELS);
const featureForm = (f: Feature): Values => ({ name: f.name, description: f.description, module: f.module, maxLevel: f.maxLevel, dependsOn: f.dependsOn.join(","), sortOrder: f.sortOrder });
const FEATURE = (c: { features: { value: string; label: string }[]; modules: { value: string; label: string }[] }): Field[] => [text("name", "Name", { required: true }), area("description", "Description"), pick("module", "Module", { required: true, options: c.modules }), pick("maxLevel", "Most anybody can do", { required: true, options: LEVEL }), many("dependsOn", "Needs", { options: c.features, help: "Works only while these are on" }), num("sortOrder", "Place in the list")];
const feature = async (d: MasterDesk, key: string) => { const f = await d.prisma.feature.findUnique({ where: { key } }); if (!f) throw new NotFoundException("Feature not found"); return f; };
const features: List = {
  resource: "features", label: "Features", group: "Plans and features", scope: "features.read", description: "Switches for everybody. For one plan, company, role or person use the control centre.",
  columns: cols({ name: ["Feature"], module: ["Module"], status: ["Status", "status"], clients: ["Clients with it", "number"] }),
  async page(d, q) {
    const [rows, gone, modules] = await Promise.all([d.console.features(), d.console.features("true"), d.console.modules()]), names = new Map(modules.map((m) => [m.key, m.name]));
    return whole([...rows, ...gone].map((f) => row(f.key, f.name, { name: f.name, module: names.get(f.module), status: f.deletedAt ? "Removed" : !f.enabled ? "Off" : f.locked ? "Locked" : "On", clients: f.clients }, featureForm(f))), q);
  },
};
const there = (r: Values) => r.status !== "Removed";
const flip = (type: string, label: string, body: { enabled?: boolean; locked?: boolean }, when: string[], to: string, warning?: string): Command => ({
  type: `feature.${type}`, label, scope: "features.write", target: "features", fields: [], sensitive: !!warning, when: (r) => when.includes(String(r.status)),
  async plan({ d, u, id }) { const f = await feature(d, id), needed = warning ? await d.prisma.feature.findMany({ where: { dependsOn: { has: id }, deletedAt: null, enabled: true }, select: { name: true } }) : []; return { label: f.name, basis: f.version, changes: [change("status", "Status", !f.enabled ? "Off" : f.locked ? "Locked" : "On", to)], warnings: [...(warning ? [warning] : []), ...(needed.length ? [`These need it and stop working too: ${needed.map((x) => x.name).join(", ").slice(0, 400)}`] : [])], run: async () => { await d.console.updateFeature(u, id, body); } }; },
});
const featureCommands: Command[] = [
  { type: "feature.create", label: "Add a feature", description: "A feature that is not built yet. It can be planned and given to clients, but does nothing until it is built.", scope: "features.write", target: null, list: "features", fields: (c) => [text("key", "Key", { required: true, help: "Lowercase letters, numbers or underscores" }), ...FEATURE(c).map((f) => (f.key === "maxLevel" ? { ...f, required: false } : f)), yes("enabled", "Switch it on")],
    plan: async ({ d, u, p }) => ({ label: String(p.name), basis: null, changes: [change("name", "Feature", null, p.name), change("key", "Key", null, p.key), change("enabled", "On", null, p.enabled ?? false)], run: async () => { await d.console.createFeature(u, { ...p, enabled: p.enabled ?? false, dependsOn: list(p.dependsOn) }); } }) },
  edit({ type: "feature.update", label: "Edit feature", scope: "features.write", target: "features", when: there, fields: FEATURE, read: async (d, id) => { const f = await feature(d, id); return { label: f.name, basis: f.version, now: featureForm(f) }; },
    save: async ({ d, u, id }, n, c) => { const b = only(n, c); await d.console.updateFeature(u, id, { ...b, ...("dependsOn" in b ? { dependsOn: list(b.dependsOn) } : {}), ...("sortOrder" in b ? { sortOrder: b.sortOrder ?? 999 } : {}) }); } }),
  flip("on", "Switch on", { enabled: true }, ["Off"], "On"), flip("off", "Switch off", { enabled: false }, ["On", "Locked"], "Off", "Nobody can use it any more, at any client. Records stay."),
  flip("lock", "Lock", { locked: true }, ["On"], "Locked", "Everybody still sees it, and nobody can open it."), flip("unlock", "Unlock", { locked: false }, ["Locked"], "On"),
  { type: "feature.delete", label: "Remove", description: "Takes it out of every plan and company. Records stay, and it can be restored.", scope: "features.write", target: "features", sensitive: true, when: there, fields: [text("confirmKey", "Type the key of the feature to confirm", { required: true })],
    async plan({ d, u, id, p }) { const f = await feature(d, id); if (p.confirmKey !== id) throw new BadRequestException(`Type ${id} to confirm`); return { label: f.name, basis: f.version, changes: [change("status", "Status", f.enabled ? "On" : "Off", "Removed")], run: async () => { await d.console.deleteFeature(u, id, p); } }; } },
  { type: "feature.restore", label: "Restore", description: "It comes back switched off", scope: "features.write", target: "features", when: (r) => !there(r), fields: [], async plan({ d, u, id }) { const f = await feature(d, id); return { label: f.name, basis: f.version, changes: [change("status", "Status", "Removed", "Off")], run: async () => { await d.console.restoreFeature(u, id); } }; } },
];

// ---------------------------------------------------------------- modules
const moduleOf = async (d: MasterDesk, key: string) => { const m = await d.prisma.featureModule.findUnique({ where: { key } }); if (!m) throw new NotFoundException("Module not found"); return m; };
const modules: List = {
  resource: "modules", label: "Modules", group: "Plans and features", scope: "features.read", description: "The groups the features stand in",
  columns: cols({ name: ["Module"], features: ["Features", "number"], builtin: ["Built in", "boolean"], place: ["Place", "number"] }),
  async page(d, q) { const [m, n] = await Promise.all([d.console.modules(), d.prisma.feature.groupBy({ by: ["module"], where: { deletedAt: null }, _count: true })]); return whole(m.map((x) => row(x.key, x.name, { name: x.name, features: n.find((y) => y.module === x.key)?._count ?? 0, builtin: x.isSystem, place: x.sortOrder }, { name: x.name, sortOrder: x.sortOrder })), q); },
};
const MODULE = [text("name", "Name", { required: true }), num("sortOrder", "Place in the list")];
const moduleCommands: Command[] = [
  { type: "module.create", label: "Add a module", scope: "features.write", target: null, list: "modules", fields: [text("key", "Key", { required: true, help: "Lowercase letters, numbers or underscores" }), ...MODULE], async plan({ d, u, p }) { if (await d.prisma.featureModule.findUnique({ where: { key: String(p.key).toLowerCase() } })) throw new BadRequestException("A module with this key already exists"); return { label: String(p.name), basis: null, changes: [change("name", "Module", null, p.name)], run: async () => { await d.console.createModule(u, p); } }; } },
  edit({ type: "module.update", label: "Edit module", scope: "features.write", target: "modules", fields: MODULE, read: async (d, id) => { const m = await moduleOf(d, id); return { label: m.name, now: { name: m.name, sortOrder: m.sortOrder } }; }, save: async ({ d, u, id }, n, c) => { await d.console.updateModule(u, id, Object.fromEntries(c.filter((k) => n[k] !== null).map((k) => [k, n[k]]))); } }),
  { type: "module.delete", label: "Delete", description: "Only an own module without features", scope: "features.write", target: "modules", sensitive: true, when: (r) => !r.builtin && !r.features, fields: [], async plan({ d, u, id }) { const m = await moduleOf(d, id); return { label: m.name, basis: m.updatedAt, changes: [change("name", "Module", m.name, null)], run: async () => { await d.console.deleteModule(u, id); } }; } },
];
export const PLAN_LISTS = [plans, features, modules];
export const PLAN_COMMANDS = [...planCommands, ...featureCommands, ...moduleCommands];
