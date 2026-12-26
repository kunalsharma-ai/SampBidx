import { INestApplication, Logger } from "@nestjs/common";
import cookieParser from "cookie-parser";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import { HooksService } from "./onboarding/hooks.controller";
import { MAX_BODY_BYTES } from "./onboarding/hub.service";
import { ConsoleSetupService } from "./auth/console-setup.service";
import { FreeSignupService } from "./auth/free-signup.service";
import { ControlService } from "./controls/control.service";
import { CatalogService } from "./common/catalog.service";
import { SiteService } from "./site/site.service";
import { SETUP_CODE_TTL_HOURS } from "./common/constants";

export async function configureApp(app: INestApplication, opts: { quiet?: boolean } = {}) {
  app.use(helmet());
  app.use(cookieParser());
  // Onboarding deliveries and imports may be large (files inside the JSON); each has its own checks before the body is read.
  const hooks = app.get(HooksService);
  app.use("/api/v1/hooks/onboarding", hooks.gate());
  const large = express.json({ limit: MAX_BODY_BYTES }), session = hooks.sessionGate();
  app.use("/api/onboarding", (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "POST" || !/^\/(clients|vendors)\/(import|submissions\/[^/]+\/documents)\/?$/.test(req.path)) return next();
    void session(req, res, () => large(req, res, next));
  });
  // Room for base64 file uploads (8 MB files)
  (app as unknown as { useBodyParser: (t: string, o: object) => void }).useBodyParser("json", { limit: "12mb" });
  app.setGlobalPrefix("api");
  // The form addresses name their own allowed websites; the general rule would replace them with ours
  app.enableCors((req: Request, done: (e: Error | null, o: object) => void) => done(null, req.path.startsWith("/api/v1/hooks/onboarding/") ? { origin: false } : { origin: process.env.WEB_ORIGIN ?? "http://localhost:3000", credentials: true }));
  const http = app.getHttpAdapter().getInstance();
  http.set("trust proxy", 1);
  http.disable("x-powered-by");

  await app.get(CatalogService).seed();
  await app.get(ControlService).sync();
  await app.get(FreeSignupService).ensurePlan();
  await app.get(SiteService).seed();
  const setup = app.get(ConsoleSetupService);
  const reset = await setup.resetFromEnvIfRequested();
  if (reset && !opts.quiet) new Logger("Setup").warn(`CONSOLE_RESET_TOKEN: removed ${reset.removed.length} Console Admin account(s) and reopened /console/setup. You can remove CONSOLE_RESET_TOKEN now; this value will not reset again.`);
  const code = reset?.code ?? (await setup.issueCode());
  if (code && !opts.quiet) {
    const log = new Logger("Setup");
    const line = "=".repeat(72);
    log.warn(`\n${line}\n No SampBidX Console Admin exists yet. Create it on the setup page:\n\n   Setup page:      ${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/console/setup\n   One-time code:   ${code}\n\n The code works once and expires in ${SETUP_CODE_TTL_HOURS} hours. Restarting the API issues a new one\n and cancels this one. Only a hash is stored. Enter your own email, full name and password there;\n you then sign in with that email at /console/login.\n${line}`);
  }
  return code;
}
