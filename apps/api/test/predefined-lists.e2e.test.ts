import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { agent, makeApp, resetDb, signIn, setupConsole } from "./helpers";

/** The predefined Master Data lists, on an organisation that already had lists of its own. */
type A = ReturnType<typeof agent>;
type Item = { id: string; value: string; active: boolean; moved: boolean; fits?: boolean; data: Record<string, unknown> };
type L = { key: string; big: boolean; total: number; removed: number; items: Item[] };
const prisma = new PrismaClient();
let app: INestApplication; let sup: A, member: A; let tenantId = "", keptId = "";
const ok = (r: { status: number; body: unknown }, status = 201) => { expect(r.status, JSON.stringify(r.body)).toBe(status); return r.body as never; };
const list = async (key: string) => ((await sup.get("/master")).body.lists as L[]).find((l) => l.key === key) as L;
const items = async (q: string) => ok(await sup.get(`/master/designations/items?${q}`), 200) as { total: number; items: Item[] };

beforeAll(async () => {
  await resetDb();
  const r = await makeApp(); app = r.app;
  const owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: feats })).body;
  const c = (await owner.post("/console/clients").send({ name: "Lists", slug: "lists", planId: plan.id, admin: { name: "Rita Admin", email: "rita@l.example" } })).body;
  tenantId = c.client.id; sup = await signIn(app, c.admin.username, null);
  // The state before this edition: lists filled earlier, one entry renamed, one removed.
  await prisma.masterItem.deleteMany({ where: { tenantId } });
  await prisma.tenant.update({ where: { id: tenantId }, data: { masterSeededAt: new Date(), masterListsVersion: 0 } });
  const mk = (l: string, value: string, active = true, note: string | null = null) => prisma.masterItem.create({ data: { tenantId, list: l, value, valueKey: value.toLowerCase(), active, note } });
  keptId = (await mk("industries", "Energy and Utilities", true, "Ours")).id; await mk("industries", "Tobacco", false); await mk("designations", "research  director".replace("  ", " ")); await mk("languages", "English");
  await prisma.company.create({ data: { tenantId, code: "OLD-1", type: "CLIENT", name: "Old Client", paymentTerms: "Net 37", clientCategory: "Broker", currency: "USD" } });
  const t = (await sup.post("/org/teams").send({ name: "Ops" })).body;
  member = await signIn(app, (await sup.post("/org/users").send({ name: "Eddie Exec", email: "eddie@l.example", workspaceId: t.id, role: "MEMBER" })).body.username, null);
}, 60_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("Predefined lists", () => {
  it("adds every list once, also when several people open a form at the same moment", async () => {
    const r = await Promise.all([1, 2, 3, 4].map(() => sup.get("/master"))); for (const x of r) expect(x.status).toBe(200);
    const n = Object.fromEntries((r[0].body.lists as L[]).map((l) => [l.key, l.total + l.removed]));
    // 201 industries: the 165 of the first list, of which "Energy & Utilities" and "Tobacco" were there already; 26 categories and one from the records. 36 more came with the client sectors of the service catalogue.
    expect(n).toMatchObject({ industries: 201, departments: 73, designations: 8237, businessCategories: 27, companyTypes: 25, companySizes: 12, paymentTerms: 9, timeZones: 415, emailPatterns: 18, countries: 248 });
    expect(await prisma.masterItem.count({ where: { tenantId } })).toBe(Object.entries(n).reduce((a, [k, v]) => a + (["countries", "states", "cities"].includes(k) ? 0 : v), 0));
  });
  it("leaves existing entries alone and does not bring removed ones back", async () => {
    const ind = await list("industries");
    expect(ind.items.filter((x) => /^energy (and|&) util/i.test(x.value))).toMatchObject([{ id: keptId, value: "Energy and Utilities" }]);
    expect(ind.items.find((x) => x.value === "Tobacco")).toMatchObject({ active: false });
    expect((await items("q=research director")).items.filter((x) => /^research director$/i.test(x.value))).toHaveLength(1);
    expect((await list("languages")).items.map((x) => x.value)).toEqual(["English"]);
  });
  it("takes over values from the records and keeps entries marked inactive as removed", async () => {
    expect((await list("paymentTerms")).items.find((x) => x.value === "Net 37")).toMatchObject({ moved: true }); expect((await list("businessCategories")).items.find((x) => x.value === "Broker")).toMatchObject({ moved: true });
    const dep = await list("departments"); expect(dep.removed).toBe(15); expect(dep.items.find((x) => x.value === "Veteran")?.active).toBe(false);
  });
  it("sorts sizes by number and puts Other last", async () => {
    const s = (await list("companySizes")).items.map((x) => x.value); expect(s[0]).toBe("1 Employee"); expect(s[1]).toBe("2–10 Employees"); expect(s.at(-1)).toBe("100,000+ Employees");
    expect((await list("companyTypes")).items.at(-1)?.value).toBe("Other");
  });
  it("searches designations by name, other name and department", async () => {
    const all = await list("designations"); expect(all).toMatchObject({ big: true, items: [] });
    expect((await items("q=ceo")).items.slice(0, 2).map((x) => x.value).sort()).toEqual(["CEO", "Chief Executive Officer"]); expect((await items("q=cfo")).items[0].value).toBe("Chief Financial Officer");
    const d = await items("q=manager&department=Panel Management"); expect(d.items.slice(0, 5).some((x) => x.fits)).toBe(true); expect(d.items.at(-1)?.fits).toBe(false);
    const only = await items("department=Panel Management&only=1"); expect(only.total).toBe(5);
    expect((await items("q=zz_no%such")).total).toBe(0); expect((await sup.get("/master/nothing/items")).status).toBe(400);
    const a = await items("page=1"), b = await items("page=2"); expect(a.items).toHaveLength(50); expect(a.items.some((x) => b.items.some((y) => y.id === x.id))).toBe(false);
  });
  it("finds the designations of a department after it was renamed", async () => {
    const dep = (await list("departments")).items.find((x) => x.value === "Panel Management") as Item;
    ok(await sup.patch(`/master/${dep.id}`).send({ value: "Panel Team" }), 200);
    expect((await items("department=Panel Team&only=1")).total).toBe(5);
  });
  it("offers a designation added from a dropdown at once, under its department", async () => {
    ok(await member.post("/master/designations").send({ value: "Chief Panel Wizard", data: { departments: ["Panel Team"] } }));
    expect((await items("q=wizard")).items.map((x) => x.value)).toContain("Chief Panel Wizard");
    ok(await member.post("/master/companyTypes").send({ value: "Family office" })); expect((await list("companyTypes")).items.some((x) => x.value === "Family office")).toBe(true);
  });
  it("offers only the designations of the chosen department, and counts and searches only those", async () => {
    const it = "Information Technology Department"; const r = await items(`department=${it}&only=1`) as { total: number; items: Item[]; department?: string };
    expect(r.department).toBe(it); expect(r.total).toBe(749); expect(r.items.every((x) => (x.data.departments as string[]).includes(it))).toBe(true);
    const acc = await items(`department=${it}&only=1&q=accounts`); expect(acc.items.every((x) => (x.data.departments as string[]).includes(it))).toBe(true); expect((await items("q=accounts")).total).toBeGreaterThan(acc.total);
    // The short name on an older or imported contact means the same department; an unknown one has no designations.
    expect((await items("department=Information Technology&only=1")).total).toBe(749); expect((await items("department=Moon Base&only=1")).total).toBe(0);
  });
  it("offers a designation that exists already under one more department after it was added there", async () => {
    const at = async (d: string, q: string) => (await items(`department=${d}&only=1&q=${q}`)).items.map((x) => x.value);
    expect(await at("Data Science", "wizard")).toEqual([]);
    ok(await member.post("/master/designations").send({ value: "chief panel wizard", data: { departments: ["Data Science"] } }));
    expect(await at("Data Science", "wizard")).toEqual(["Chief Panel Wizard"]); expect(await at("Panel Team", "wizard")).toEqual(["Chief Panel Wizard"]);
  });
  it("gives designations from before the predefined lists their departments", async () => {
    expect((await items("department=Market Research&only=1&q=research director")).items.map((x) => x.value.toLowerCase())).toContain("research director");
    // An organisation on the edition before: a built-in title without a department, one of the program, one of its own.
    const ceo = await prisma.masterItem.findFirstOrThrow({ where: { tenantId, list: "designations", valueKey: "ceo" } }); await prisma.masterItem.update({ where: { id: ceo.id }, data: { data: {} } });
    for (const value of ["Bid Manager", "Our Own Title"]) await prisma.masterItem.create({ data: { tenantId, list: "designations", value, valueKey: value.toLowerCase() } });
    await prisma.tenant.update({ where: { id: tenantId }, data: { masterListsVersion: 3 } });
    expect((await items("department=Information Technology Department&only=1&q=ceo")).items.map((x) => x.value)).toContain("CEO");
    expect((await items("department=Sales %26 Business Development Department&only=1&q=bid manager")).items.map((x) => x.value)).toContain("Bid Manager");
    expect((await items("q=our own title")).items[0].data.departments).toBeUndefined();
  });
  it("does not add the lists a second time", async () => {
    const n = await prisma.masterItem.count({ where: { tenantId } }); await sup.get("/master"); expect(await prisma.masterItem.count({ where: { tenantId } })).toBe(n);
  });
});

