import "reflect-metadata";
import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/bootstrap";

export async function makeApp(): Promise<{ app: INestApplication; ownerTempPassword: string | null }> {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = mod.createNestApplication({ logger: false });
  const ownerTempPassword = await configureApp(app, { quiet: true });
  await app.init();
  return { app, ownerTempPassword };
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
