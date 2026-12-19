import { INestApplication, Logger } from "@nestjs/common";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { ConsoleSetupService } from "./auth/console-setup.service";
import { CatalogService } from "./common/catalog.service";
import { SETUP_CODE_TTL_HOURS } from "./common/constants";

export async function configureApp(app: INestApplication, opts: { quiet?: boolean } = {}) {
  app.use(helmet());
  app.use(cookieParser());
  // Room for base64 file uploads (8 MB files)
  (app as unknown as { useBodyParser: (t: string, o: object) => void }).useBodyParser("json", { limit: "12mb" });
  app.setGlobalPrefix("api");
  app.enableCors({ origin: process.env.WEB_ORIGIN ?? "http://localhost:3000", credentials: true });
  const http = app.getHttpAdapter().getInstance();
  http.set("trust proxy", 1);
  http.disable("x-powered-by");

  await app.get(CatalogService).seed();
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
