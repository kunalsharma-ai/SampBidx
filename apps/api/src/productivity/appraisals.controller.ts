import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, Res } from "@nestjs/common";
import type { Appraisal } from "@prisma/client";
import type { Response } from "express";
import { APPRAISAL_STEPS, RATINGS, REVIEW_FIELDS, SCORE_PERIOD_KEYS, scorePeriod, SELF_FIELDS, stageLabel, type AppraisalStep, type ScorePeriod } from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import { can, mayDo, type AuthUser } from "../common/context";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { PrismaService } from "../common/prisma.service";
import { rateLimit } from "../common/ratelimit";
import { parse, z } from "../common/zod";
import { pageFile } from "../bi/bi.file";
import { NotifyService } from "../notifications/notify.service";
import { personPage, reviewRows, selfRows, wordsTable } from "./perf.report";
import { rulesKept } from "./perf.jobs";
import { tidy } from "./productivity.controller";
import { ProductivityService, type PerfRules } from "./productivity.service";
import { shown, snapshotOf, type Snapshot } from "./snapshot";

const uid = z.string().uuid(), rating = z.number().int().min(1).max(5).nullish();
const words = (keys: string[]) => z.object(Object.fromEntries(keys.map((k) => [k, z.string().trim().max(4000).optional()])));
const SHARED = ["SHARED", "CLOSED"];

/**
 * Appraisals: self-evaluation, review by a manager, shared with the employee, closed.
 * The employee reads the review only after it was shared. Confidential comments are only for people with that right, and never for the person they are about.
 */
@RequireFeature("emp_appraisals", "view")
@Controller("productivity")
export class AppraisalsController {
  constructor(private prisma: PrismaService, private svc: ProductivityService, private audit: AuditService, private notify: NotifyService) {}

  /** One appraisal with what this reader may do. Nobody finds out that an appraisal exists that is not theirs to see. */
  private async open(u: AuthUser, id: string) {
    const a = await this.prisma.appraisal.findFirst({ where: { id, tenantId: u.tenantId as string } }); if (!a) throw new NotFoundException("Appraisal not found"); const r = await this.svc.rules(a.tenantId), own = a.userId === u.id;
    if (!own && a.reviewerId !== u.id && !(mayDo(u, "emp_appraisals", "manage") && (await this.svc.people(u, r, { userId: a.userId }, true)).length)) throw new NotFoundException("Appraisal not found");
    // Whoever writes the review. A Super Admin can step in when the reviewer is away.
    return { a, r, own, leads: !own && mayDo(u, "emp_appraisals", "manage") && (a.reviewerId === u.id || u.level === "super") };
  }
  private must(ok: boolean, message: string) { if (!ok) throw new ForbiddenException(message); }
  /** Changes a step only from the expected one, so that two people cannot decide at the same time. */
  private async move(a: Appraisal, from: AppraisalStep[], data: Parameters<PrismaService["appraisal"]["updateMany"]>[0]["data"]) { const n = await this.prisma.appraisal.updateMany({ where: { id: a.id, status: { in: from } }, data }); if (!n.count) throw new ConflictException("This appraisal is already in another step. Reload the page"); }
  private log(u: AuthUser, a: { id: string; userId: string; label: string }, action: string, details: Record<string, unknown> = {}) { return this.audit.log(u, `performance.${action}`, { entityType: "appraisal", entityId: a.id, details: { userId: a.userId, period: a.label, ...details } }); }
  private tell(a: { id: string; tenantId: string; label: string }, to: string, type: string, name = "") { return this.notify.send([to], { category: "deadline", type, params: { period: a.label, name }, link: `/productivity/appraisals/${a.id}`, tenantId: a.tenantId }); }

