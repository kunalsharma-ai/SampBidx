import { ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException, UnauthorizedException, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { EXT_FEATURE, extClosedText, extEffective, extState, type ExtSide } from "@sampbidx/core";
import { clientIp } from "../common/context";
import { sha256 } from "../common/crypto";
import { closedTenantIds } from "../common/organisation";
import { PrismaService } from "../common/prisma.service";
import { SubscriptionAccess } from "../subscription/access";
import { EXT_COOKIE, EXT_IDLE_MINUTES, EXT_NEEDS, EXT_ONLY, EXT_OPEN, EXT_STAGES, type ExtUser } from "./context";

/**
 * The only door into the external workspaces. A session belongs to one person of one workspace, and the workspace in the address must
 * be that one: another address answers as if nobody were signed in. Status, dates and permissions are read again on every request.
 */
@Injectable()
export class ExternalGuard implements CanActivate {
  constructor(private prisma: PrismaService, private reflector: Reflector, private subscription: SubscriptionAccess) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const meta = <T>(k: string) => this.reflector.getAllAndOverride<T>(k, [ctx.getHandler(), ctx.getClass()]);
    if (meta<boolean>(EXT_OPEN)) return true;
    const req = ctx.switchToHttp().getRequest(), ended = () => new UnauthorizedException("Please sign in to your workspace");
    const token = req.cookies?.[EXT_COOKIE] as string | undefined; if (!token) throw ended();
    const s = await this.prisma.externalSession.findUnique({ where: { tokenHash: sha256(token) }, include: { user: { include: { workspace: { include: { company: { select: { name: true, logoUrl: true, archivedAt: true } }, tenant: true } } } } } });
    const now = new Date();
    if (!s || s.revokedAt || s.expiresAt < now || s.user.workspace.slug !== req.params.slug) throw ended();
    if (+now - +s.lastSeenAt > EXT_IDLE_MINUTES * 60_000) { await this.prisma.externalSession.update({ where: { id: s.id }, data: { revokedAt: now } }); throw ended(); }
    const { workspace: ws, ...u } = s.user, side = ws.side as ExtSide;
    if (u.status !== "ACTIVE") throw ended();
    const closed = extClosedText(extState(ws, now)) ?? (ws.company.archivedAt || (await closedTenantIds(this.prisma, EXT_FEATURE[side])).includes(ws.tenantId) ? "This workspace is not available at the moment. Please contact your account manager." : null);
    if (closed) throw new UnauthorizedException(closed);
    const lock = await this.subscription.locked(ws.tenant, now);
    if (lock && (lock.lockMode === "FULL" || req.method !== "GET")) throw new HttpException({ message: "This workspace cannot be changed at the moment. Please contact your account manager." }, HttpStatus.SERVICE_UNAVAILABLE);
    if (s.stage !== "FULL" && !(meta<string[]>(EXT_STAGES) ?? []).includes(s.stage)) throw new ForbiddenException({ message: s.stage === "PASSWORD_CHANGE" ? "Please choose your own password first" : "Please confirm your sign-in first", stage: s.stage });
    const only = meta<ExtSide>(EXT_ONLY); if (only && only !== side) throw new NotFoundException("Not found");
    const permissions = extEffective(side, ws.modules, u.permissions), needs = meta<string[]>(EXT_NEEDS);
    if (needs?.length && !needs.some((p) => permissions.includes(p))) throw new ForbiddenException("Your account does not include this. Ask the person who looks after your workspace.");
    req.ext = { id: u.id, tenantId: ws.tenantId, workspaceId: ws.id, side, companyId: ws.companyId, name: u.name, email: u.email, username: u.username, permissions, sessionId: s.id, stage: s.stage, ip: (clientIp(req) ?? "").slice(0, 60), ws } satisfies ExtUser;
    if (+now - +s.lastSeenAt > 60_000) await Promise.all([this.prisma.externalSession.update({ where: { id: s.id }, data: { lastSeenAt: now } }), this.prisma.externalWorkspace.update({ where: { id: ws.id }, data: { lastActiveAt: now } })]);
    return true;
  }
}
