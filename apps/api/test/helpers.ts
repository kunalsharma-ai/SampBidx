import "reflect-metadata";
import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/bootstrap";
import { PrismaClient } from "@prisma/client";
import { authenticator } from "otplib";

/** Empties every table so each scenario file starts from a fresh install. */
export async function resetDb() {
  const prisma = new PrismaClient();
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);
  await prisma.$disconnect();
}

export async function makeApp(): Promise<{ app: INestApplication; setupCode: string | null }> {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = mod.createNestApplication({ logger: false, rawBody: true });
  const setupCode = await configureApp(app, { quiet: true });
  await app.init();
  return { app, setupCode };
}

export const CONSOLE_EMAIL = "bids@frequentresearch.com";

/** First-run setup: creates the Console Admin with the setup code and turns on two-step. Returns the signed-in agent and its authenticator secret. */
export async function setupConsole(app: INestApplication, code: string, password: string, name = "Console Owner") {
  const a = agent(app);
  const r = await a.post("/auth/console/setup").send({ code, name, email: CONSOLE_EMAIL, password, confirmPassword: password });
  if (r.status !== 200 || r.body.stage !== "MFA_SETUP") throw new Error(`setup failed ${r.status} ${JSON.stringify(r.body)}`);
  const s = await a.post("/auth/mfa/setup").send({});
  const c = await a.post("/auth/mfa/confirm").send({ code: authenticator.generate(s.body.secret) });
  if (c.status !== 200 || c.body.stage !== "FULL") throw new Error(`mfa failed ${c.status} ${JSON.stringify(c.body)}`);
  return Object.assign(a, { mfaSecret: s.body.secret as string });
}

/** A cookie-keeping agent that sends the CSRF header on every request. */
export function agent(app: INestApplication) {
  const a = request.agent(app.getHttpServer());
  const wrap = (m: "get" | "post" | "put" | "patch" | "delete") => (url: string) => a[m](`/api${url}`).set("x-sbx-csrf", "1");
  return { get: wrap("get"), post: wrap("post"), put: wrap("put"), patch: wrap("patch"), delete: wrap("delete") };
}

export async function signIn(app: INestApplication, email: string, password: string, consoleLogin = false, newPassword = "N3w!Secure-Pass") {
  const a = agent(app);
  const r = await a.post(consoleLogin ? "/auth/console/login" : "/auth/login").send({ email, password });
  if (r.status !== 200) throw new Error(`login failed ${r.status} ${JSON.stringify(r.body)}`);
  if (r.body.stage === "PASSWORD_CHANGE") {
    const c = await a.post("/auth/change-password").send({ currentPassword: password, newPassword });
    if (c.status !== 200) throw new Error(`change failed ${JSON.stringify(c.body)}`);
  }
  return a;
}
