import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { RequestMethod, type INestApplication } from "@nestjs/common";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { ModulesContainer } from "@nestjs/core";
import { PrismaClient } from "@prisma/client";
import { SYSTEM_FEATURES } from "@sampbidx/core";
import { REGISTRY } from "@sampbidx/core/dist/registry.generated";
import { ControlService } from "../src/controls/control.service";
import { CatalogService } from "../src/common/catalog.service";
import { closedTenantIds } from "../src/common/organisation";
import { agent, makeApp, resetDb, setupConsole, signIn } from "./helpers";

/** The control centre: whatever the Console Admin decides holds in the API at once, for companies, workspaces, roles and people, and nobody below gets around it. */
const prisma = new PrismaClient();
type Agent = ReturnType<typeof agent>;
type Org = { id: string; s: Agent; owner: string; admin: { id: string; s: Agent }; member: { id: string; s: Agent }; second: { id: string; s: Agent }; team: string; client: string };
let app: INestApplication, owner: Agent, planA = "", planB = "", a: Org, b: Org, control: ControlService;

async function organisation(name: string, slug: string, planId: string): Promise<Org> {
  const r = await owner.post("/console/clients").send({ name, slug, planId, limitOverrides: { users: 40 }, admin: { name: `${name} Owner`, email: `owner@${slug}.example` } }); if (r.status !== 201) throw new Error(JSON.stringify(r.body));
  const s = await signIn(app, `owner@${slug}.example`, null), id = r.body.client.id as string;
  const team = (await s.post("/org/teams").send({ name: `${name} Team` })).body.id as string;
  const person = async (n: string, role: string, extra: object = {}) => { const email = `${n}@${slug}.example`, p = await s.post("/org/users").send({ name: `${n} ${slug}`, email, role, ...extra }); if (p.status !== 201) throw new Error(JSON.stringify(p.body)); return { id: p.body.id as string, s: await signIn(app, email, null) }; };
  const client = (await s.post("/companies").send({ type: "CLIENT", name: `${name} Client`, taxId: "TAX-1", currency: "USD" })).body.id as string;
  return { id, s, owner: (await s.get("/auth/me")).body.id, admin: await person("admin", "ADMIN", { manageScope: "ORG" }), member: await person("member", "MEMBER", { workspaceId: team }), second: await person("second", "MEMBER"), team, client };
}
const apply = (changes: object[], confirm = true, reason = "Test") => owner.post("/console/control/apply").send({ changes, reason, confirm });
const set = async (node: string, scope: string, effect: object | null, more: object = {}) => { const r = await apply([{ node, scope, effect, ...more }]); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body; };
const level = async (s: Agent, k: string) => (await s.get("/auth/me")).body.access[k]?.level ?? "none";

beforeAll(async () => {
  await resetDb(); const m = await makeApp(); app = m.app; control = app.get(ControlService); owner = await setupConsole(app, m.setupCode as string, "C0nsole!Secure-Pass");
  const all = SYSTEM_FEATURES.map((f) => f.key).filter((k) => !["quick_calc", "quick_notes", "company_logos", "currency_rates", "mail_inbox", "api_access", "process_guide", "process_analytics", "process_config", "vendor_links"].includes(k));
  planA = (await owner.post("/console/plans").send({ name: "Everything", price: "10", features: all })).body.id; planB = (await owner.post("/console/plans").send({ name: "Small", price: "5", features: all.filter((k) => k !== "contracts") })).body.id;
  a = await organisation("Alpha", "alpha", planA); b = await organisation("Beta", "beta", planB);
}, 120_000);
afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