describe("States and cities", () => {
  const find = async (l: string, q: string) => ok(await sup.get(`/master/${l}/items?${q}`), 200) as { total: number; items: Item[] };
  it("are one shared directory, linked to country, state and time zone", async () => {
    expect((await find("states", "country=IN&q=mahara")).items[0]).toMatchObject({ value: "Maharashtra", data: { country: "IN", timeZone: "Asia/Kolkata" } });
    expect((await find("cities", "q=sao paulo")).items[0]).toMatchObject({ value: "São Paulo", data: { country: "BR", state: "São Paulo", timeZone: "America/Sao_Paulo" } });
    const m = await find("cities", "country=IN&state=Maharashtra"); expect(m.items[0]).toMatchObject({ value: "Mumbai", fits: true }); expect((await find("cities", "country=IN&state=Maharashtra&only=1")).items.every((x) => x.data.state === "Maharashtra")).toBe(true);
    expect(await list("states")).toMatchObject({ total: 5616 }); expect(await list("cities")).toMatchObject({ total: 158546, big: true, items: [] });
    expect(await prisma.masterItem.count({ where: { list: { in: ["states", "cities"] } } })).toBe(0);
  }, 60_000);
  it("take new entries, renamed and removed ones for this organisation only", async () => {
    expect((await member.post("/master/cities").send({ value: "Nowhere" })).status).toBe(400); expect((await member.post("/master/cities").send({ value: "Nowhere", data: { country: "XX" } })).status).toBe(400);
    ok(await member.post("/master/cities").send({ value: "Sampville", data: { country: "IN", state: "Maharashtra" } })); ok(await member.post("/master/cities").send({ value: "Sampville", data: { country: "IN", state: "Goa" } }));
    expect((await find("cities", "q=sampville")).items.map((x) => [x.data.state, x.data.timeZone]).sort()).toEqual([["Goa", "Asia/Kolkata"], ["Maharashtra", "Asia/Kolkata"]]);
    const was = ok(await member.post("/master/cities").send({ value: "mumbai", data: { country: "IN", state: "maharashtra" } })) as Item; expect(was.value).toBe("Mumbai"); const url = `/master/${encodeURIComponent(was.id)}`;
    expect((await member.patch(url).send({ active: false })).status).toBe(403); ok(await sup.patch(url).send({ value: "Bombay" }), 200);
    expect((await find("cities", "country=IN&q=mumbai")).items.some((x) => x.value === "Mumbai")).toBe(false); expect((await find("cities", "q=bombay")).items[0]).toMatchObject({ value: "Bombay", data: { state: "Maharashtra" } });
    ok(await sup.patch(url).send({ active: false }), 200); expect((await find("cities", "country=IN&q=bombay")).total).toBe(0); expect((await find("cities", "removed=1")).items.map((x) => x.value)).toEqual(["Bombay"]);
    expect(await list("cities")).toMatchObject({ total: 158547, removed: 1 }); ok(await sup.patch(url).send({ active: true, value: "Mumbai" }), 200); expect(await list("cities")).toMatchObject({ total: 158548, removed: 0 });
    expect((await prisma.place.findFirstOrThrow({ where: { list: "cities", name: "Mumbai", country: "IN" } })).state).toBe("Maharashtra");
  });
});

