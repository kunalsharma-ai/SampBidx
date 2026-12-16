import { INestApplication, Logger } from "@nestjs/common";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { AuthService } from "./auth/auth.service";
import { CatalogService } from "./common/catalog.service";
import { OWNER_LOGIN, TEMP_PASSWORD_TTL_HOURS } from "./common/constants";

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
  const pw = await app.get(AuthService).bootstrapOwner();
  if (pw && !opts.quiet) {
    const log = new Logger("Setup");
    const line = "=".repeat(72);
    log.warn(`\n${line}\n SampBidX Console Admin has been created.\n\n   Login URL:          ${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/console/login\n   Username:           ${OWNER_LOGIN}\n   Temporary password: ${pw}\n\n This password works once and expires in ${TEMP_PASSWORD_TTL_HOURS} hours. You will create your own\n password right after signing in. It is shown only here and never stored.\n To issue a new one later run: pnpm --filter @sampbidx/api owner:reset-password\n${line}`);
  }
  return pw;
}