describe("the registry", () => {
  it("matches the program: menu, pages, forms, fields and addresses", () => {
    // Fails after a new page, field or address until `pnpm registry` was run
    expect(() => execFileSync("node", [join(__dirname, "../../../packages/core/registry/scan.mjs"), "--check"], { stdio: "pipe" })).not.toThrow();
  });

  it("knows every address of the running application, and each has a place in the control centre", async () => {
    const running = new Set<string>();
    for (const mod of app.get(ModulesContainer).values()) for (const w of mod.controllers.values()) {
      const c = w.metatype as { prototype: Record<string, unknown> } & object; const bases = [Reflect.getMetadata(PATH_METADATA, c)].flat() as string[];
      for (const name of Object.getOwnPropertyNames(c.prototype)) { if (name === "constructor") continue; const h = c.prototype[name]; if (typeof h !== "function") continue; const p = Reflect.getMetadata(PATH_METADATA, h); if (p === undefined) continue; for (const base of bases) for (const one of [p].flat() as string[]) running.add(`${RequestMethod[Reflect.getMetadata(METHOD_METADATA, h) ?? 0]} ${`/${base ?? ""}/${one}`.replace(/\/+/g, "/").replace(/(.)\/$/, "$1")}`); }
    }
    const known = new Map(REGISTRY.operations.map((o) => [`${o.method} ${o.path}`, o])); expect([...running].filter((r) => !known.has(r))).toEqual([]); expect([...known.keys()].filter((r) => !running.has(r))).toEqual([]);
    const nodes = await prisma.controlNode.findMany({ where: { kind: "operation" } }); const without = [...known.values()].filter((o) => o.kind !== "console" && !nodes.some((n) => n.key === `operation:${o.method} ${o.path}`)); expect(without).toEqual([]);
    // Each address belongs to a feature or to a named part of the application
    expect(nodes.filter((n) => !n.feature && !(n.data as { area?: string }).area).map((n) => n.key)).toEqual([]);
  });

  it("lists every feature, menu entry, page, form, field and list, and finds them by name", async () => {
    const s = (await owner.get("/console/control/summary")).body; expect(s.kinds.feature).toBe(SYSTEM_FEATURES.length); expect(s.kinds.entry + s.kinds.section).toBe(REGISTRY.menu.length); expect(s.kinds.page).toBe(REGISTRY.pages.length); expect(s.kinds.field).toBeGreaterThan(1000); expect(s.kinds.list).toBeGreaterThan(20); expect(s.fresh).toBe(0);
    const r = (await owner.get("/console/control/nodes?q=tax%20id&kind=field")).body; expect(r.items.some((x: { key: string }) => x.key === "field:clients/ClientEditor#Editor.tax_id")).toBe(true); expect(r.items[0].path.length).toBeGreaterThan(0);
    expect((await a.s.get("/console/control/nodes")).status).toBe(403); expect((await a.s.post("/console/control/apply").send({ changes: [] })).status).toBe(403);
  });

  it("marks what a new version brings as new, and keeps what is gone", async () => {
    await prisma.controlNode.delete({ where: { key: "page:/rate-cards" } }); await prisma.controlNode.create({ data: { key: "page:/old-page", kind: "page", name: "Old page" } });
    expect(await control.sync()).toMatchObject({ added: 1, retired: 1 }); expect((await owner.get("/console/control/nodes?fresh=1")).body.items.map((x: { key: string }) => x.key)).toEqual(["page:/rate-cards"]);
    expect((await owner.post("/console/control/reviewed").send({})).body.reviewed).toBe(1); expect((await prisma.controlChange.findMany({ where: { kind: "REGISTRY" } })).length).toBe(1);
  });
});