describe("Client and contact details", () => {
  it("keeps company type, size, category and department", async () => {
    const c = ok(await sup.post("/bid-form/clients").send({ name: "Orbit Foods", industry: "FMCG", entityType: "Trust", companySize: "11–50 Employees", state: "Goa", city: "Panjim", timeZone: "Asia/Kolkata", clientCategory: "B2B", contact: { name: "Dana", department: "Research & Insights", designation: "Insights Manager" } })) as { id: string; contacts: { department: string }[] };
    expect(c.contacts[0].department).toBe("Research & Insights");
    const d = (await sup.get(`/companies/${c.id}`)).body; expect(d).toMatchObject({ entityType: "Trust", companySize: "11–50 Employees", clientCategory: "B2B", state: "Goa", city: "Panjim", timeZone: "Asia/Kolkata" });
    ok(await sup.patch(`/companies/${c.id}`).send({ companySize: null, contacts: [{ ...d.contacts[0], department: "Strategy" }] }), 200);
    expect((await sup.get(`/companies/${c.id}`)).body).toMatchObject({ entityType: "Trust", companySize: null, contacts: [{ department: "Strategy" }] });
  });
  it("carries them over from an onboarding record", async () => {
    const data = { companyName: "Kite Labs", companyType: "Family office", industry: "Robotics", businessCategory: "Startup", companySize: "2–10 Employees", registeredAddress: "1 High Street", country: "GB", state: "England", city: "Leeds", timeZone: "Europe/London", contactName: "Ann", department: "Strategy", designation: "Founder", officialEmail: "ann@kite.example", mobile: "+44 20 7946 0000", currency: "GBP", servicesRequired: "Translation, Online survey (CAWI)" };
    const s = ok(await sup.post("/onboarding/submissions").send({ kind: "CLIENT", submit: true, data })) as { id: string };
    ok(await sup.patch(`/onboarding/clients/submissions/${s.id}`).send({ status: "APPROVED" }), 200);
    const r = ok(await sup.post(`/onboarding/clients/submissions/${s.id}/add`).send({}), 200) as { companyId: string };
    expect((await sup.get(`/companies/${r.companyId}`)).body).toMatchObject({ entityType: "Family office", companySize: "2–10 Employees", clientCategory: "Startup", state: "England", city: "Leeds", timeZone: "Europe/London", contacts: [{ department: "Strategy", designation: "Founder" }] });
  });
});

