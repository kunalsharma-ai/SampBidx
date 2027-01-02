import { CanActivate, ExecutionContext, ForbiddenException, Injectable, Logger, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { createPublicKey } from "node:crypto";
import type { Request } from "express";
import { consoleIpAllowed } from "../common/console-access";
import { clientIp } from "../common/context";
import { PrismaService } from "../common/prisma.service";
import { COMMANDS, CONNECTION_SCOPE, EMAIL_READ, EMAIL_WRITE, IDENTITY_READ, IDENTITY_WRITE, LAUNCH_SCOPE, LISTS, MASTER_APP_KEY, OIDC_READ, OIDC_WRITE, PLANS_READ, PLANS_WRITE, STATS_SCOPE, TRIAL_READ, TRIAL_START, TRIAL_WRITE } from "./manifest";
import { createVerifier, MasterAuthError, type MasterClaims } from "./signing";

/**
 * MASTER_CONSOLE_KEYS: "<key id>=<public key>", comma separated (two while a key is being replaced). The public key is the
 * line between BEGIN and END of the key the Master Console shows. Nothing set means the connection is off.
 */
export function masterKeys(setting: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of (setting ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
    const [, id, key] = /^([\w-]+)=([A-Za-z0-9+/]+=*)$/.exec(entry) ?? [];
    if (!id || !key) throw new Error("each entry must look like k_1a2b3c=MCowBQYDK2VwAyEA...");
    const pem = `-----BEGIN PUBLIC KEY-----\n${key}\n-----END PUBLIC KEY-----\n`;
    if (createPublicKey(pem).asymmetricKeyType !== "ed25519") throw new Error(`${id} is not an Ed25519 public key`);
    out[id] = pem;
  }
  return out;
}

export type MasterRequest = Request & { rawBody?: Buffer; master?: MasterClaims };
/** The scope a request has to be signed for. Undefined: there is no such address. */
function scopeOf(req: Request): string | undefined {
  const [route, ...rest] = req.path.slice(req.path.indexOf("/master/v1/") + "/master/v1/".length).split("/");
  if (req.method === "POST") {
    if (route === "email") return !rest.length || (rest.length === 1 && rest[0] === "test") ? EMAIL_WRITE : undefined;
    if (route === "oidc") return !rest.length || (rest.length === 1 && rest[0] === "test") ? OIDC_WRITE : undefined;
    // find only reads. It is sent as a POST so that no log of addresses holds the e-mail address.
    if (route === "identity") return rest.length !== 1 ? undefined : rest[0] === "find" ? IDENTITY_READ : rest[0] === "state" ? IDENTITY_WRITE : undefined;
    if (route === "trial") return !rest.length ? TRIAL_WRITE : rest.length === 1 && rest[0] === "start" ? TRIAL_START : undefined;
    if (rest.length) return undefined;
    return route === "plan-catalogue" ? PLANS_WRITE : route === "launch" ? LAUNCH_SCOPE : route === "commands" ? COMMANDS.find((c) => c.type === (req.body as { type?: unknown } | undefined)?.type)?.scope : undefined;
  }
  const fixed: Record<string, string> = { manifest: CONNECTION_SCOPE, health: CONNECTION_SCOPE, stats: STATS_SCOPE, email: EMAIL_READ, trial: TRIAL_READ, oidc: OIDC_READ, "plan-catalogue": PLANS_READ };
  if (!rest.length && Object.hasOwn(fixed, route)) return fixed[route];
  const list = LISTS.find((l) => l.resource === route);
  return rest.length > 1 || (rest.length && !list?.one) ? undefined : list?.scope;
}

/**
 * Lets in only requests the Master Samp Console signed for SampBidX, this exact address and this minute, each once. While
 * it is off every address answers 404, as if it did not exist. CONSOLE_ALLOWED_IPS counts here as it does for the Console.
 */
@Injectable()
export class MasterConsoleGuard implements CanActivate {
  private readonly verify: ReturnType<typeof createVerifier> | null = null;
  private nextPrune = 0;

  constructor(private prisma: PrismaService) {
    try {
      const publicKeys = masterKeys(process.env.MASTER_CONSOLE_KEYS);
      if (Object.keys(publicKeys).length) this.verify = createVerifier({ app: MASTER_APP_KEY, publicKeys, rememberOnce: (jti, until) => this.once(jti, until) });
    } catch (e) {
      // A mistake here must not stop SampBidX itself: the connection stays off.
      new Logger("MasterConsole").error(`MASTER_CONSOLE_KEYS is not valid, so the Master Console connection is off: ${(e as Error).message}`);
    }
  }

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (!this.verify) throw new NotFoundException();
    const req = ctx.switchToHttp().getRequest<MasterRequest>();
    const claims = await this.verify({ authorization: req.headers.authorization, method: req.method, path: req.originalUrl, body: req.rawBody ?? "" }).catch((e: unknown) => {
      throw e instanceof MasterAuthError ? new UnauthorizedException(e.message) : e;
    });
    if (!consoleIpAllowed(clientIp(req))) throw new ForbiddenException("The Console Admin cannot be used from this network");
    const needed = scopeOf(req);
    if (!needed) throw new NotFoundException();
    if (claims.scope !== needed) throw new ForbiddenException("The request was signed for another scope");
    req.master = claims;
    return true;
  }

  /** Kept in the database, so a request cannot be repeated against another API server either. */
  private async once(jti: string, expiresAt: Date): Promise<boolean> {
    const { count } = await this.prisma.masterRequest.createMany({ data: [{ jti, expiresAt }], skipDuplicates: true });
    if (Date.now() > this.nextPrune) {
      this.nextPrune = Date.now() + 3600_000;
      const now = new Date();
      await this.prisma.masterRequest.deleteMany({ where: { expiresAt: { lt: now } } });
      await this.prisma.masterLaunch.deleteMany({ where: { expiresAt: { lt: now } } });
    }
    return count === 1;
  }
}