describe("features", () => {
  it("asks before something critical happens and says what else stops", async () => {
    const r = await apply([{ node: "feature:vendors", scope: "GLOBAL", effect: { state: "off" } }], false); expect(r.status).toBe(409); expect(r.body.plan.dependants.map((d: { key: string }) => d.key)).toContain("procurement"); expect(r.body.plan.companies.count).toBe(2); expect(r.body.plan.people).toBe(8); expect(r.body.plan.pages.length).toBeGreaterThan(0);
    expect(await level(a.s, "vendors")).toBe("full");
  });

  it("everyone: off at once, in the API, for every role, and records are still there afterwards", async () => {
    expect((await a.s.get("/contracts")).status).toBe(200); await a.s.post("/contracts").send({ kind: "NDA", title: "Paper", companyId: a.client }); const n = await prisma.contract.count();
    await set("feature:contracts", "GLOBAL", { state: "off" });
    for (const s of [a.s, a.admin.s, a.member.s]) { expect((await s.get("/contracts")).status).toBe(403); expect((await s.get("/auth/me")).body.access.contracts).toMatchObject({ level: "none", reason: "Switched off by the platform" }); }
    expect(await prisma.contract.count()).toBe(n); expect((await prisma.feature.findUniqueOrThrow({ where: { key: "contracts" } })).enabled).toBe(false);
    await set("feature:contracts", "GLOBAL", null); expect((await a.s.get("/contracts")).status).toBe(200); expect(await prisma.contract.count()).toBe(n);
  });

  it("one company: on for A, off for B; and a plan", async () => {
    expect((await b.s.get("/contracts")).status).toBe(403); await set("feature:contracts", "TENANT", { state: "on" }, { tenantId: b.id }); expect((await b.s.get("/contracts")).status).toBe(200);
    await set("feature:contracts", "TENANT", { state: "off" }, { tenantId: a.id }); expect((await a.s.get("/contracts")).status).toBe(403); expect((await b.s.get("/contracts")).status).toBe(200);
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id: a.id } })).removedFeatures).toContain("contracts");
    await set("feature:contracts", "TENANT", null, { tenantId: a.id }); await set("feature:contracts", "TENANT", null, { tenantId: b.id }); expect((await a.s.get("/contracts")).status).toBe(200); expect((await b.s.get("/contracts")).status).toBe(403);
    await set("feature:contracts", "PLAN", { state: "on" }, { target: planB }); expect((await b.s.get("/contracts")).status).toBe(200); await set("feature:contracts", "PLAN", { state: "off" }, { target: planB }); expect((await b.s.get("/contracts")).status).toBe(403);
  });

  it("nobody below can give back what the Console took: not the Super Admin, not a template, not a direct call", async () => {
    await set("feature:rate_cards", "TENANT", { state: "off" }, { tenantId: a.id });
    const r = await a.s.post("/org/access/apply").send({ userIds: [a.member.id], op: { kind: "access", access: { rate_cards: { level: "full", visibility: "visible" } } } }); expect(r.status).toBeGreaterThanOrEqual(400); expect(await level(a.member.s, "rate_cards")).toBe("none"); expect((await a.s.post("/rate-cards").send({})).status).toBe(403);
    for (const s of [a.s, a.admin.s]) expect((await s.put("/console/permissions/global/smtp").send({ enabled: true })).status).toBe(403);
    await set("feature:rate_cards", "TENANT", null, { tenantId: a.id });
  });

  it("a workspace, a role and one person", async () => {
    await set("feature:reports", "WORKSPACE", { state: "off" }, { tenantId: a.id, target: a.team }); expect(await level(a.member.s, "bids")).not.toBe("none"); expect((await a.member.s.get("/reports/library")).status).toBe(403); expect((await a.admin.s.get("/reports/library")).status).toBe(200); await set("feature:reports", "WORKSPACE", null, { tenantId: a.id, target: a.team });
    await set("feature:reports", "ROLE", { state: "off" }, { target: "admin" }); expect(await level(a.admin.s, "reports")).toBe("none"); expect(await level(b.admin.s, "reports")).toBe("none"); expect(await level(a.s, "reports")).toBe("full"); await set("feature:reports", "ROLE", null, { target: "admin" });
    await set("feature:reports", "USER", { state: "off" }, { tenantId: a.id, target: a.owner }); expect(await level(a.s, "reports")).toBe("none"); expect(await level(b.s, "reports")).toBe("full"); await set("feature:reports", "USER", null, { tenantId: a.id, target: a.owner }); expect(await level(a.s, "reports")).toBe("full");
  });

  it("on for single people of a company that does not have it, over the head of its administrators", async () => {
    await set("feature:contracts", "USER", { state: "on", level: "edit" }, { tenantId: b.id, target: b.member.id });
    expect(await level(b.member.s, "contracts")).toBe("edit"); expect((await b.member.s.get("/contracts")).status).toBe(200); expect(await level(b.second.s, "contracts")).toBe("none"); expect((await b.s.get("/contracts")).status).toBe(403);
    // A strict rule for everybody wins over it
    await set("feature:contracts", "GLOBAL", { state: "off" }); expect((await b.member.s.get("/contracts")).status).toBe(403); await set("feature:contracts", "GLOBAL", null); expect((await b.member.s.get("/contracts")).status).toBe(200); await set("feature:contracts", "USER", null, { tenantId: b.id, target: b.member.id });
  });

  it("a rule that may be opened below: off for the company, on for one workspace", async () => {
    await set("feature:terms", "TENANT", { state: "off" }, { tenantId: a.id, strict: false }); expect((await a.member.s.get("/terms")).status).toBe(403);
    await set("feature:terms", "WORKSPACE", { state: "on", level: "view" }, { tenantId: a.id, target: a.team }); expect((await a.member.s.get("/terms")).status).toBe(200); expect((await a.second.s.get("/terms")).status).toBe(403);
    await set("feature:terms", "TENANT", null, { tenantId: a.id }); await set("feature:terms", "WORKSPACE", null, { tenantId: a.id, target: a.team });
  });

  it("read only, single levels, and a whole module", async () => {
    await set("feature:clients", "TENANT", { state: "readonly" }, { tenantId: a.id }); expect((await a.s.get(`/companies/${a.client}`)).status).toBe(200); expect((await a.s.patch(`/companies/${a.client}`).send({ notes: "x" })).status).toBe(403); expect((await b.s.patch(`/companies/${b.client}`).send({ notes: "x" })).status).toBe(200); await set("feature:clients", "TENANT", null, { tenantId: a.id });
    await set("module:insights", "TENANT", { state: "off" }, { tenantId: a.id }); expect(await level(a.s, "reports")).toBe("none"); expect(await level(a.s, "bi_bids")).toBe("none"); expect(await level(b.s, "reports")).toBe("full"); await set("module:insights", "TENANT", null, { tenantId: a.id });
  });

  it("for a time: begins and ends by itself, and the history says so", async () => {
    const soon = new Date(Date.now() + 1200); await set("feature:tat", "TENANT", { state: "off" }, { tenantId: a.id, until: soon.toISOString() }); expect(await level(a.s, "tat")).toBe("none"); await new Promise((r) => setTimeout(r, 1300)); expect(await level(a.s, "tat")).toBe("full");
    await control.tick(); expect(await prisma.controlRule.count({ where: { node: "feature:tat" } })).toBe(0); expect(await prisma.controlChange.findFirst({ where: { node: "feature:tat" }, orderBy: { id: "desc" } })).toMatchObject({ kind: "ENDED", tenantName: "Alpha" });
    await set("feature:tat", "TENANT", { state: "off" }, { tenantId: a.id, startsAt: new Date(Date.now() + 3600_000).toISOString() }); expect(await level(a.s, "tat")).toBe("full"); await set("feature:tat", "TENANT", null, { tenantId: a.id });
    expect((await apply([{ node: "feature:tat", scope: "GLOBAL", effect: { state: "off" }, until: "2020-01-01" }])).status).toBe(400);
  });

  it("parts nobody could switch off before: calculator, notes, logos, exchange rates, mailbox, keys", async () => {
    for (const [k, url] of [["quick_calc", "/calculator"], ["quick_notes", "/notes"], ["company_logos", "/logos/map"], ["mail_inbox", "/inbox"], ["api_access", "/integration-hub/keys"]]) {
      expect((await a.s.get(url)).status, url).toBe(200); await set(`feature:${k}`, "TENANT", { state: "off" }, { tenantId: a.id }); expect((await a.s.get(url)).status, url).toBe(403); expect((await b.s.get(url)).status, url).toBe(200); await set(`feature:${k}`, "TENANT", null, { tenantId: a.id }); expect((await a.s.get(url)).status, url).toBe(200);
    }
    await set("feature:currency_rates", "TENANT", { state: "off" }, { tenantId: a.id }); expect((await a.s.post("/fx/import-ecb").send({})).status).toBe(403); expect((await a.s.get("/fx/rates")).status).toBe(200); await set("feature:currency_rates", "TENANT", null, { tenantId: a.id });
  });

  it("other applications: a key stops at once and works again afterwards", async () => {
    const key = (await a.s.post("/integration-hub/keys").send({ name: "Shop", scopes: ["clients"], expiresAt: null })).body; const secret = key.key ?? key.secret ?? key.token; const call = () => agent(app).get("/v1/in/health").set("authorization", `Bearer ${secret}`);
    expect((await call()).status).toBe(200); await set("feature:api_access", "GLOBAL", { state: "off" }); expect((await call()).status).toBe(403); await set("feature:api_access", "GLOBAL", null); expect((await call()).status).toBe(200);
  });

  it("background work leaves a company alone while its feature is off", async () => {
    expect(await closedTenantIds(prisma as never, "follow_ups")).toEqual([]); await set("feature:smtp", "TENANT", { state: "off" }, { tenantId: a.id }); await app.get(CatalogService).controls.ensure();
    expect(await closedTenantIds(prisma as never, "follow_ups")).toEqual([a.id]); await set("feature:smtp", "TENANT", null, { tenantId: a.id }); expect(await closedTenantIds(prisma as never, "follow_ups")).toEqual([]);
  });
});

