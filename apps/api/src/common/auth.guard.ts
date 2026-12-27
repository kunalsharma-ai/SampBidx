import { BadRequestException, CanActivate, ExecutionContext, ForbiddenException, NotFoundException, HttpException, HttpStatus, Injectable, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { applyFieldRules, actionLevel, allowsAction, type AccessLevel } from "@sampbidx/core";
import { PrismaService } from "./prisma.service";
import { CatalogService } from "./catalog.service";
import { sha256 } from "./crypto";
import { CONSOLE_IDLE_MINUTES } from "./constants";
import { sessionToken } from "./session-token";
import { consoleIpAllowed } from "./console-access";
import { ALLOW_STAGES, FEATURE, IS_PUBLIC, SERVER_TO_SERVER, PASSIVE, PLATFORM_ONLY, SUPER_ONLY, WHEN_LOCKED } from "./decorators";
import { can, clientIp, type AuthUser } from "./context";
import { alwaysOpen } from "./control.store";
import { partOf, refusal, routeRules } from "./route-access";
import { closedProblem } from "./organisation";
import { SubscriptionAccess } from "../subscription/access";

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private prisma: PrismaService, private reflector: Reflector, private catalog: CatalogService, private subscription: SubscriptionAccess) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const meta = <T>(key: string) => this.reflector.getAllAndOverride<T>(key, [ctx.getHandler(), ctx.getClass()]);

    // CSRF: browsers cannot add a custom header cross-site without a CORS preflight we do not allow.
    if (MUTATING.has(req.method) && req.headers["x-sbx-csrf"] !== "1" && !meta<boolean>(SERVER_TO_SERVER)) throw new ForbiddenException("Missing request header x-sbx-csrf");
    // Rules of the Console Admin count from the next request on, whichever server wrote them.
    await this.catalog.controls.ensure();
    const operation = `${req.method} ${(req.route?.path ?? "").replace(/^\/api(?=\/)/, "")}`;
    if (meta<boolean>(IS_PUBLIC)) {
      // Nobody is signed in, so only what applies to everyone counts here. Links check their organisation themselves.
      if (this.catalog.controls.state(`operation:${operation}`, { tenantId: null, planId: null, workspaces: [], role: "super", userId: null })?.state === "off" && !alwaysOpen(operation)) throw new NotFoundException("This is not available at the moment");
      return true;
    }

    const token: string | undefined = sessionToken(req)?.token ?? (req.headers.authorization?.startsWith("Bearer ") ? req.headers.authorization.slice(7) : undefined);
    if (!token) throw new UnauthorizedException("Please sign in");
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: sha256(token) },
      include: { user: { include: { tenant: { include: { plan: true } }, workspace: true } } },
    });
    const now = new Date();
    if (!session || session.revokedAt || session.expiresAt < now) throw new UnauthorizedException("Your session has ended. Please sign in again.");
    const u = session.user;
    if (u.status !== "ACTIVE") throw new UnauthorizedException("This account is not active");
    if (u.isPlatform) {
      if (!consoleIpAllowed(clientIp(req))) throw new ForbiddenException("The Console Admin cannot be used from this network");
      // Remember Me sessions skip the idle limit; they still end after CONSOLE_REMEMBER_DAYS and need two-step verification.
      if (!session.remember && now.getTime() - session.lastSeenAt.getTime() > CONSOLE_IDLE_MINUTES * 60_000) {
        await this.prisma.session.update({ where: { id: session.id }, data: { revokedAt: now } });
        throw new UnauthorizedException("Your Console session ended after a period without activity. Please sign in again.");
      }
    }

    if (!u.isPlatform) {
      if (!u.tenant) throw new UnauthorizedException("This account belongs to no organisation");
      const problem = closedProblem(u.tenant.status);
      if (problem) throw new UnauthorizedException(problem);
      // After the grace period the workspaces lock: closed, or read-only when the Console Admin chose that.
      const locked = meta<boolean>(WHEN_LOCKED) ? null : await this.subscription.locked(u.tenant, now);
      if (locked && (locked.lockMode === "FULL" || MUTATING.has(req.method))) {
        throw new HttpException({ message: locked.lockMode === "FULL" ? "Your organisation's subscription has expired. Contact your administrator." : "Your organisation's subscription has expired, so nothing can be changed until it is renewed.", subscription: { phase: "LOCKED", lockMode: locked.lockMode } }, HttpStatus.PAYMENT_REQUIRED);
      }
    }
    // Role, access and subscription are read again on every request, so a change applies to the very next one.
    const user = await this.catalog.principal(u, session);
    const { level, access } = user;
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
    if (meta<boolean>(SUPER_ONLY) && level !== "super") throw new ForbiddenException("Only Super Admins can do this");
    const feat = meta<{ key: string; level: AccessLevel }>(FEATURE);
    if (feat) {
      if (u.isPlatform) throw new ForbiddenException("Console accounts cannot open client business data");
      if (!can(user, feat.key, feat.level)) {
        const a = access[feat.key];
        throw new ForbiddenException({ message: a?.state === "locked" ? `${a.reason}.` : "You do not have access to this feature", feature: feat.key, needed: feat.level });
      }
    }

    if (!u.isPlatform) {
      const part = partOf(req.method, operation.slice(operation.indexOf(" ") + 1));
      if (part && !can(user, part)) throw new ForbiddenException({ message: access[part]?.reason ? `${access[part].reason}.` : "You do not have access to this feature", feature: part, needed: "view" });
      await this.checkAction(user, req, feat?.key);
      await this.checkControls(user, operation, req);
    }

    if (!meta<boolean>(PASSIVE) && now.getTime() - session.lastSeenAt.getTime() > (u.isPlatform ? 15_000 : 60_000)) await this.prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: now } });
    return true;
  }

  /** The Console Admin's rules for pages, forms, fields and single addresses. What a field rule takes out keeps its stored value. */
  private async checkControls(u: AuthUser, operation: string, req: { method: string; body?: unknown }) {
    if (req.method === "POST" && this.catalog.controls.index.size) { const c = this.catalog.controls.closedChoice(operation, req.body, await this.catalog.viewer(u)); if (c) throw new BadRequestException({ message: c.message, fields: [c] }); }
    const r = u.controls?.operations.get(operation); if (!r || alwaysOpen(operation)) return;
    if (r.off) throw new ForbiddenException({ message: `${r.off}.`, control: true });
    if (!r.fields.length || req.method === "GET") return;
    const fields = applyFieldRules(req.body, r.fields, req.method === "POST" && !operation.includes(":"));
    if (fields.length) throw new BadRequestException({ message: fields[0].message, fields });
  }

  /**
   * Single actions: somebody may create and edit bids and still not archive them. The level was checked above or is checked
   * by the handler; handlers let Super Admins pass, so for them the level counts here as well.
   */
  private async checkAction(u: AuthUser, req: { method: string; route?: { path?: string }; params: Record<string, string>; body?: { type?: unknown } }, feature?: string) {
    const path = (req.route?.path ?? "").replace(/^\/api(?=\/)/, "");
    const rules = routeRules(req.method, path, feature);
    if (!rules || rules === "own") return;
    for (const r of rules) {
      const keys = await this.featuresFor(u, r.key, req);
      const present = keys.filter((k) => u.access[k] && u.access[k].level !== "none");
      if (r.optional && !present.length) continue;
      const need = (k: string) => (u.level === "super" && !r.optional ? actionLevel(k, r.action) ?? "view" : "none");
      // An integration that is not there for this organisation is not there at all.
      if (r.key === "$provider" && !present.length && keys.every((k) => (u.access[k]?.state ?? "hidden") === "hidden")) throw new NotFoundException("Integration not available");
      // A feature that is off gets its own, clearer answer from the handler; only a Super Admin would pass there.
      if (!present.length && (u.level !== "super" || !keys.length)) continue;
      if (!present.some((k) => allowsAction(u.access[k], r.action) && can(u, k, need(k)))) {
        const name = (await this.catalog.features()).find((f) => f.key === (present[0] ?? keys[0]))?.name ?? "this part";
        throw new ForbiddenException({ message: refusal(name, r.action), feature: present[0] ?? keys[0], action: r.action });
      }
    }
  }

  /** The feature behind an address whose feature depends on the record. One of several is enough. */
  private async featuresFor(u: AuthUser, key: string, req: { params: Record<string, string>; body?: { type?: unknown } }): Promise<string[]> {
    if (key === "$provider") return [req.params.provider];
    if (key === "$side") return [/^vendor/i.test(req.params.side) ? "vendor_onboarding" : "client_onboarding"];
    if (key === "$space") return [/^vendor/i.test(req.params.side) ? "vendor_workspaces" : "client_workspaces"];
    if (key !== "$company") return [key];
    const type = req.params.id ? (await this.prisma.company.findFirst({ where: { id: req.params.id, tenantId: u.tenantId ?? "-" }, select: { type: true } }))?.type : String(req.body?.type ?? "CLIENT");
    return !type ? [] : type === "BOTH" ? ["clients", "vendors"] : type === "VENDOR" ? ["vendors"] : ["clients"];
  }
}
