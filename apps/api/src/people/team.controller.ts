import { BadRequestException, Body, Controller, Get, HttpCode, Post, Put } from "@nestjs/common";
import { BEAT_SECONDS, moodOf, PRESENCE, PRESENCE_LIMITS, STATUS_AUDIENCES, type PresenceStatus } from "@sampbidx/core";
import type { Presence } from "@prisma/client";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { AllowWhenLocked, CurrentUser, Passive, Platform, RequireFeature, SuperOnly } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { workspaceScope } from "../common/scope";
import { parse, z } from "../common/zod";
import { account, alive, PERSON, personFor } from "./faces";
import { PresenceService } from "./presence.service";

const LIMIT = 2000;

/** The own availability: heartbeats of open pages, and the status, mood and message a person chooses. */
@AllowWhenLocked()
@Controller("presence")
export class PresenceController {
  constructor(private prisma: PrismaService, private presence: PresenceService) {}

  private mine(status: PresenceStatus, r: Presence) {
    return { status, manual: r.manual, until: r.until, mood: r.mood, message: r.message, audience: r.audience, audienceIds: r.audienceIds, since: r.since };
  }

  @Passive()
  @Post("beat")
  @HttpCode(200)
  async beat(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ idle: z.number().min(0).max(30 * 86400).default(0) }), body ?? {});
    const r = await this.presence.beat(u, b.idle), s = await this.presence.settings(u.tenantId);
    return { ...this.mine(r.status, r.row), beatSeconds: BEAT_SECONDS, awayMinutes: s.awayMinutes };
  }

  @Passive()
  @Post("leave")
  @HttpCode(200)
  async leave(@CurrentUser() u: AuthUser) { await this.presence.leave(u); return { ok: true }; }

  @Get("me")
  async get(@CurrentUser() u: AuthUser) { const r = (await this.presence.refresh(u.id))!; return this.mine(r.status, r.row); }

  /** Status null means automatic. With a duration, status and message end together. */
  @Put("me")
  async set(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({
      status: z.enum(PRESENCE).nullable().optional(), minutes: z.number().int().min(1).max(7 * 1440).nullable().optional(), mood: z.string().max(40).nullable().optional(),
      message: z.string().trim().max(120, "Use at most 120 characters").nullable().optional(), audience: z.enum(STATUS_AUDIENCES).optional(), audienceIds: z.array(z.string().uuid()).max(200).optional(),
    }), body);
    if (b.mood && !moodOf(b.mood)) throw new BadRequestException("Unknown mood");
    const audienceIds = b.audienceIds && (await this.prisma.user.findMany({ where: { AND: [await this.presence.who(u), { id: { in: b.audienceIds } }] }, select: { id: true } })).map((x) => x.id);
    if (b.audience === "PEOPLE" && !audienceIds?.length) throw new BadRequestException({ message: "Choose at least one person", fields: [{ path: "audienceIds", message: "Choose at least one person" }] });
    const data = {
      ...(b.status !== undefined ? { manual: b.status } : {}), ...(b.minutes !== undefined ? { until: b.minutes ? new Date(Date.now() + b.minutes * 60_000) : null } : {}),
      ...(b.mood !== undefined ? { mood: b.mood || null } : {}), ...(b.message !== undefined ? { message: b.message || null } : {}),
      ...(b.audience ? { audience: b.audience, audienceIds: b.audience === "PEOPLE" ? audienceIds : [] } : {}),
    };
    await this.prisma.presence.upsert({ where: { userId: u.id }, create: { userId: u.id, tenantId: u.tenantId, ...data }, update: data });
    const r = (await this.presence.refresh(u.id))!;
    if (b.mood !== undefined || b.message !== undefined || b.audience) this.presence.hint(u.tenantId);
    return this.mine(r.status, r.row);
  }
}

/** Team Status: everyone the viewer may see, with their status at this moment. */
@Controller("team-status")
export class TeamStatusController {
  constructor(private prisma: PrismaService, private audit: AuditService, private presence: PresenceService) {}

  @RequireFeature("team_status")
  @Get()
  async list(@CurrentUser() u: AuthUser) {
    const cfg = await this.presence.settings(u.tenantId, true), scope = u.level === "member" ? (u.workspaceId ? [u.workspaceId] : []) : await workspaceScope(this.prisma, u);
    return { ...(await this.people(u, (team) => scope === null || (!!team && scope.includes(team)))), settings: cfg, limits: PRESENCE_LIMITS, mayChange: u.level === "super", profiles: can(u, "team_profiles") };
  }

  private async people(u: AuthUser, myTeam: (teamId: string | null) => boolean) {
    const now = new Date(), cfg = await this.presence.settings(u.tenantId);
    const rows = await this.prisma.user.findMany({ where: await this.presence.who(u), include: { ...PERSON, ...alive() }, orderBy: { name: "asc" }, take: LIMIT });
    return { at: now, people: rows.map((x) => personFor(x, x.id === u.id ? "SELF" : myTeam(account(x).team?.id ?? null) ? "TEAM" : "ORG", u.id, cfg, now)) };
  }

  @SuperOnly()
  @Put("settings")
  async save(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const L = PRESENCE_LIMITS;
    const b = parse(z.object({ timeoutSeconds: z.number().int().min(L.timeoutSeconds[0]).max(L.timeoutSeconds[1]), awayMinutes: z.number().int().min(L.awayMinutes[0]).max(L.awayMinutes[1]), scope: z.enum(["ORG", "TEAMS"]) }), body);
    const before = await this.presence.settings(u.tenantId, true);
    await this.presence.saveSettings(u.tenantId as string, b);
    await this.audit.log(u, "team_status.settings_changed", { entityType: "tenant", entityId: u.tenantId as string, before, after: b });
    return b;
  }
}

/** Platform level: the Console sees its own people by name, and only numbers of each organisation. */
@Platform()
@Controller("console/team-status")
export class ConsoleTeamStatusController {
  constructor(private prisma: PrismaService, private presence: PresenceService) {}

  @Get()
  async overview(@CurrentUser() u: AuthUser) {
    const now = new Date(), cfg = await this.presence.settings(null);
    const [admins, orgs] = await Promise.all([
      this.prisma.user.findMany({ where: await this.presence.who(u), include: { ...PERSON, ...alive() }, orderBy: { name: "asc" } }),
      this.prisma.$queryRaw<{ id: string; name: string; role: string; total: number; live: number }[]>`
        SELECT t.id, t.name, u.role::text AS role, count(*)::int AS total, count(*) FILTER (WHERE p.shown <> 'OFFLINE')::int AS live
        FROM "Tenant" t JOIN "User" u ON u."tenantId" = t.id AND u.status = 'ACTIVE' AND u."activatedAt" IS NOT NULL LEFT JOIN "Presence" p ON p."userId" = u.id
        WHERE t.status <> 'ARCHIVED' GROUP BY t.id, t.name, u.role ORDER BY t.name`,
    ]);
    const by = new Map<string, { id: string; name: string; total: number; live: number; roles: Record<string, { total: number; live: number }> }>();
    for (const o of orgs) { const x = by.get(o.id) ?? { id: o.id, name: o.name, total: 0, live: 0, roles: {} }; x.total += o.total; x.live += o.live; x.roles[o.role] = { total: o.total, live: o.live }; by.set(o.id, x); }
    return {
      at: now, organisations: [...by.values()].sort((a, b) => b.live - a.live || a.name.localeCompare(b.name)),
      people: admins.map((x) => ({ ...personFor(x, x.id === u.id ? "SELF" : "ORG", u.id, cfg, now), workspace: "SampBidX Console" })),
    };
  }
}