describe("A list that joined later", () => {
  it("fills the currencies once and keeps what the organisation changed", async () => {
    const cur = await list("currencies"); expect(cur.items.map((x) => x.value)).toEqual(expect.arrayContaining(["USD", "EUR", "INR"]));
    // An organisation that has had its lists for a while: the new list comes, a removed entry of an older list stays removed.
    await prisma.masterItem.deleteMany({ where: { tenantId, list: "currencies" } }); await prisma.masterItem.deleteMany({ where: { tenantId, list: "industries", value: "Accounting & Audit" } });
    await prisma.tenant.update({ where: { id: tenantId }, data: { masterListsVersion: 1 } });
    for (const r of await Promise.all([1, 2, 3].map(() => sup.get("/master")))) expect(r.status).toBe(200);
    const again = await list("currencies"); expect(again.items.filter((x) => x.value === "USD")).toHaveLength(1); expect(again.total).toBe(cur.total);
    expect((await list("industries")).items.some((x) => x.value === "Accounting & Audit")).toBe(false);
  });
  it("accepts only three-letter codes and shows a new one in the other forms", async () => {
    expect((await sup.post("/master/currencies").send({ value: "Points" })).status).toBe(400);
    ok(await sup.post("/master/currencies").send({ value: "xts" })); expect((await list("currencies")).items.some((x) => x.value === "XTS")).toBe(true);
    const usd = (await list("currencies")).items.find((x) => x.value === "USD")!; const used = ok(await sup.get(`/master/usage/${encodeURIComponent(usd.id)}`), 200) as { companies: number; known: boolean };
    expect(used.known).toBe(true); expect(used.companies).toBeGreaterThan(0);
  });
});

describe("Shared form", () => {
  it("offers the general entries without a sign-in and keeps the organisation's own ones inside", async () => {
    const token = ((await sup.get("/onboarding/forms")).body as { kind: string; url: string }[]).find((f) => f.kind === "CLIENT")!.url.split("/f/")[1]; const out = agent(app);
    expect((await out.get(`/public/onboarding/${token}/lists/industries`)).status).toBe(404);
    await sup.put("/onboarding/forms/CLIENT").send({ enabled: true });
    const values = async (p: string) => (ok(await out.get(`/public/onboarding/${token}/lists/${p}`), 200) as { items: { value: string }[] }).items.map((x) => x.value);
    expect(await values("industries")).toContain("Robotics"); expect(await values("companyTypes")).not.toContain("Family office"); expect(await values("paymentTerms")).not.toContain("Net 37");
    expect((await values("designations?q=cfo"))[0]).toBe("Chief Financial Officer"); expect(await values("designations?q=wizard")).toEqual([]);
    const dep = await values("designations?department=Panel Management&only=1"); expect(dep).toHaveLength(5); expect(dep).not.toContain("Chief Panel Wizard");
    expect((await values("cities?country=IN&state=Maharashtra"))[0]).toBe("Mumbai"); expect(await values("cities?q=sampville")).toEqual([]); expect(await values("timeZones")).toContain("Asia/Kolkata");
    expect((await out.get(`/public/onboarding/${token}/lists/audiences`)).status).toBe(404); expect((await out.get("/master")).status).toBe(401);
  });
});
describe("Reading a pasted request", () => {
  it("does not take everyday research words for the industry", async () => {
    const read = async (text: string) => (ok(await sup.post("/bid-form/read").send({ text }), 200) as { industry: string | null }).industry;
    expect(await read("Hello, we are a market research agency and need an internet survey in Germany, n=300.")).toBeNull(); expect(await read("Cybersecurity study in Germany, n=300, market research.")).toBe("Cybersecurity");
  });
});