  @Get("appraisals")
  async list(@CurrentUser() u: AuthUser, @Query() query: unknown) {
    const q = parse(z.object({ status: z.enum(Object.keys(APPRAISAL_STEPS) as [AppraisalStep, ...AppraisalStep[]]).optional(), userId: uid.optional(), page: z.coerce.number().int().min(1).default(1) }), tidy(query)); const t = u.tenantId as string, r = await this.svc.rules(t), size = 25, manage = mayDo(u, "emp_appraisals", "manage"); const people = manage ? await this.svc.people(u, r, {}, true) : [];
    const mine = { tenantId: t, OR: [{ userId: u.id }, { reviewerId: u.id }, ...(people.length ? [{ userId: { in: people.map((p) => p.id) } }] : [])] }; const where = { AND: [mine, q.status ? { status: q.status } : {}, q.userId ? { userId: q.userId } : {}] };
    const [total, groups, rows] = await Promise.all([this.prisma.appraisal.count({ where }), this.prisma.appraisal.groupBy({ by: ["status"], where: mine, _count: true }), this.prisma.appraisal.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip: (q.page - 1) * size, take: size })]); const face = await this.svc.faces(t, rows.flatMap((x) => [x.userId, x.reviewerId]));
    return { total, page: q.page, pageSize: size, canStart: manage && mayDo(u, "emp_appraisals", "create"), selfEvaluation: r.policy.selfEvaluation, today: r.today, counts: Object.fromEntries(groups.map((g) => [g.status, g._count])), people: people.filter((p) => !p.gone && p.id !== u.id).map((p) => ({ id: p.id, name: p.name, team: p.team?.name ?? null })),
      rows: rows.map((x) => ({ id: x.id, person: face(x.userId), reviewer: face(x.reviewerId)?.name ?? null, label: x.label, kind: x.kind, first: x.firstDay, last: x.lastDay, status: x.status, own: x.userId === u.id, waitsForMe: (x.status === "SELF" && x.userId === u.id) || (x.status === "REVIEW" && x.reviewerId === u.id) || (x.status === "SHARED" && (x.userId === u.id ? !x.acknowledgedAt : x.reviewerId === u.id && !!x.acknowledgedAt)), rating: x.userId === u.id && !SHARED.includes(x.status) ? null : x.rating, createdAt: x.createdAt, sharedAt: x.sharedAt })) };
  }

  @RequireFeature("emp_appraisals", "edit")
  @Post("appraisals")
  async start(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ userIds: z.array(uid).min(1, "Choose at least one person").max(200), kind: z.enum(SCORE_PERIOD_KEYS as [ScorePeriod, ...ScorePeriod[]]), day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), reviewerId: uid.optional() }), body); const t = u.tenantId as string, r = await this.svc.rules(t), p = scorePeriod(b.kind, b.day, r.fyStart);
    if (p.first > r.today) throw new BadRequestException("This period has not begun yet"); const seen = new Set((await this.svc.people(u, r)).map((x) => x.id)); if (b.userIds.some((x) => !seen.has(x))) throw new ForbiddenException("You can only appraise the people you look after"); const reviewer = await this.reviewer(u, b.reviewerId ?? u.id); if (b.userIds.includes(reviewer)) throw new BadRequestException("Nobody appraises themselves. Choose another reviewer");
    const status = r.policy.selfEvaluation ? "SELF" : "REVIEW"; const made: string[] = []; let had = 0;
    for (const userId of new Set(b.userIds)) {
      // The database allows one running or finished appraisal for each person and period.
      const id = (await this.prisma.appraisal.createManyAndReturn({ data: [{ tenantId: t, userId, reviewerId: reviewer, kind: b.kind, firstDay: new Date(p.first), lastDay: new Date(p.last), label: p.label, status, createdById: u.id }], skipDuplicates: true, select: { id: true } }))[0]?.id; if (!id) { had++; continue; }
      made.push(id); const a = { id, tenantId: t, userId, label: p.label }; await this.log(u, a, "appraisal_started", { reviewerId: reviewer }); if (status === "SELF") await this.tell(a, userId, "perf.appraisal_self"); if (reviewer !== u.id) await this.tell(a, reviewer, "perf.appraisal_reviewer");
    }
    if (!made.length) throw new ConflictException("There is already an appraisal for this period"); return { created: made.length, existing: had, id: made[0] };
  }
  private async reviewer(u: AuthUser, id: string) { const x = await this.prisma.user.findFirst({ where: { id, tenantId: u.tenantId as string, status: "ACTIVE", role: { in: ["ADMIN", "SUPER_ADMIN"] } }, select: { id: true } }); if (!x) throw new BadRequestException("The reviewer has to be an active Bid Manager or Super Admin"); return x.id; }

  private async snapshot(a: Appraisal, r: PerfRules): Promise<Snapshot | null> {
    if (a.data) return a.data as unknown as Snapshot; const [p] = await this.svc.anyone(a.tenantId, a.userId); if (!p) return null; const d = this.svc.dates(r, { kind: a.kind as ScorePeriod, day: a.firstDay.toISOString().slice(0, 10) }); return snapshotOf(this.svc, await this.svc.facts(a.tenantId, d.from, r), p, d, r);
  }
  private async view(u: AuthUser, id: string) {
    const { a, r, own, leads } = await this.open(u, id); const shared = SHARED.includes(a.status), result = !own || shared, secret = !own && can(u, "emp_confidential"); const [s, notes, before] = await Promise.all([this.snapshot(a, r), this.prisma.performanceNote.findMany({ where: { tenantId: a.tenantId, appraisalId: a.id, ...(own ? { visibility: "EMPLOYEE" } : secret ? {} : { visibility: "EMPLOYEE" }) }, orderBy: { createdAt: "asc" } }), this.prisma.appraisal.findMany({ where: { tenantId: a.tenantId, userId: a.userId, id: { not: a.id }, status: { in: own ? SHARED : [...SHARED, "REVIEW", "SELF"] } }, orderBy: { firstDay: "desc" }, take: 20 })]);
    const [face, refs] = await Promise.all([this.svc.faces(a.tenantId, [a.userId, a.reviewerId, a.closedById, a.createdById]), this.svc.refs(u, s?.bids.map((b) => b.id) ?? [])]); const see = this.svc.seesScore(u, a.userId, r); const written = !!a.selfAt || own;
    return { a, r, own, leads, shared, result, secret, see, face, s: s ? { ...s, bids: shown(s.bids, refs) } : null, notes: own && !shared ? [] : notes, before, self: written ? (a.self as Record<string, string>) : {}, selfRating: written ? a.selfRating : null };
  }
  @Get("appraisals/:id")
  async detail(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const v = await this.view(u, id), { a } = v;
    return {
      id: a.id, label: a.label, kind: a.kind, first: a.firstDay.toISOString().slice(0, 10), last: a.lastDay.toISOString().slice(0, 10), status: a.status, timezone: v.r.tz, person: v.face(a.userId), reviewer: v.face(a.reviewerId), own: v.own, frozen: !!a.data, createdAt: a.createdAt, selfAt: a.selfAt, reviewAt: a.reviewAt, sharedAt: a.sharedAt, acknowledgedAt: a.acknowledgedAt, closedAt: a.closedAt,
      self: v.self, selfRating: v.selfRating, review: v.result ? a.review : {}, rating: v.result ? a.rating : null, answer: a.answer, snapshot: v.s ? { ...v.s, score: v.see ? v.s.score : null, bids: v.s.bids.map((b) => ({ ...b, stageLabel: stageLabel(b.stage) })) } : null, rules: v.see ? a.policy ?? rulesKept(v.r) : null,
      notes: v.notes.map((n) => ({ id: n.id, visibility: n.visibility, text: n.text, author: n.authorName, at: n.createdAt })), previous: v.before.map((x) => ({ id: x.id, label: x.label, status: x.status, rating: x.rating, score: v.see ? (x.data as unknown as Snapshot | null)?.score.overall ?? null : null, sharedAt: x.sharedAt })),
      can: { self: v.own && a.status === "SELF", skipSelf: v.leads && a.status === "SELF", review: v.leads && a.status === "REVIEW", answer: v.own && a.status === "SHARED" && !a.acknowledgedAt, close: v.leads && a.status === "SHARED", cancel: v.leads && ["SELF", "REVIEW", "SHARED"].includes(a.status), note: v.leads && !["CLOSED", "CANCELLED"].includes(a.status), secret: v.secret && a.status !== "CANCELLED" && mayDo(u, "emp_confidential", "create"), reviewer: !v.own && mayDo(u, "emp_appraisals", "manage") && u.level === "super" && ["SELF", "REVIEW"].includes(a.status), export: mayDo(u, "emp_appraisals", "export") && (!v.own || v.shared) },
    };
  }

  @Put("appraisals/:id/self")
  async self(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ answers: words(Object.keys(SELF_FIELDS)), rating, submit: z.boolean().default(false) }), body), { a, own } = await this.open(u, id); this.must(own, "Only the person writes the own evaluation"); if (b.submit && !Object.values(b.answers).some((x) => x)) throw new BadRequestException("Write at least one answer");
    await this.move(a, ["SELF"], { self: b.answers as object, selfRating: b.rating ?? null, ...(b.submit ? { selfAt: new Date(), status: "REVIEW" } : {}) }); if (b.submit) { await this.log(u, a, "self_evaluation_sent"); await this.tell(a, a.reviewerId, "perf.appraisal_review", u.name); } return { ok: true };
  }
  @RequireFeature("emp_appraisals", "edit")
  @Post("appraisals/:id/skip-self")
  async skip(@CurrentUser() u: AuthUser, @Param("id") id: string) { const { a, leads } = await this.open(u, id); this.must(leads, "Only the reviewer can go on without the self-evaluation"); await this.move(a, ["SELF"], { status: "REVIEW" }); await this.log(u, a, "self_evaluation_skipped"); return { ok: true }; }

  @RequireFeature("emp_appraisals", "edit")
  @Put("appraisals/:id/review")
  async review(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ answers: words(Object.keys(REVIEW_FIELDS)), rating, share: z.boolean().default(false) }), body), { a, r, leads } = await this.open(u, id); this.must(leads, "Only the reviewer writes the feedback"); if (b.share && (!b.answers.summary || !b.rating)) throw new BadRequestException("Write the overall feedback and choose a rating before you share it");
    // From here on the figures stay as they are, with the rules that applied.
    const data = b.share ? await this.snapshot(a, r) : null; await this.move(a, ["REVIEW"], { review: b.answers as object, rating: b.rating ?? null, reviewAt: new Date(), ...(b.share ? { status: "SHARED", sharedAt: new Date(), data: JSON.parse(JSON.stringify(data)) as object, policy: rulesKept(r) } : {}) });
    if (b.share) { await this.log(u, a, "appraisal_shared", { rating: RATINGS[b.rating as 5] }); await this.tell(a, a.userId, "perf.appraisal_shared", u.name); } return { ok: true };
  }
  @Post("appraisals/:id/answer")
  async answer(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ text: z.string().trim().max(4000).nullish() }), body), { a, own } = await this.open(u, id); this.must(own, "Only the person can answer"); if (a.acknowledgedAt) throw new ConflictException("You already answered"); await this.move(a, ["SHARED"], { answer: b.text || null, acknowledgedAt: new Date() }); await this.log(u, a, "appraisal_read", { answered: !!b.text }); await this.tell(a, a.reviewerId, "perf.appraisal_answered", u.name); return { ok: true };
  }
  @RequireFeature("emp_appraisals", "edit")
  @Post("appraisals/:id/close")
  async close(@CurrentUser() u: AuthUser, @Param("id") id: string) { const { a, leads } = await this.open(u, id); this.must(leads, "Only the reviewer can close this appraisal"); await this.move(a, ["SHARED"], { status: "CLOSED", closedAt: new Date(), closedById: u.id }); await this.log(u, a, "appraisal_closed", { acknowledged: !!a.acknowledgedAt }); return { ok: true }; }
  @RequireFeature("emp_appraisals", "edit")
  @Post("appraisals/:id/cancel")
  async cancel(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { const b = parse(z.object({ reason: z.string().trim().min(3, "Write a short reason").max(300) }), body), { a, leads } = await this.open(u, id); this.must(leads, "Only the reviewer can withdraw this appraisal"); await this.move(a, ["SELF", "REVIEW", "SHARED"], { status: "CANCELLED", closedAt: new Date(), closedById: u.id }); await this.log(u, a, "appraisal_withdrawn", { reason: b.reason }); return { ok: true }; }
  @RequireFeature("emp_appraisals", "edit")
  @Put("appraisals/:id/reviewer")
  async hand(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { const b = parse(z.object({ reviewerId: uid }), body), { a, own } = await this.open(u, id); this.must(!own && u.level === "super", "Only a Super Admin can change the reviewer"); const to = await this.reviewer(u, b.reviewerId); if (to === a.userId) throw new BadRequestException("Nobody appraises themselves"); await this.move(a, ["SELF", "REVIEW"], { reviewerId: to }); await this.log(u, a, "reviewer_changed", { from: a.reviewerId, to }); await this.tell(a, to, "perf.appraisal_reviewer"); return { ok: true }; }

  // ---------------------------------------------------------------- Feedback and confidential comments
  @RequireFeature("emp_appraisals", "edit")
  @Post("appraisals/:id/notes")
  async note(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { const b = parse(z.object({ text: z.string().trim().min(3, "Write a comment").max(4000) }), body), { a, leads } = await this.open(u, id); this.must(leads, "Only the reviewer can add feedback"); if (["CLOSED", "CANCELLED"].includes(a.status)) throw new ConflictException("This appraisal is closed"); return this.write(u, a.userId, a.id, "EMPLOYEE", b.text); }
  @RequireFeature("emp_confidential", "view")
  @Post("appraisals/:id/confidential")
  async secret(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { const b = parse(z.object({ text: z.string().trim().min(3, "Write a comment").max(4000) }), body); if (!can(u, "emp_appraisals")) throw new ForbiddenException("You do not have access to this feature"); const { a, own } = await this.open(u, id); this.must(!own, "You cannot write confidential comments about yourself"); if (a.status === "CANCELLED") throw new ConflictException("This appraisal was withdrawn"); return this.write(u, a.userId, a.id, "MANAGEMENT", b.text); }
  /** Feedback between two appraisals. */
  @Get("people/:id/notes")
  async notes(@CurrentUser() u: AuthUser, @Param("id") id: string) { const r = await this.svc.rules(u.tenantId as string), p = await this.svc.person(u, r, id === "me" ? u.id : id), own = p.id === u.id; const secret = !own && can(u, "emp_confidential"); const l = await this.prisma.performanceNote.findMany({ where: { tenantId: u.tenantId as string, userId: p.id, appraisalId: null, ...(secret ? {} : { visibility: "EMPLOYEE" }) }, orderBy: { createdAt: "desc" }, take: 100 }); return { canWrite: !own && mayDo(u, "emp_appraisals", "manage"), canSecret: secret && mayDo(u, "emp_appraisals", "manage"), rows: l.map((n) => ({ id: n.id, visibility: n.visibility, text: n.text, author: n.authorName, at: n.createdAt })) }; }
  @RequireFeature("emp_appraisals", "edit")
  @Post("people/:id/notes")
  async feedback(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { const b = parse(z.object({ text: z.string().trim().min(3, "Write a comment").max(4000), confidential: z.boolean().default(false) }), body); const p = await this.svc.person(u, await this.svc.rules(u.tenantId as string), id); this.must(p.id !== u.id, "You cannot write feedback about yourself"); if (b.confidential) this.must(can(u, "emp_confidential"), "You cannot write confidential comments"); const x = await this.write(u, p.id, null, b.confidential ? "MANAGEMENT" : "EMPLOYEE", b.text); if (!b.confidential) await this.notify.send([p.id], { category: "deadline", type: "perf.feedback", params: { name: u.name }, link: "/productivity/people/me", tenantId: u.tenantId as string }); return x; }
  private async write(u: AuthUser, userId: string, appraisalId: string | null, visibility: "EMPLOYEE" | "MANAGEMENT", text: string) {
    const n = await this.prisma.performanceNote.create({ data: { tenantId: u.tenantId as string, userId, appraisalId, visibility, text, authorId: u.id, authorName: u.name } });
    // The log says that something was written, not what: more people read the log than may read the comment.
    await this.audit.log(u, visibility === "MANAGEMENT" ? "performance.confidential_comment" : "performance.feedback", { entityType: appraisalId ? "appraisal" : "performance", entityId: appraisalId ?? userId, ...(visibility === "MANAGEMENT" ? {} : { details: { userId } }) }); return { id: n.id };
  }

  @RequireFeature("emp_appraisals", "view")
  @Get("appraisals/:id/export")
  async file(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query("format") format = "pdf", @Res() res: Response) {
    if (!["xlsx", "pdf", "csv"].includes(format)) throw new BadRequestException("Choose Excel, PDF or CSV"); rateLimit(`perf-export:${u.id}`, 20, 10 * 60_000, "Too many downloads. Please wait a few minutes."); const v = await this.view(u, id), { a } = v; if (v.own && !v.shared) throw new ConflictException("You can download the appraisal after it was shared with you"); if (!v.s) throw new NotFoundException("There are no figures for this person any more");
    const org = await this.prisma.tenant.findUniqueOrThrow({ where: { id: a.tenantId } }); const talk = v.notes.filter((n) => n.visibility === "EMPLOYEE").map((n): [string, string] => [`${n.authorName}, ${n.createdAt.toISOString().slice(0, 10)}`, n.text]);
    // Confidential comments are never part of a file.
    const page = personPage(v.s, { tz: v.r.tz, showScore: v.see, title: "Appraisal", extra: [wordsTable("review", `Review by ${v.face(a.reviewerId)?.name ?? "the reviewer"}`, reviewRows(a.review as Record<string, string>, a.rating)), wordsTable("self", "Self-evaluation", selfRows(v.self, v.selfRating)), ...(talk.length ? [wordsTable("notes", "Feedback", talk)] : []), ...(a.answer ? [wordsTable("answer", "Answer of the employee", [["Answer", a.answer]])] : [])] });
    const f = await pageFile(page, format, { company: (org.branding as { displayName?: string } | null)?.displayName || org.name, by: u.name, at: new Date() }); await this.log(u, a, "exported", { format }); res.setHeader("Content-Type", f.mime); res.setHeader("Content-Disposition", `attachment; filename="${f.name}"`); return res.send(f.data);
  }
}
