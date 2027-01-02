import { CanActivate, ExecutionContext, ForbiddenException, Injectable, Logger, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { createPublicKey } from "node:crypto";
import type { Request } from "express";
import { consoleIpAllowed } from "../common/console-access";
import { clientIp } from "../common/context";
import { PrismaService } from "../common/prisma.service";
import { CONNECTION_SCOPE, LISTS, MASTER_APP_KEY, STATS_SCOPE } from "./manifest";
import { createVerifier, MasterAuthError } from "./signing";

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
    const req = ctx.switchToHttp().getRequest<Request>();
    const claims = await this.verify({ authorization: req.headers.authorization, method: req.method, path: req.originalUrl, body: "" }).catch((e: unknown) => {
      throw e instanceof MasterAuthError ? new UnauthorizedException(e.message) : e;
    });
    if (!consoleIpAllowed(clientIp(req))) throw new ForbiddenException("The Console Admin cannot be used from this network");
    const route = req.path.split("/").pop();
    const needed = route === "manifest" || route === "health" ? CONNECTION_SCOPE : route === "stats" ? STATS_SCOPE : LISTS.find((l) => l.resource === route)?.scope;
    if (!needed) throw new NotFoundException();
    if (claims.scope !== needed) throw new ForbiddenException("The request was signed for another scope");
    return true;
  }

  /** Kept in the database, so a request cannot be repeated against another API server either. */
  private async once(jti: string, expiresAt: Date): Promise<boolean> {
    const { count } = await this.prisma.masterRequest.createMany({ data: [{ jti, expiresAt }], skipDuplicates: true });
    if (Date.now() > this.nextPrune) {
      this.nextPrune = Date.now() + 3600_000;
      await this.prisma.masterRequest.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    }
    return count === 1;
  }
}