describe("menu, pages, forms and fields", () => {
  it("a closed page cannot be used past the screen", async () => {
    expect(REGISTRY.operations.find((o) => o.method === "GET" && o.path === "/contracts")!.pages?.length).toBeGreaterThan(0);
    await set("page:/contracts", "TENANT", { state: "off" }, { tenantId: a.id }); expect((await a.s.get("/contracts")).body.message).toMatch(/switched off/); expect((await a.s.get("/auth/me")).body.controls.pages["/contracts"]).toEqual({ state: "off" });
    await set("page:/contracts", "TENANT", { state: "readonly" }, { tenantId: a.id }); expect((await a.s.get("/contracts")).status).toBe(200); expect((await a.s.post("/contracts").send({ kind: "NDA", title: "Paper 2", companyId: a.client })).status).toBe(403); await set("page:/contracts", "TENANT", null, { tenantId: a.id });
    expect((await apply([{ node: "page:/", scope: "GLOBAL", effect: { state: "off" } }])).status).toBe(400);
  });

  it("menu entries: another name and place, hidden with their pages", async () => {
    const entry = REGISTRY.pages.find((p) => p.path === "/contracts")!.entry as string; await set(`entry:${entry}`, "TENANT", { label: "Agreements", order: 1 }, { tenantId: a.id }); expect((await a.s.get("/auth/me")).body.controls.menu[entry]).toEqual({ label: "Agreements", order: 1 }); expect((await b.s.get("/auth/me")).body.controls.menu).toEqual({});
    await set(`entry:${entry}`, "TENANT", { state: "off" }, { tenantId: a.id }); expect((await a.s.get("/contracts")).status).toBe(403); await set(`entry:${entry}`, "TENANT", null, { tenantId: a.id });
  });

  const F = "field:clients/ClientEditor#Editor.";
  it("a hidden field: not in answers, not changed by a direct call, and the stored value stays", async () => {
    await set(`${F}tax_id`, "TENANT", { state: "off" }, { tenantId: a.id }); expect((await a.s.get(`/companies/${a.client}`)).body.taxId).toBe(""); expect((await b.s.get(`/companies/${b.client}`)).body.taxId).toBe("TAX-1");
    expect((await a.s.patch(`/companies/${a.client}`).send({ taxId: "HACK", notes: "kept" })).status).toBe(200); expect(await prisma.company.findUniqueOrThrow({ where: { id: a.client } })).toMatchObject({ taxId: "TAX-1", notes: "kept" });
    await set(`${F}tax_id`, "TENANT", { state: "readonly" }, { tenantId: a.id }); expect((await a.s.get(`/companies/${a.client}`)).body.taxId).toBe("TAX-1"); await a.s.patch(`/companies/${a.client}`).send({ taxId: "HACK" }); expect((await prisma.company.findUniqueOrThrow({ where: { id: a.client } })).taxId).toBe("TAX-1"); await set(`${F}tax_id`, "TENANT", null, { tenantId: a.id });
    await a.s.patch(`/companies/${a.client}`).send({ taxId: "TAX-2" }); expect((await prisma.company.findUniqueOrThrow({ where: { id: a.client } })).taxId).toBe("TAX-2");
  });

  it("required, pattern and usual value, for one company only", async () => {
    await set(`${F}tax_id`, "TENANT", { required: true, pattern: "^TAX-\\d+$", patternText: "Write it like TAX-1" }, { tenantId: a.id }); const add = (s: Agent, x: object) => s.post("/companies").send({ type: "CLIENT", currency: "USD", ...x });
    expect((await add(a.s, { name: "No tax" })).body).toMatchObject({ message: "Tax ID is needed", fields: [{ path: "taxId" }] }); expect((await add(a.s, { name: "Wrong tax", taxId: "1" })).body.message).toBe("Write it like TAX-1"); expect((await add(a.s, { name: "Right tax", taxId: "TAX-9" })).status).toBe(201); expect((await add(b.s, { name: "No tax" })).status).toBe(201); await set(`${F}tax_id`, "TENANT", null, { tenantId: a.id });
    await set(`${F}payment_terms`, "GLOBAL", { default: "Net 30" }); const r = await add(b.s, { name: "Usual terms" }); expect((await prisma.company.findUniqueOrThrow({ where: { id: r.body.id } })).paymentTerms).toBe("Net 30"); await set(`${F}payment_terms`, "GLOBAL", null);
    expect((await apply([{ node: `${F}tax_id`, scope: "GLOBAL", effect: { pattern: "(a+)+$" } }])).status).toBe(400); expect((await apply([{ node: "field:clients/ClientEditor#Editor.name", scope: "GLOBAL", effect: { state: "off" } }])).body.message).toMatch(/usual value/);
  });

  it("a hidden name in the company profile does not empty the list of features", async () => {
    const node = "field:company/forms#ProfileFields.workspace_name";
    await set(node, "GLOBAL", { state: "off", default: "Usual name" }); const l = (await a.s.get("/company/features")).body.items as { name: string; state: string }[]; await set(node, "GLOBAL", null); expect(l.length).toBeGreaterThan(20); expect(l.every((x) => x.name && x.state)).toBe(true);
  });

  it("a read-only form closes its addresses", async () => {
    const form = REGISTRY.forms.find((f) => f.sends?.length === 1 && f.sends[0] === "POST /org/teams") ?? REGISTRY.forms.find((f) => f.sends?.includes("POST /org/teams"))!; await set(`form:${form.key}`, "TENANT", { state: "readonly" }, { tenantId: a.id });
    expect((await a.s.post("/org/teams").send({ name: "Another" })).status).toBe(403); expect((await b.s.post("/org/teams").send({ name: "Another" })).status).toBe(201); await set(`form:${form.key}`, "TENANT", null, { tenantId: a.id });
  });

  it("a single address can be closed, but never the sign-in", async () => {
    await set("operation:GET /ops/lookups", "USER", { state: "off" }, { tenantId: a.id, target: a.admin.id }); expect((await a.admin.s.get("/ops/lookups")).status).toBe(403); expect((await a.s.get("/ops/lookups")).status).toBe(200); await set("operation:GET /ops/lookups", "USER", null, { tenantId: a.id, target: a.admin.id });
    expect((await apply([{ node: "operation:POST /auth/login", scope: "GLOBAL", effect: { state: "off" } }])).status).toBe(400);
  });

  it("own fields: added by the Console, checked and stored with the record, taken off without losing values", async () => {
    const f = (await owner.post("/console/control/fields").send({ record: "client", label: "Contract number", type: "text", required: true, tenantId: a.id })).body; expect((await a.s.get("/auth/me")).body.extraFields).toHaveLength(1); expect((await b.s.get("/auth/me")).body.extraFields).toHaveLength(0);
    expect((await a.s.post("/companies").send({ type: "CLIENT", name: "Without number", currency: "USD" })).body.message).toBe("Contract number is needed"); const c = await a.s.post("/companies").send({ type: "CLIENT", name: "With number", currency: "USD", extraFields: { [f.id]: "C-77" } }); expect(c.status).toBe(201);
    expect((await a.s.get(`/extra-fields/company/${c.body.id}`)).body[0]).toMatchObject({ label: "Contract number", value: "C-77" }); expect((await b.s.get(`/extra-fields/company/${c.body.id}`)).status).toBe(404);
    expect((await a.s.patch(`/companies/${c.body.id}`).send({ extraFields: { [f.id]: "" } })).status).toBe(400); await a.s.patch(`/companies/${c.body.id}`).send({ extraFields: { [f.id]: "C-78" } });
    await owner.patch(`/console/control/fields/${f.id}`).send({ archived: true }); expect((await a.s.get(`/extra-fields/company/${c.body.id}`)).body).toEqual([]); expect(await prisma.customValue.findFirst({ where: { fieldId: f.id } })).toMatchObject({ value: "C-78" }); expect((await a.s.post("/companies").send({ type: "CLIENT", name: "No number now", currency: "USD" })).status).toBe(201);
  });
});

