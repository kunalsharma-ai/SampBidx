import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { agent, makeApp, resetDb, setupConsole, signIn } from "./helpers";
import { xlsTables } from "../src/ratecards/xls";

/** Rate cards as files: old Excel, columns chosen by hand, the rows of a PDF, the original file and versions. All prices are invented. */
type A = ReturnType<typeof agent>; type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const prisma = new PrismaClient(); let app: INestApplication, sup: A, ex: A;
const ok = <T = Obj>(r: { status: number; body: unknown }, status = 200) => { expect(r.status, JSON.stringify(r.body)).toBe(status); return r.body as T; };
const b64 = (v: string | Buffer) => Buffer.from(v).toString("base64"); const xls = readFileSync(join(__dirname, "files/rates.xls"));

beforeAll(async () => {
  await resetDb(); const r = await makeApp(); app = r.app; const owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const features = (await owner.get("/console/features")).body.filter((f: Obj) => f.implemented).map((f: Obj) => f.key); const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features })).body;
  const c = (await owner.post("/console/clients").send({ name: "File Org", slug: "file-org", planId: plan.id, admin: { name: "Rita Admin", email: "rita@files.example" } })).body; sup = await signIn(app, c.admin.username, null);
  const team = (await sup.post("/org/teams").send({ name: "Ops" })).body.id; ex = await signIn(app, (await sup.post("/org/users").send({ name: "Eddie Exec", email: "eddie@files.example", workspaceId: team, role: "MEMBER" })).body.username, null);
}, 60_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("reading files", () => {
  it("reads texts, numbers and empty cells of an old Excel file, and refuses what is none", () => {
    const [rates, many] = xlsTables(xls);
    expect(rates.name).toBe("Rates"); expect(rates.rows.slice(0, 4)).toEqual([["Country", "LOI Min", "LOI Max", "IR Min", "IR Max", "CPI", "Remark"], ["Germany", "0", "10", "50", "100", "4.5", "Größe ✓"], ["France", "0", "10", "50", "100", "1234567.25", "x"], ["Japan", "11", "20", "50", "100", "0.1"]]);
    // More text than fits in one record of the file.
    expect(many.rows).toHaveLength(420); many.rows.forEach((r, i) => expect(r).toEqual([`Long text number ${i} ${"ü€ab".repeat(i % 9)}`, String(i)]));
    for (const f of [Buffer.from("Country;Price"), xls.subarray(0, 3000)]) expect(() => xlsTables(f)).toThrow(/could not be opened/);
  });
  it("takes an old Excel file as a price list", async () => { const r = ok(await sup.post("/rate-cards/import").send({ kind: "CLIENT", name: "old.xls", dataBase64: b64(xls) }), 201); expect(r.lines.slice(0, 2)).toMatchObject([{ country: "DE", rate: "4.5", loiMin: 0, irMax: 100 }, { country: "FR", rate: "1234567.25" }]); });
  it("shows how each column was read and lets a person change it", async () => {
    const file = { kind: "CLIENT", name: "list.csv", dataBase64: b64("Market;Tarif;Alt\nGermany;4.50;1\nFrance;5;1") };
    const first = ok(await sup.post("/rate-cards/import").send(file), 201); expect(first.lines).toEqual([]); expect(first.columns.map((c: Obj) => c.as)).toEqual(["country", null, null]);
    const own = ok(await sup.post("/rate-cards/import").send({ ...file, columns: { Tarif: "rate", Alt: "" } }), 201); expect(own.lines.map((l: Obj) => [l.country, l.rate])).toEqual([["DE", "4.50"], ["FR", "5"]]); expect(own.ignored).toEqual([]);
  });
  it("takes the rows found in a PDF, and says which files it cannot read", async () => {
    const r = ok(await sup.post("/rate-cards/service/read").send({ kind: "CLIENT", service: "idi", name: "prices.pdf", rows: [["Prices 2027", ""], ["Country", "Price per interview"], ["Germany", "120"]] }), 201); expect(r.lines).toMatchObject([{ country: "DE", rate: "120" }]);
    expect((await sup.post("/rate-cards/import").send({ kind: "CLIENT", name: "a.png", dataBase64: b64("x") })).status).toBe(400);
  });
});

describe("a rate card over time", () => {
  let id = "", file = "";
  it("keeps the original file for people who may see the card", async () => {
    file = ok(await sup.post("/files").send({ scope: "ratecard", name: "old.xls", mime: "application/vnd.ms-excel", dataBase64: b64(xls) }), 201).id;
    id = ok(await sup.post("/rate-cards").send({ kind: "CLIENT", name: "General", scope: "MASTER", currency: "USD", sourceFileId: file, lines: [{ id: "a", country: "DE", rate: "4.50", loiMin: 0, loiMax: 10 }, { id: "b", country: "FR", rate: "5" }] }), 201).id;
    expect(ok(await sup.get(`/rate-cards/${id}`)).files).toMatchObject([{ id: file, name: "old.xls" }]); expect((await ex.get(`/files/${file}`)).status).toBe(404); expect((await sup.get(`/files/${file}`)).status).toBe(200);
    expect((await sup.post("/rate-cards").send({ kind: "CLIENT", name: "Other", scope: "MASTER", currency: "USD", sourceFileId: "00000000-0000-0000-0000-000000000000", lines: [] })).status).toBe(400);
  });
  it("compares versions line by line", async () => {
    ok(await sup.post(`/rate-cards/${id}/approve`).send({}), 201); ok(await sup.put(`/rate-cards/${id}`).send({ lines: [{ id: "a", country: "DE", rate: "5.40", loiMin: 0, loiMax: 10 }, { id: "c", country: "JP", rate: "9" }], rules: [{ id: "r", label: "Setup", kind: "CHARGE", per: "PROJECT", amount: "100" }] }));
    const r = ok(await sup.get(`/rate-cards/${id}/compare?from=1&to=0`)); expect([r.from, r.to, r.changes]).toEqual([1, 2, 4]); expect(r.rows).toEqual(expect.arrayContaining([{ what: "Germany, LOI 0-10", before: "4.50", after: "5.40", percent: 20 }, { what: "France", before: "5", after: null, percent: null }, { what: "Japan", before: null, after: "9", percent: null }]));
    expect((await sup.get(`/rate-cards/${id}/compare?from=7`)).status).toBe(404);
  });
  it("switches a card off without losing it", async () => { expect(ok(await sup.post(`/rate-cards/${id}/active`).send({ active: false }), 201).active).toBe(false); expect(ok(await sup.post(`/rate-cards/${id}/active`).send({ active: true }), 201).active).toBe(true); expect((await ex.post(`/rate-cards/${id}/active`).send({ active: false })).status).toBe(403); });
});
