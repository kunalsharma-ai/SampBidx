import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import type { Presence, Prisma } from "@prisma/client";
import { LEAVE_SECONDS, resolvePresence, sanitizePresenceSettings, type PresenceSettings, type PresenceStatus } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { CatalogService } from "../common/catalog.service";
import { can, type AuthUser } from "../common/context";
import { teamAdmins } from "../common/organisation";
import { backgroundJobs } from "../common/jobs";
import { EventsService } from "../realtime/events.service";
import { PeopleService } from "../organisation/people.service";
import { tickDay } from "../work/record";

const SWEEP_MS = 10_000;
const CONSOLE = "platform";
/** Sessions of a person that count for their status. */
const open = () => ({ where: { revokedAt: null, expiresAt: { gt: new Date() }, beatAt: { not: null } }, select: { beatAt: true, activeAt: true } }) satisfies Prisma.User$sessionsArgs;

/**
 * Who is there right now. Open pages send a heartbeat for their session (one page per browser), so several devices are
 * several sessions and a person is Offline only when none of them is left. The status itself is always worked out from
 * the sessions (packages/core/src/presence.ts); `Presence.shown` only remembers what colleagues were told last, so that
 * a change is announced once, whichever API instance notices it.
 */
@Injectable()
export class PresenceService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Presence");
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  private cfg = new Map<string, { at: number; v: PresenceSettings }>();
  constructor(private prisma: PrismaService, private events: EventsService, private people: PeopleService, private catalog: CatalogService) {}

  onModuleInit() {
    if (!backgroundJobs()) return;
    this.timer = setInterval(() => {
      if (this.busy) return;
      this.busy = true;
      this.sweep().catch((e) => this.log.warn(String(e))).finally(() => { this.busy = false; });
    }, SWEEP_MS);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async settings(tenantId: string | null, fresh = false): Promise<PresenceSettings> {
    if (!tenantId) return sanitizePresenceSettings(null);
    const hit = this.cfg.get(tenantId);
    if (hit && !fresh && Date.now() - hit.at < 15_000) return hit.v;
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } });
    const v = sanitizePresenceSettings((t?.settings as { presence?: unknown } | null)?.presence);
    this.cfg.set(tenantId, { at: Date.now(), v });
    return v;
  }
  async saveSettings(tenantId: string, v: PresenceSettings) {
    // One key only, so a change of other settings at the same moment is not lost.
    await this.prisma.$executeRaw`UPDATE "Tenant" SET "settings" = jsonb_set("settings", '{presence}', ${JSON.stringify(v)}::jsonb) WHERE id = ${tenantId}`;
    this.cfg.delete(tenantId);
    this.hint(tenantId);
  }

  private topic = (tenantId: string | null) => `presence:${tenantId ?? CONSOLE}`;
  /** The live status this person may follow, asked again when their access changes. */
  async follows(u: AuthUser): Promise<string | null> {
    if (u.isPlatform) return this.topic(null);
    const x = await this.prisma.user.findUnique({ where: { id: u.id }, include: { tenant: { include: { plan: true } }, workspace: true } });
    if (!x?.tenant || x.status !== "ACTIVE") return null;
    return can(await this.catalog.principal(x, { id: u.sessionId, stage: u.stage }), "team_status") ? this.topic(x.tenantId) : null;
  }

  /** People this person may see under Team Status. Never anyone of another organisation. */
  async who(u: AuthUser): Promise<Prisma.UserWhereInput> {
    if (u.isPlatform) return { isPlatform: true, status: "ACTIVE" };
    const tenantId = u.tenantId as string;
    const base: Prisma.UserWhereInput = { tenantId, isPlatform: false, status: "ACTIVE", activatedAt: { not: null } };
    if ((await this.settings(tenantId)).scope === "ORG") return base;
    return { AND: [base, { OR: [await this.people.visible(u), { role: "SUPER_ADMIN" }, { id: { in: await teamAdmins(this.prisma, tenantId, u.workspaceId) } }] }] };
  }

  /** Something other than the bare status changed: whoever looks at Team Status asks again. No personal data travels. */
  hint(tenantId: string | null) { this.events.broadcast(this.topic(tenantId), "presence", { refresh: true }); }

  /** Works the status out again and tells colleagues when it changed. */
  async refresh(userId: string): Promise<{ status: PresenceStatus; row: Presence } | null> {
    const x = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, tenantId: true, presence: true, sessions: open() } });
    if (!x) return null;
    const row = x.presence ?? await this.prisma.presence.upsert({ where: { userId }, create: { userId, tenantId: x.tenantId }, update: {} });
    return { status: await this.settle(row, x.sessions, await this.settings(x.tenantId)), row };
  }

  private async settle(row: Presence, sessions: { beatAt: Date | null; activeAt: Date | null }[], cfg: PresenceSettings): Promise<PresenceStatus> {
    const now = new Date();
    if (row.until && row.until <= now) {
      const r = await this.prisma.presence.updateMany({ where: { userId: row.userId, until: row.until }, data: { manual: null, until: null, message: null } });
      Object.assign(row, { manual: null, until: null, message: null });
      if (r.count) { this.hint(row.tenantId); this.events.publish(row.userId, "presence.me", {}); }
    }
    const status = resolvePresence(sessions, { status: row.manual as PresenceStatus | null, until: row.until }, cfg, now);
    const active = Math.max(row.lastActiveAt?.getTime() ?? 0, ...sessions.map((s) => s.activeAt?.getTime() ?? 0));
    if (status === row.shown) return status;
    // Compare and set: when two instances notice the same change, one of them announces it.
    const r = await this.prisma.presence.updateMany({ where: { userId: row.userId, shown: row.shown }, data: { shown: status, since: now, ...(active ? { lastActiveAt: new Date(active) } : {}) } });
    if (r.count) {
      // With "own teams only" the event must not tell anyone about people they cannot see.
      if (cfg.scope === "ORG") this.events.broadcast(this.topic(row.tenantId), "presence", { id: row.userId, status, since: now.toISOString() });
      else this.hint(row.tenantId);
      this.events.publish(row.userId, "presence.me", {});
    }
    Object.assign(row, { shown: status, since: now });
    return status;
  }

  /** Heartbeat of an open page. `idle`: seconds since the person last did something in this browser. */
  async beat(u: AuthUser, idle: number) {
    const now = new Date(), activeAt = new Date(now.getTime() - idle * 1000);
    await this.prisma.session.updateMany({ where: { id: u.sessionId, revokedAt: null }, data: { beatAt: now } });
    await this.prisma.session.updateMany({ where: { id: u.sessionId, OR: [{ activeAt: null }, { activeAt: { lt: activeAt } }] }, data: { activeAt } });
    const r = (await this.refresh(u.id))!;
    // Whoever chose to appear offline is not counted as here, for nobody.
    if (u.tenantId && r.row.manual !== "OFFLINE") await tickDay(this.prisma, u.tenantId, u.id, await this.settings(u.tenantId)).catch((e) => this.log.warn(String(e)));
    return r;
  }

  /** The last page of a browser was closed or is being reloaded: a few seconds to come back, then this session no longer counts. */
  async leave(u: AuthUser) {
    const cfg = await this.settings(u.tenantId);
    const end = new Date(Date.now() - (cfg.timeoutSeconds - LEAVE_SECONDS) * 1000);
    await this.prisma.session.updateMany({ where: { id: u.sessionId, beatAt: { gt: end } }, data: { beatAt: end } });
  }

  /** Everyone who counts as there, and everyone whose chosen status ends: closed browsers, inactivity and time limits become visible here. */
  async sweep() {
    const rows = await this.prisma.presence.findMany({ where: { OR: [{ shown: { not: "OFFLINE" } }, { until: { lte: new Date() } }] }, include: { user: { select: { status: true, sessions: open() } } } });
    for (const { user, ...row } of rows) await this.settle(row, user.status === "ACTIVE" ? user.sessions : [], await this.settings(row.tenantId));
    return rows.length;
  }
}
