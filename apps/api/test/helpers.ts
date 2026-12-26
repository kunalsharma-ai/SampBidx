import "reflect-metadata";
import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/bootstrap";
import { PrismaClient } from "@prisma/client";
import { ActivationService } from "../src/auth/activation.service";

/** Empties every table so each scenario file starts from a fresh install. */
export async function resetDb() {
  const prisma = new PrismaClient();
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);
  await prisma.$disconnect();
}

export async function makeApp(): Promise<{ app: INestApplication; setupCode: string | null }> {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = mod.createNestApplication({ logger: process.env.LOG ? ["error"] : false, rawBody: true });
  const setupCode = await configureApp(app, { quiet: true });
  await app.init();
  return { app, setupCode };
}

/** Any email works: the Console Admin chooses it at setup. Tests use this one. */
export const CONSOLE_EMAIL = "owner@console.example";

/** First-run setup: creates the Console Admin with the setup code. Returns the signed-in agent. */
export async function setupConsole(app: INestApplication, code: string, password: string, name = "Console Owner", email = CONSOLE_EMAIL) {
  const a = agent(app);
  const r = await a.post("/auth/console/setup").send({ code, name, email, password, confirmPassword: password });
  if (r.status !== 200 || r.body.stage !== "FULL") throw new Error(`setup failed ${r.status} ${JSON.stringify(r.body)}`);
  return a;
}

/** A cookie-keeping agent that sends the CSRF header on every request. */
export function agent(app: INestApplication) {
  const a = request.agent(app.getHttpServer());
  const wrap = (m: "get" | "post" | "put" | "patch" | "delete") => (url: string) => a[m](`/api${url}`).set("x-sbx-csrf", "1");
  return { get: wrap("get"), post: wrap("post"), put: wrap("put"), patch: wrap("patch"), delete: wrap("delete") };
}

/**
 * Signs somebody in. Without a password the person first uses a link such as the one in their invitation or password
 * e-mail and chooses newPassword; the test takes the secret from the service because the API never shows it.
 */
export async function signIn(app: INestApplication, email: string, password: string | null, consoleLogin = false, newPassword = "N3w!Secure-Pass") {
  const a = agent(app);
  if (password === null) {
    const prisma = new PrismaClient();
    const u = await prisma.user.findUniqueOrThrow({ where: { email } });
    await prisma.$disconnect();
    const { token } = await app.get(ActivationService).issue(u.id, u.activatedAt ? "RESET" : "INVITE", null);
    const c = await a.post("/auth/activation/complete").send({ token, password: newPassword, confirmPassword: newPassword });
    if (c.status !== 200) throw new Error(`activation failed ${c.status} ${JSON.stringify(c.body)}`);
    password = newPassword;
  }
  const r = await a.post(consoleLogin ? "/auth/console/login" : "/auth/login").send({ email, password });
  if (r.status !== 200) throw new Error(`login failed ${r.status} ${JSON.stringify(r.body)}`);
  if (r.body.stage === "PASSWORD_CHANGE") {
    const c = await a.post("/auth/change-password").send({ currentPassword: password, newPassword });
    if (c.status !== 200) throw new Error(`change failed ${JSON.stringify(c.body)}`);
  }
  return a;
}

/** Imports a file and waits until the run is finished. */
export async function importFile(a: ReturnType<typeof agent>, kind: string, body: object) {
  const s = await a.post(`/imports/${kind}/run`).send(body);
  if (s.status !== 202) throw new Error(`import refused ${s.status} ${JSON.stringify(s.body)}`);
  for (;;) { const r = await a.get(`/imports/runs/${s.body.id}`); if (r.body.status !== "RUNNING") return r.body as { id: string; status: string; error: string | null; rows: number; progress: number; added: number; updated: number; contacts: number; skipped: number; failed: number; reportRows: number; by: string; newValues: { label: string; values: string[] }[] }; await new Promise((ok) => setTimeout(ok, 50)); }
}

/** Gives everyone placed directly in a team some individual access. A plain level means visible at that level ("none" hides it). */
export async function giveTeam(admin: ReturnType<typeof agent>, teamId: string, changes: Record<string, string | { level: string; visibility: string }>) {
  const people = (await admin.get(`/org/users?team=${teamId}&pageSize=200`)).body.items as { id: string; team: { id: string } }[];
  const access = Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, typeof v === "string" ? { level: v, visibility: v === "none" ? "hidden" : "visible" } : v]));
  return admin.post("/org/users/access").send({ userIds: people.filter((p) => p.team?.id === teamId).map((p) => p.id), access });
}
