import { Injectable, UnauthorizedException } from "@nestjs/common";
import { AuthService } from "../auth/auth.service";
import { AuditService } from "../common/audit.service";
import type { AuthUser } from "../common/context";
import { newToken, sha256 } from "../common/crypto";
import { PrismaService } from "../common/prisma.service";
import { masterAdmin } from "./desk";

const LIVES_MS = 60_000;
/** Where the Console is opened: its own address when it has one. */
export function consoleOrigin() {
  const web = new URL(process.env.WEB_ORIGIN ?? "http://localhost:3000");
  return process.env.CONSOLE_HOST ? `${web.protocol}//${process.env.CONSOLE_HOST.toLowerCase()}` : web.origin;
}

/**
 * Opens the Console for a Master admin without a second sign-in. The Master Console asks for a code for one existing Console Admin
 * account; the page /console/open trades it for that account's normal session. Nothing is created and no right is added.
 */
@Injectable()
export class MasterLaunchService {
  constructor(private prisma: PrismaService, private auth: AuthService, private audit: AuditService) {}

  private async account(id: string) {
    const a = await this.prisma.user.findFirst({ where: { id, isPlatform: true, deletedAt: null } });
    return { a, open: !!a && a.status === "ACTIVE" && !!a.activatedAt };
  }

  async make(u: AuthUser, id: string) {
    const { a, open } = await this.account(id);
    if (!a) return { outcome: "refused", message: "This Console Admin account does not exist in SampBidX." };
    const note = (action: string) => this.audit.log(u, action, { entityType: "user", entityId: a.id, details: { text: `${u.name} asked to open the console as ${a.email}`, account: a.email } });
    if (!open) { await note("platform.console_opening_refused"); return { outcome: "refused", message: "This Console Admin account is not active in SampBidX." }; }
    const code = newToken();
    await this.prisma.masterLaunch.create({ data: { codeHash: sha256(code), userId: a.id, masterId: u.id.slice("master:".length), masterName: u.name!.slice("Master Console: ".length), expiresAt: new Date(Date.now() + LIVES_MS) } });
    await note("platform.console_opening_asked");
    // After "#", so no server and no log ever sees it.
    return { outcome: "ready", url: `${consoleOrigin()}/console/open#${code}` };
  }

  /** Every code that does not work gets the same answer. */
  async use(code: unknown, ip?: string, userAgent?: string) {
    const x = typeof code === "string" && code.length <= 200 ? await this.prisma.masterLaunch.findUnique({ where: { codeHash: sha256(code) } }) : null;
    // Of two requests with the same code, only the first one gets it.
    const mine = !!x && (await this.prisma.masterLaunch.deleteMany({ where: { codeHash: x.codeHash } })).count === 1;
    const { a, open } = mine && x.expiresAt > new Date() ? await this.account(x.userId) : { a: null, open: false };
    if (!x || !a || !open) throw new UnauthorizedException("This link no longer works. Open the console from the Master Console again.");
    const by = masterAdmin(x.masterId, x.masterName);
    await this.audit.log(by, "platform.console_opened", { entityType: "user", entityId: a.id, ip, details: { text: `${by.name} opened the console as ${a.email}`, account: a.email } });
    return this.auth.issueSession(a, { method: "MASTER", remember: false, ip, userAgent, console: true });
  }
}