describe("master data", () => {
  it("lists: read only and closed", async () => {
    const add = (s: Agent, v: string) => s.post("/master/industries").send({ value: v }); expect((await add(a.s, "Space travel")).status).toBe(201); await set("list:industries", "TENANT", { state: "readonly" }, { tenantId: a.id }); expect((await add(a.s, "Deep sea")).status).toBe(403); expect((await add(b.s, "Deep sea")).status).toBe(201);
    await set("list:industries", "TENANT", { state: "off" }, { tenantId: a.id }); expect((await a.s.get("/master")).body.lists.some((l: { key: string }) => l.key === "industries")).toBe(false); await set("list:industries", "TENANT", null, { tenantId: a.id });
  });
  it("entries: added for every company, renamed, and switched off for one", async () => {
    const names = async (s: Agent) => ((await s.get("/master")).body.lists.find((l: { key: string }) => l.key === "industries").items as { value: string; active: boolean }[]).filter((i) => i.active).map((i) => i.value);
    expect((await owner.post("/console/control/lists/industries/entries").send({ value: "Quantum" })).body.companies).toBe(2); expect(await names(a.s)).toContain("Quantum"); await owner.patch("/console/control/lists/industries/entries").send({ valueKey: "quantum", value: "Quantum computing" }); expect(await names(b.s)).toContain("Quantum computing");
    await set("item:industries:quantum computing", "TENANT", { state: "off" }, { tenantId: a.id }); expect(await names(a.s)).not.toContain("Quantum computing"); expect(await names(b.s)).toContain("Quantum computing");
    expect((await a.s.post("/master/industries").send({ value: "Quantum computing" })).status).toBe(403); expect((await a.s.post("/companies").send({ type: "CLIENT", name: "Q", currency: "USD", industry: "Quantum computing" })).body.message).toMatch(/not available any more/);
    const c = await organisation("Gamma", "gamma", planA); expect(await names(c.s)).toContain("Quantum computing");
  });
});

