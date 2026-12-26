import { BadRequestException, Controller, Get, NotFoundException, Param, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { SCORE_PERIODS, SCORE_PERIOD_KEYS, scoreBand, stageLabel, type ScorePeriod } from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import type { AuthUser } from "../common/context";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { PrismaService } from "../common/prisma.service";
import { rateLimit } from "../common/ratelimit";
import { parse, z } from "../common/zod";
import { pageFile } from "../bi/bi.file";
import { personPage } from "./perf.report";
import { tidy } from "./productivity.controller";
import { ProductivityService } from "./productivity.service";
import { shown, type Snapshot } from "./snapshot";

/** Results of finished periods, as they were. They stay when somebody changes the role or leaves. */
@RequireFeature("emp_history", "view")
@Controller("productivity/history")
export class PerfHistoryController {
  constructor(private prisma: PrismaService, private svc: ProductivityService, private audit: AuditService) {}

  @Get()
  async list(@CurrentUser() u: AuthUser, @Query() query: unknown) {
    const q = parse(z.object({ userId: z.string().uuid().optional(), kind: z.enum(SCORE_PERIOD_KEYS as [ScorePeriod, ...ScorePeriod[]]).optional(), page: z.coerce.number().int().min(1).default(1) }), tidy(query)); const t = u.tenantId as string, r = await this.svc.rules(t), people = await this.svc.people(u, r, {}, true), who = new Map(people.map((p) => [p.id, p])), size = 30;
    if (q.userId && !who.has(q.userId)) throw new NotFoundException("You cannot see this person"); const where = { tenantId: t, userId: q.userId ?? { in: [...who.keys()] }, ...(q.kind ? { kind: q.kind } : {}) };
    const [total, rows] = await Promise.all([this.prisma.performanceRecord.count({ where }), this.prisma.performanceRecord.findMany({ where, orderBy: [{ firstDay: "desc" }, { kind: "asc" }, { id: "asc" }], skip: (q.page - 1) * size, take: size })]);
    return { total, page: q.page, pageSize: size, own: u.level === "member", keep: Object.entries(r.policy.keep).filter(([, v]) => v).map(([k]) => SCORE_PERIODS[k as ScorePeriod]), people: people.map((p) => ({ id: p.id, name: p.name, gone: p.gone })), rows: rows.map((x) => { const s = x.data as unknown as Snapshot, p = who.get(x.userId)!, see = this.svc.seesScore(u, x.userId, r); return { id: x.id, person: { id: p.id, name: p.name, photo: p.photo, gone: p.gone }, role: s.person.role, team: s.person.team, kind: x.kind, first: x.firstDay.toISOString().slice(0, 10), last: x.lastDay.toISOString().slice(0, 10), label: x.label, score: see ? x.score : null, band: see ? scoreBand(x.score)?.label ?? null : null, completed: s.figures.completed, tasksDone: s.figures.tasksDone, onTime: s.figures.tasksOnTime, late: s.figures.tasksLate, missed: s.figures.followupsMissed, at: x.createdAt }; }) };
  }
  private async one(u: AuthUser, id: string) {
    const x = await this.prisma.performanceRecord.findFirst({ where: { id, tenantId: u.tenantId as string } }); if (!x) throw new NotFoundException("Record not found"); const r = await this.svc.rules(x.tenantId), p = await this.svc.person(u, r, x.userId); const s = x.data as unknown as Snapshot, refs = await this.svc.refs(u, s.bids.map((b) => b.id));
    return { x, r, p, see: this.svc.seesScore(u, x.userId, r), s: { ...s, bids: shown(s.bids, refs) } };
  }
  @Get(":id")
  async detail(@CurrentUser() u: AuthUser, @Param("id") id: string) { const { x, r, p, s, see } = await this.one(u, id); return { id: x.id, userId: x.userId, photo: p.photo, gone: p.gone, label: x.label, keptAt: x.createdAt, timezone: r.tz, rules: see ? x.policy : null, ...s, score: see ? s.score : null, bids: s.bids.map((b) => ({ ...b, stageLabel: stageLabel(b.stage) })) }; }
  @RequireFeature("emp_history", "view")
  @Get(":id/export")
  async file(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query("format") format = "pdf", @Res() res: Response) {
    if (!["xlsx", "pdf", "csv"].includes(format)) throw new BadRequestException("Choose Excel, PDF or CSV"); rateLimit(`perf-export:${u.id}`, 20, 10 * 60_000, "Too many downloads. Please wait a few minutes."); const { x, r, s, see } = await this.one(u, id); const org = await this.prisma.tenant.findUniqueOrThrow({ where: { id: x.tenantId } });
    const f = await pageFile(personPage(s, { tz: r.tz, showScore: see, title: "Performance record" }), format, { company: (org.branding as { displayName?: string } | null)?.displayName || org.name, by: u.name, at: new Date() }); await this.audit.log(u, "performance.exported", { entityType: "performance", entityId: x.id, details: { format, userId: x.userId, period: x.label } });
    res.setHeader("Content-Type", f.mime); res.setHeader("Content-Disposition", `attachment; filename="${f.name}"`); return res.send(f.data);
  }
}
