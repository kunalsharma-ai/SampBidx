import { CanActivate, ExecutionContext, ForbiddenException, HttpException, HttpStatus, Injectable, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { AccessLevel, effectiveAccess, WorkspaceGrants } from "@sampbidx/core";
import { PrismaService } from "./prisma.service";
import { CatalogService } from "./catalog.service";
import { sha256 } from "./crypto";
import { CONSOLE_IDLE_MINUTES, SESSION_COOKIE } from "./constants";
import { consoleIpAllowed } from "./console-access";
import { ALLOW_STAGES, FEATURE, IS_PUBLIC, SERVER_TO_SERVER, PLATFORM_ONLY, SUPER_ONLY, WHEN_LOCKED } from "./decorators";
import { SubscriptionAccess } from "../subscription/access";
import { can, clientIp, type AuthUser, type Level } from "./context";

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private prisma: PrismaService, private reflector: Reflector, private catalog: CatalogService, private subscription: SubscriptionAccess) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const meta = <T>(key: string) => this.reflector.getAllAndOverride<T>(key, [ctx.getHandler(), ctx.getClass()]);

    // CSRF: browsers cannot add a custom header cross-site without a CORS preflight we do not allow.
    if (MUTATING.has(req.method) && req.headers["x-sbx-csrf"] !== "1" && !meta<boolean>(SERVER_TO_SERVER)) throw new ForbiddenException("Missing request header x-sbx-csrf");
    if (meta<boolean>(IS_PUBLIC)) return true;

    const token: string | undefined = req.cookies?.[SESSION_COOKIE] ?? (req.headers.authorization?.startsWith("Bearer ") ? req.headers.authorization.slice(7) : undefined);
    if (!token) throw new UnauthorizedException("Please sign in");
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: sha256(token) },
      include: { user: { include: { tenant: { include: { plan: true } }, workspace: true } } },
    });
    const now = new Date();
    if (!session || session.revokedAt || session.expiresAt < now) throw new UnauthorizedException("Your session has ended. Please sign in again.");
    const u = session.user;
    if (u.status !== "ACTIVE") throw new UnauthorizedException("This account is suspended");
    if (u.isPlatform) {
      if (!consoleIpAllowed(clientIp(req))) throw new ForbiddenException("The Console Admin cannot be used from this network");
      // Remember Me sessions skip the idle limit; they still end after CONSOLE_REMEMBER_DAYS and need two-step verification.
      if (!session.remember && now.getTime() - session.lastSeenAt.getTime() > CONSOLE_IDLE_MINUTES * 60_000) {
        await this.prisma.session.update({ where: { id: session.id }, data: { revokedAt: now } });
        throw new UnauthorizedException("Your Console session ended after a period without activity. Please sign in again.");
      }
    }

    let level: Level = "console";
    let access: AuthUser["access"] = {};
    if (!u.isPlatform) {
      const t = u.tenant;
      if (!t) throw new UnauthorizedException("Account has no workspace");
      if (t.status === "SUSPENDED" || t.status === "INACTIVE") throw new UnauthorizedException("Your organisation's workspace is not active. Contact your administrator.");
      // After the grace period the workspaces lock: closed, or read-only when the Console Admin chose that.
      const locked = meta<boolean>(WHEN_LOCKED) ? null : await this.subscription.locked(t, now);
      if (locked && (locked.lockMode === "FULL" || MUTATING.has(req.method))) {
        throw new HttpException({ message: locked.lockMode === "FULL" ? "Your organisation's subscription has expired. Contact your administrator." : "Your organisation's subscription has expired, so nothing can be changed until it is renewed.", subscription: { phase: "LOCKED", lockMode: locked.lockMode } }, HttpStatus.PAYMENT_REQUIRED);
      }
      if (u.tenantRole === "SUPER_ADMIN") level = "super";
      else if (u.workspace && !u.workspace.archivedAt) level = u.workspace.type === "MANAGER" ? "manager" : "executive";
      else throw new UnauthorizedException("You are not assigned to a workspace yet. Contact your administrator.");
      access = effectiveAccess(
        await this.catalog.features(),
        this.catalog.allocation(t),
        level === "super" ? null : { level: level as "manager" | "executive", grants: (u.workspace?.grants ?? {}) as unknown as WorkspaceGrants },
      );
    }

    const user: AuthUser = {
      id: u.id, email: u.email, name: u.name, tenantId: u.tenantId, isPlatform: u.isPlatform, platformRole: u.platformRole,
      level, workspaceId: u.workspaceId, access, sessionId: session.id, stage: session.stage,
    };
    req.user = user;

    // An earlier build made the Console Admin turn on two-step right after setup. Two-step is optional now,
    // so a session left at that stage (already past the password) simply continues.
    if (session.stage === "MFA_SETUP") {
      await this.prisma.session.update({ where: { id: session.id }, data: { stage: "FULL" } });
      session.stage = "FULL";
      user.stage = "FULL";
    }

    if (session.stage !== "FULL") {
      const allowed = meta<string[]>(ALLOW_STAGES) ?? [];
      if (!allowed.includes(session.stage)) {
        throw new ForbiddenException({ message: session.stage === "PASSWORD_CHANGE" ? "Please create your new password first" : "Please enter your verification code", stage: session.stage });
      }
    }

    if (meta<boolean>(PLATFORM_ONLY) && !u.isPlatform) throw new ForbiddenException("Console Admin only");
    if (meta<boolean>(SUPER_ONLY) && level !== "super") throw new ForbiddenException("Only Super Workspace administrators can do this");
    const feat = meta<{ key: string; level: AccessLevel }>(FEATURE);
    if (feat) {
      if (u.isPlatform) throw new ForbiddenException("Console accounts cannot open client business data");
      if (!can(user, feat.key, feat.level)) {
        const a = access[feat.key];
        throw new ForbiddenException({ message: a?.state === "locked" ? `${a.reason}.` : "Your workspace does not have access to this feature", feature: feat.key, needed: feat.level });
      }
    }

    if (now.getTime() - session.lastSeenAt.getTime() > (u.isPlatform ? 15_000 : 60_000)) await this.prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: now } });
    return true;
  }
}
