import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { NOTES_MAX, NOTE_MAX } from "@sampbidx/core";
import { agent, makeApp, resetDb, signIn, setupConsole } from "./helpers";

/** Quick Notes: every signed-in person has a notepad, and nobody reads the notes of somebody else. */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
let app: INestApplication; let owner: A; let sup: A; let member: A;
const save = (a: A, id: string, text: string, base = 0, pinned = false) => a.put(`/notes/${id}`).send({ text, pinned, base });
const texts = async (a: A) => ((await a.get("/notes")).body.notes as { text: string }[]).map((n) => n.text);

beforeAll(async () => {
  await resetDb();
  const r = await makeApp(); app = r.app;
  owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const plan = (await owner.post("/console/plans").send({ name: "Small", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 5, storageGb: 5 }, features: ["dashboard", "users"] })).body;
  const c = (await owner.post("/console/clients").send({ name: "Notes", slug: "notes", planId: plan.id, admin: { name: "Rita Admin", email: "rita@n.example" } })).body;
  sup = await signIn(app, c.admin.username, null);
  const t = (await sup.post("/org/teams").send({ name: "Ops" })).body;
  member = await signIn(app, (await sup.post("/org/users").send({ name: "Eddie Exec", email: "eddie@n.example", workspaceId: t.id, role: "MEMBER" })).body.username, null);
}, 60_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("Quick Notes", () => {
  it("is there for everybody who is signed in, whatever the plan, and for nobody else", async () => {
    for (const a of [owner, sup, member]) expect((await a.get("/notes")).body).toEqual({ notes: [] });
    expect((await agent(app).get("/notes")).status).toBe(401);
    expect((await agent(app).put(`/notes/${randomUUID()}`).send({ text: "x", pinned: false, base: 0 })).status).toBe(401);
  });
  it("saves a new note once and every change after it", async () => {
    const id = randomUUID();
    for (let i = 0; i < 2; i++) expect((await save(member, id, "Call Rita")).body).toMatchObject({ id, text: "Call Rita", version: 1, pinned: false });
    expect((await save(member, id, "Call Rita\nराम, 日本 🙂", 1, true)).body).toMatchObject({ version: 2, pinned: true });
    expect(await texts(member)).toEqual(["Call Rita\nराम, 日本 🙂"]);
  });
  it("never overwrites a change made on another page", async () => {
    const id = randomUUID(); await save(member, id, "one"); await save(member, id, "two", 1);
    const r = await save(member, id, "mine", 1);
    expect(r.status).toBe(409); expect(r.body.note).toMatchObject({ text: "two", version: 2 });
    const both = await Promise.all([save(member, id, "A", 2), save(member, id, "B", 2)]);
    expect(both.map((x) => x.status).sort()).toEqual([200, 409]);
    const fresh = randomUUID(); const made = await Promise.all([save(member, fresh, "same"), save(member, fresh, "same")]);
    expect(made.map((x) => x.status)).toEqual([200, 200]);
    // Deleted elsewhere while somebody still writes in it: the text is not lost
    await member.delete(`/notes/${id}`); expect((await save(member, id, "still writing", 3)).body).toMatchObject({ version: 1 });
  });
  it("is private: nobody else reads, changes or deletes a note", async () => {
    const id = randomUUID(); await save(member, id, "private");
    for (const a of [owner, sup]) {
      expect(await texts(a)).toEqual([]);
      const r = await save(a, id, "changed", 1); expect(r.status).toBe(404); expect(JSON.stringify(r.body)).not.toContain("private");
      expect((await a.delete(`/notes/${id}`)).body).toEqual({ deleted: 0 });
    }
    expect(await texts(member)).toContain("private");
    expect(await prisma.auditLog.count({ where: { OR: [{ action: { contains: "note" } }] } })).toBe(0);
    expect((await member.delete(`/notes/${id}`)).body).toEqual({ deleted: 1 }); expect(await texts(member)).not.toContain("private");
  });
  it("refuses what is not a note, and more notes than there is room for", async () => {
    for (const bad of [{ text: "x".repeat(NOTE_MAX + 1) }, { text: 1 }, { base: -1 }, { pinned: "yes" }]) expect((await member.put(`/notes/${randomUUID()}`).send({ text: "x", pinned: false, base: 0, ...bad })).status).toBe(400);
    expect((await save(member, "1", "x")).status).toBe(400);
    expect((await save(member, randomUUID(), "अ".repeat(NOTE_MAX))).status).toBe(200);
    const me = await prisma.user.findFirstOrThrow({ where: { email: "rita@n.example" } });
    await prisma.quickNote.createMany({ data: Array.from({ length: NOTES_MAX }, () => ({ id: randomUUID(), userId: me.id, text: "n" })) });
    const r = await save(sup, randomUUID(), "one more"); expect(r.status).toBe(400); expect(r.body.code).toBe("NOTES_FULL");
  });
});
