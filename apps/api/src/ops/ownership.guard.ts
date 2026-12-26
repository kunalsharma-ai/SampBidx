import { CanActivate, ExecutionContext, ForbiddenException, HttpException, ConflictException, Injectable, SetMetadata } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PrismaService } from "../common/prisma.service";
import type { AuthUser } from "../common/context";
import { bidWhere, rfqWhere } from "../common/scope";

export const WRITE_RULE = "sbx:write-rule";
/**
 * How a change to an RFQ or bid is checked.
 *  "edit" (default): only its team, and nobody else may be editing.
 *  "team": only its team, also while someone else is editing (comments, reviews).
 *  "open": visibility and feature rights are enough (comments, Admin decisions, locks).
 */
export const WriteRule = (rule: "edit" | "team" | "open") => SetMetadata(WRITE_RULE, rule);

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const lockedError = (l: { userName: string; expiresAt: Date }) => new HttpException({ message: `${l.userName} is editing this bid right now. Wait until they finish, or ask an Admin to take over.`, lockedBy: l.userName, until: l.expiresAt }, 423);

@Injectable()
export class OwnershipService {
  constructor(private prisma: PrismaService) {}

  /** RFQ and its bids share one lock, so nobody can change the request while someone else prices it. */
  keyFor(t: { rfqId?: string | null; bidId?: string | null }) { return t.rfqId ? `rfq:${t.rfqId}` : `bid:${t.bidId}`; }

  async activeLock(key: string) {
    return this.prisma.workLock.findFirst({ where: { key, expiresAt: { gt: new Date() } } });
  }

  async bidTarget(tenantId: string, bidId: string) {
    const b = await this.prisma.bid.findFirst({ where: { id: bidId, tenantId }, select: { id: true, rfqId: true, ownerId: true, archivedAt: true } });
    return b ? { bidId: b.id, rfqId: b.rfqId, ownerId: b.ownerId as string | null, archived: !!b.archivedAt } : null;
  }
  async rfqTarget(tenantId: string, rfqId: string) {
    const r = await this.prisma.rfq.findFirst({ where: { id: rfqId, tenantId }, select: { id: true, assigneeId: true, archivedAt: true } });
    return r ? { bidId: null, rfqId: r.id, ownerId: r.assigneeId, archived: !!r.archivedAt } : null;
  }

  async visible(u: AuthUser, t: { rfqId: string | null; bidId: string | null }) {
    return t.bidId
      ? !!(await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: t.bidId }), select: { id: true } }))
      : !!(await this.prisma.rfq.findFirst({ where: await rfqWhere(this.prisma, u, { id: t.rfqId as string }), select: { id: true } }));
  }

  /** Members may only change what they own or were added to. */
  async mayWrite(u: AuthUser, t: { rfqId: string | null; ownerId: string | null }) {
    if (u.level !== "member" || t.ownerId === u.id) return true;
    if (!t.rfqId) return false;
    return !!(await this.prisma.rfqAssignment.findFirst({ where: { rfqId: t.rfqId, userId: u.id, endedAt: null, role: { in: ["OWNER", "COLLABORATOR", "BACKUP"] } }, select: { id: true } }));
  }

  async assert(u: AuthUser, t: { rfqId: string | null; bidId: string | null; ownerId: string | null; archived?: boolean }, rule: "edit" | "team" = "edit") {
    if (t.archived) throw new ConflictException("This bid is in the archive. Restore it first, then you can work on it.");
    if (!(await this.mayWrite(u, t))) {
      if (!t.ownerId) throw new ForbiddenException("Take this bid first, then you can work on it");
      const owner = await this.prisma.user.findUnique({ where: { id: t.ownerId }, select: { name: true } });
      throw new ForbiddenException(`This bid belongs to ${owner?.name ?? "someone else"}. Ask an Admin to add you.`);
    }
    if (rule === "edit") {
      const l = await this.activeLock(this.keyFor(t));
      if (l && l.userId !== u.id) throw lockedError(l);
    }
  }
  /** For screens outside the bid and RFQ routes, such as the mailer. */
  async assertBid(u: AuthUser, bidId: string, rule: "edit" | "team" = "edit") {
    const t = await this.bidTarget(u.tenantId as string, bidId);
    if (t) await this.assert(u, t, rule);
  }
}

/** Runs after sign-in and feature checks on every change to /bids/:id, /rfqs/:id, /ops/bids/:id and /ops/rfqs/:id. */
@Injectable()
export class OwnershipGuard implements CanActivate {
  constructor(private reflector: Reflector, private own: OwnershipService) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    if (!MUTATING.has(req.method) || !req.user?.tenantId) return true;
    // The matched route and its decoded parameters, so that an unusual spelling of the address cannot skip the check.
    const path = String(req.route?.path ?? "");
    // Archive and restore check the same ownership themselves, and restoring is the one change an archived bid allows
    if (path === "/api/rfqs/:id/archive") return true;
    const kind = /^\/api\/(?:ops\/)?bids\/:id(?:\/|$)/.test(path) ? "bid" : /^\/api\/(?:ops\/)?rfqs\/:id(?:\/|$)/.test(path) ? "rfq" : null;
    if (!kind) return true;
    const id = String(req.params.id);
    const rule = this.reflector.getAllAndOverride<string>(WRITE_RULE, [ctx.getHandler(), ctx.getClass()]) ?? "edit";
    const u = req.user as AuthUser;
    const t = kind === "bid" ? await this.own.bidTarget(u.tenantId as string, id) : await this.own.rfqTarget(u.tenantId as string, id);
    if (!t) return true; // the route answers 404
    if (rule === "open" && !t.archived) return true;
    // Someone who cannot even see the record gets the same "not found" from the route.
    if (u.level === "member" && !(await this.own.mayWrite(u, t))) {
      if (!(await this.own.visible(u, t))) return true;
    }
    await this.own.assert(u, t, rule as "edit" | "team");
    return true;
  }
}