describe("history and overview", () => {
  it("says who changed what for whom, cannot be altered, and a change can be taken back", async () => {
    await set("feature:reports", "TENANT", { state: "off" }, { tenantId: a.id }); const h = (await owner.get(`/console/control/history?tenantId=${a.id}`)).body; expect(h.items[0]).toMatchObject({ nodeName: "Custom Reports & Data Export", tenantName: "Alpha", byName: "Console Owner", reason: "Test", kind: "RULE" });
    await expect(prisma.controlChange.updateMany({ data: { byName: "Nobody" } })).rejects.toThrow(); await expect(prisma.controlChange.deleteMany({})).rejects.toThrow();
    expect((await owner.post(`/console/control/history/${h.items[0].id}/undo`).send({})).status).toBe(200); expect(await level(a.s, "reports")).toBe("full"); expect((await prisma.auditLog.count({ where: { action: "platform.control_changed" } }))).toBeGreaterThan(20);
    expect((await owner.get("/console/control/history/export")).text.split("\n").length).toBeGreaterThan(20);
  });
  it("changes on the older Console pages land in the same history and count at once", async () => {
    await owner.patch("/console/features/terms").send({ enabled: false }); expect(await level(a.s, "terms")).toBe("none"); expect(await prisma.controlChange.findFirst({ orderBy: { id: "desc" } })).toMatchObject({ node: "feature:terms", kind: "FEATURE" }); expect((await owner.get("/console/control/nodes?q=terms&kind=feature")).body.items.find((x: { key: string }) => x.key === "feature:terms").state).toBe("off"); await owner.patch("/console/features/terms").send({ enabled: true }); expect(await level(a.s, "terms")).toBe("full");
  });
  it("shows which companies and people have a feature, and the application as a person sees it", async () => {
    await set("feature:reports", "WORKSPACE", { state: "off" }, { tenantId: a.id, target: a.team }); const l = (await owner.get("/console/control/access?key=feature:contracts")).body; expect(l.find((x: { id: string }) => x.id === a.id).state).toBe("on"); expect(l.find((x: { id: string }) => x.id === b.id)).toMatchObject({ state: "not_included", why: "Not in the plan" });
    const inside = (await owner.get(`/console/control/access/${a.id}?key=feature:reports`)).body; expect(inside.people.find((p: { id: string }) => p.id === a.member.id).state).toBe("off"); expect(inside.workspaces[0]).toMatchObject({ own: "off", state: "off" });
    const p = (await owner.get(`/console/control/preview/${a.member.id}`)).body; expect(p.features.find((f: { key: string }) => f.key === "reports")).toMatchObject({ level: "none", reason: "Switched off by the platform" }); await set("feature:reports", "WORKSPACE", null, { tenantId: a.id, target: a.team });
  });
  it("leaves nothing behind when every rule is taken away", async () => { const left = (await owner.get("/console/control/rules")).body.filter((r: { node: string }) => !r.node.startsWith("item:")); expect(left).toEqual([]); });
});
