import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Put, Query } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { byHand, cleanStages, confirmProblem, GUIDE_STEPS, isOpenState, localParts, MARK_ACTIONS, PROCESS_ICONS, PROCESS_INFO, PROCESS_MODULES, PROCESS_SIGNALS, PROCESS_TONES, processProblems, STANDARD_STAGES, type ProcessScope, type ProcessStage } from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import type { AuthUser } from "../common/context";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { CatalogueService } from "../catalogue/catalogue.service";
import { teamAdmins } from "../common/organisation";
import { PrismaService } from "../common/prisma.service";
import { parse, z } from "../common/zod";
import { tatConfig } from "../dashboards/clock";
import { NotifyService } from "../notifications/notify.service";
import { followed, loadWorkflows, managersOf, STANDARD, VIEWS, won, type Followed, type View } from "./load";
import { ProcessService } from "./process.service";

const views = Object.keys(VIEWS) as [View, ...View[]]; const stageKey = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/, "Unknown stage");
const DAY = 86400_000, PERIODS = { "30": 30, "90": 90, "365": 365, all: null } as const;
const average = (l: number[]) => (l.length ? Math.round((l.reduce((a, b) => a + b, 0) / l.length) * 10) / 10 : null);
const middle = (l: number[]) => { if (!l.length) return null; const s = [...l].sort((a, b) => a - b), i = s.length >> 1; return Math.round((s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2) * 10) / 10; };

/** Workflow & Process Guide: the organisation, its process, the way of single bids and the reader's own work. */
@RequireFeature("process_guide", "view")
@Controller("process")
export class ProcessController {
  constructor(private prisma: PrismaService, private svc: ProcessService, private audit: AuditService, private notify: NotifyService) {}

  @Get("overview") overview(@CurrentUser() u: AuthUser) { return this.svc.overview(u); }
  @Get("people") people(@CurrentUser() u: AuthUser) { return this.svc.map(u); }
  @Get("people/:id") person(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.svc.person(u, id); }
  @Get("guide") guide(@CurrentUser() u: AuthUser) { return this.svc.guide(u); }
  @Get("journey") journey(@CurrentUser() u: AuthUser) { return this.svc.journey(u); }
  @Get("steps") steps(@CurrentUser() u: AuthUser) { return this.svc.steps(u); }

  @Post("steps/:key") @HttpCode(200)
  async step(@CurrentUser() u: AuthUser, @Param("key") key: string, @Body() body: unknown) {
    const { done } = parse(z.object({ done: z.boolean() }), body); const s = GUIDE_STEPS.find((x) => x.key === key && x.levels.includes(u.level as "super")); if (!s && key !== "card_hidden") throw new NotFoundException("This step does not exist");
    if (s?.proof) throw new BadRequestException("This step is finished by doing it in the application");
    if (done) await this.prisma.guideStep.upsert({ where: { userId_key: { userId: u.id, key } }, create: { userId: u.id, key }, update: {} }); else await this.prisma.guideStep.deleteMany({ where: { userId: u.id, key } });
    return this.svc.steps(u);
  }

  @Get("work") work(@CurrentUser() u: AuthUser) { return this.svc.work(u); }

  @Get("coordination")
  coordination(@CurrentUser() u: AuthUser, @Query("bid") bid?: string) { return this.svc.coordination(u, bid || undefined); }

  @Get("bids")
  bids(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) {
    return this.svc.list(u, parse(z.object({ search: z.string().max(200).optional(), stage: stageKey.optional(), view: z.enum(views).optional(), person: z.string().uuid().optional(), page: z.coerce.number().int().min(1).max(10_000).default(1), pageSize: z.coerce.number().int().min(5).max(50).default(12) }), query));
  }
  @Get("bids/:rfqId") bid(@CurrentUser() u: AuthUser, @Param("rfqId") id: string) { return this.svc.bid(u, id); }

  /** Records something about a stage by hand. Stages the application records itself cannot be confirmed here. */
  @Post("bids/:rfqId/stages/:key") @HttpCode(200)
  async mark(@CurrentUser() u: AuthUser, @Param("rfqId") id: string, @Param("key") key: string, @Body() body: unknown) {
    const b = parse(z.object({ action: z.enum(MARK_ACTIONS), note: z.string().trim().max(1000).optional() }), body); parse(stageKey, key);
    if (["REJECTED", "SKIPPED", "BLOCKED", "REOPENED"].includes(b.action) && !b.note) throw new BadRequestException({ message: "Write a short reason", fields: [{ path: "note", message: "Write a short reason" }] });
    const seen = await this.svc.load(u, id);
    await this.prisma.$transaction(async (tx) => {
      // Two people at the same moment: the second one is checked against what the first one recorded.
      await tx.$queryRaw`SELECT id FROM "Rfq" WHERE id = ${id} FOR UPDATE`;
      const c = await this.svc.load(u, id); const s = c.version.stages.find((x) => x.key === key && x.enabled); if (!s) throw new NotFoundException("This stage is not part of the process of this bid");
      const p = (await this.svc.powers(u, c))(s); if (!p.can.includes(b.action)) { const why = b.action === "DONE" ? p.problem ?? (byHand(s) ? null : confirmProblem(c.version.stages, c.progress, key)) : null; if (why) throw new BadRequestException(why); throw new ForbiddenException("You cannot do this with the stage as it is now"); }
      await tx.processMark.create({ data: { tenantId: u.tenantId as string, rfqId: id, stageKey: key, action: b.action, note: b.note || null, byId: u.id } });
    });
    const s = seen.version.stages.find((x) => x.key === key)!; const ref = seen.bid?.ref ?? seen.row.ref, link = `/guide/bids/${id}`, tenantId = u.tenantId as string;
    await this.audit.log(u, "process.stage_marked", { entityType: "rfq", entityId: id, details: { ref, stage: s.name, action: b.action, note: b.note } });
    if (b.action === "DONE" && s.approval) {
      const supers = await this.notify.superAdmins(tenantId), admins = s.approval === "ADMIN" ? await teamAdmins(this.prisma, tenantId, seen.bid?.workspaceId ?? seen.row.workspaceId) : [];
      await this.notify.send((admins.length ? admins : supers).filter((x) => x !== u.id), { category: "approval", type: "process.confirm", params: { name: u.name, stage: s.name, ref }, link, tenantId });
    }
    if (["APPROVED", "REJECTED"].includes(b.action)) { const asked = seen.facts.marks.filter((x) => x.stageKey === key && x.action === "DONE").at(-1); if (asked && asked.by !== u.id) await this.notify.send([asked.by], { category: "approval", type: b.action === "APPROVED" ? "process.approved" : "process.returned", params: { name: u.name, stage: s.name, ref, reason: b.note ?? "" }, link, tenantId }); }
    return this.svc.bid(u, id);
  }

  /** The only way an existing bid gets another version of the process. */
  @RequireFeature("process_config", "full")
  @Post("bids/:rfqId/version") @HttpCode(200)
  async move(@CurrentUser() u: AuthUser, @Param("rfqId") id: string, @Body() body: unknown) {
    const b = parse(z.object({ versionId: z.string().uuid().nullable(), reason: z.string().trim().min(3, "Give a reason").max(500) }), body); const c = await this.svc.load(u, id), tenantId = u.tenantId as string;
    const to = b.versionId ? (await loadWorkflows(this.prisma, tenantId)).flatMap((w) => w.versions).find((v) => v.id === b.versionId) : STANDARD; if (!to) throw new NotFoundException("This version does not exist"); if (to.id === c.version.id) throw new BadRequestException("The bid already follows this version");
    await this.prisma.processPin.create({ data: { tenantId, rfqId: id, versionId: to.id, byId: u.id, reason: b.reason } });
    const ref = c.bid?.ref ?? c.row.ref; await this.audit.log(u, "process.bid_moved", { entityType: "rfq", entityId: id, before: { workflow: c.version.name, version: c.version.number }, after: { workflow: to.name, version: to.number }, details: { ref, reason: b.reason } });
    if (c.row.assigneeId && c.row.assigneeId !== u.id) await this.notify.send([c.row.assigneeId], { category: "rfq_assigned", type: "process.moved", params: { ref, reason: b.reason }, link: `/guide/bids/${id}`, tenantId });
    return this.svc.bid(u, id);
  }

  // ---------------------------------------------------------------- Figures
  /** Every figure counts the bids the reader may open. "Now" does not depend on the period. */
  @RequireFeature("process_analytics", "view")
  @Get("analytics")
  async analytics(@CurrentUser() u: AuthUser, @Query("period") period = "90") {
    if (!(period in PERIODS)) throw new BadRequestException("Choose a period"); const days = PERIODS[period as keyof typeof PERIODS], now = new Date(), from = days === null ? 0 : +now - days * DAY; const tenantId = u.tenantId as string;
    const all = await this.svc.mine(u); const at = (x: { at: Date | string } | null | undefined) => (x ? +new Date(x.at) : null); const inside = (t: number | null) => t !== null && t >= from && t <= +now;
    const sentAt = (c: Followed) => (c.firstSentAt ? +c.firstSentAt : null), endAt = (c: Followed) => at(c.facts.signals.closed), startAt = (c: Followed) => +new Date(c.facts.createdAt); const hours = (a: number, b: number) => Math.max(0, (b - a) / 3600_000);
    const n = (v: View) => all.filter(VIEWS[v].is).length; const received = all.filter((c) => inside(startAt(c))), sent = all.filter((c) => inside(sentAt(c))), ended = all.filter((c) => c.facts.closed && inside(endAt(c))); const wins = ended.filter(won), losses = ended.filter(VIEWS.lost.is);
    const map = await this.svc.map(u), shown = map.people.filter((p) => p.work); const tasks = await this.prisma.followUpTask.count({ where: { tenantId, status: "COMPLETED", ...(days === null ? {} : { completedAt: { gte: new Date(from) } }), assigneeId: { in: shown.map((p) => p.id) } } });
    // Stages with the same key are the same stage in every workflow; the newest name is shown.
    const order = new Map<string, { key: string; name: string; tone: string; icon: string }>(); for (const c of [...all].reverse()) for (const s of c.version.stages) if (s.enabled) order.set(s.key, { key: s.key, name: s.name, tone: s.tone, icon: s.icon });
    const flow = await this.svc.standard(tenantId); for (const s of flow.stages) if (s.enabled) order.set(s.key, { key: s.key, name: s.name, tone: s.tone, icon: s.icon }); const keys = [...new Set([...flow.stages.filter((s) => s.enabled).map((s) => s.key), ...order.keys()])];
    const stages = keys.map((k) => {
      const per = received.map((c) => c.progress.stages.find((s) => s.key === k)).filter((s) => !!s), reached = per.filter((s) => s.state !== "pending"), done = per.filter((s) => s.state === "done"); const live = all.filter((c) => !c.facts.closed).map((c) => c.progress.stages.find((s) => s.key === k)).filter((s) => !!s);
      return { ...order.get(k)!, now: live.filter((s) => isOpenState(s.state)).length, delayed: live.filter((s) => s.state === "delayed").length, reached: reached.length, done: done.length, skipped: per.filter((s) => s.state === "skipped").length, rate: reached.length ? Math.round((done.length / reached.length) * 100) : null, hours: middle(done.map((s) => s.hours).filter((x): x is number => x !== null)) };
    });
    const zone = (await tatConfig(this.prisma, tenantId)).timezone; const first = days === null ? Math.min(+now - 90 * DAY, ...all.map(startAt)) : from, step = +now - first > 200 * DAY ? "month" : +now - first > 45 * DAY ? "week" : "day";
    const bucket = (t: number) => { const p = localParts(new Date(t), zone).date; if (step === "day") return p; if (step === "month") return `${p.slice(0, 7)}-01`; const d = new Date(`${p}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
    const trend = new Map<string, { day: string; received: number; sent: number; won: number; lost: number }>(); for (let t = first; t <= +now; t += DAY) { const k = bucket(t); if (!trend.has(k)) trend.set(k, { day: k, received: 0, sent: 0, won: 0, lost: 0 }); } const add = (t: number | null, f: "received" | "sent" | "won" | "lost") => { const b = t === null ? null : trend.get(bucket(t)); if (b) b[f]++; };
    for (const c of received) add(startAt(c), "received"); for (const c of sent) add(sentAt(c), "sent"); for (const c of wins) add(endAt(c), "won"); for (const c of losses) add(endAt(c), "lost");
    const turn = sent.map((c) => hours(startAt(c), sentAt(c)!)), decided = wins.length + losses.length;
    return {
      period, step, own: u.level === "member", now: { active: n("active"), unassigned: n("unassigned"), in_process: n("in_process"), approval: n("approval"), awaiting_client: n("awaiting_client"), negotiating: n("negotiating"), delayed: n("delayed"), blocked: n("blocked"), returned: n("returned") },
      inPeriod: { received: received.length, submitted: sent.length, won: wins.length, lost: losses.length, closed: ended.length, winRate: decided ? Math.round((wins.length / decided) * 100) : null, turnaround: average(turn), turnaroundMiddle: middle(turn), followUps: tasks },
      stages, trend: [...trend.values()], people: shown.filter((p) => !p.me || u.level !== "super" || p.work!.open || p.work!.approvals).map((p) => ({ id: p.id, name: p.name, role: p.role, photo: p.photo, ...p.work! })).sort((a, b) => b.percent - a.percent || b.approvals - a.approvals || a.name.localeCompare(b.name)),
      managers: u.level === "member" ? [] : await this.managers(tenantId, all, map.people.filter((p) => p.role === "ADMIN" && p.work)),
    };
  }
  /** What lies with the teams of each Bid Manager. A bid of a team with two managers counts for both. */
  private async managers(tenantId: string, all: Followed[], people: { id: string; name: string; photo: string | null; work: { approvals: number } | null }[]) {
    if (!people.length) return []; const { of } = await managersOf(this.prisma, tenantId); const open = all.filter((c) => !c.facts.closed);
    return people.map((p) => { const mine = open.filter((c) => of(c.bid?.workspaceId ?? c.row.workspaceId).includes(p.id)); return { id: p.id, name: p.name, photo: p.photo, open: mine.length, unassigned: mine.filter((c) => !c.row.assigneeId).length, delayed: mine.filter((c) => c.progress.delayed).length, approvals: p.work!.approvals }; }).sort((a, b) => b.open - a.open || a.name.localeCompare(b.name));
  }
}

const text = (n: number) => z.string().trim().max(n); const keysOf = z.array(z.string().min(1).max(120)).max(100).default([]);
const SCOPE = z.object({ industryKeys: keysOf, serviceKeys: keysOf, categories: keysOf });
const SAVE = z.object({ name: text(80).min(2, "Enter a name"), description: text(400).nullish(), scope: SCOPE, stages: z.array(z.record(z.string(), z.unknown())).min(1).max(40), note: text(400).nullish(), /** The version the page started from */ base: z.number().int().min(0) });

/** The stages of the organisation. Saving never changes a version: it adds the next one, for bids created from then on. */
@RequireFeature("process_config", "view")
@Controller("process/workflows")
export class ProcessConfigController {
  constructor(private prisma: PrismaService, private audit: AuditService, private cat: CatalogueService) {}

  @Get()
  async list(@CurrentUser() u: AuthUser) {
    const tenantId = u.tenantId as string; const list = await loadWorkflows(this.prisma, tenantId); const [bids, cat, cats] = await Promise.all([followed(this.prisma, tenantId, { archivedAt: null }, new Date(), list), this.cat.enabled(tenantId), this.prisma.masterItem.findMany({ where: { tenantId, list: "projectCategories", active: true }, select: { value: true }, orderBy: { value: "asc" } })]);
    const used = new Map<string | null, { all: number; open: number }>(); for (const b of bids) { const x = used.get(b.version.id) ?? { all: 0, open: 0 }; x.all++; if (!b.facts.closed) x.open++; used.set(b.version.id, x); }
    const people = new Map((await this.prisma.user.findMany({ where: { tenantId, id: { in: list.flatMap((w) => w.versions.map((v) => v.byId!)) } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
    const none = { all: 0, open: 0 }; const standard = { id: null, number: 0, at: null, note: null, by: null, scope: STANDARD.scope, stages: STANDARD_STAGES, bids: used.get(null) ?? none };
    return {
      workflows: list.map((w) => ({ id: w.id, name: w.name, description: w.description, isDefault: w.isDefault, archivedAt: w.archivedAt, versions: [...[...w.versions].reverse().map((v) => ({ id: v.id, number: v.number, at: v.at, note: v.note, by: people.get(v.byId!) ?? null, scope: v.scope, stages: v.stages, bids: used.get(v.id) ?? none })), ...(w.isDefault ? [standard] : [])] })), standard,
      options: { industries: cat.filter((c) => c.kind === "INDUSTRY").map((c) => ({ key: c.key, name: c.name })), services: cat.filter((c) => c.kind === "SERVICE").map((c) => ({ key: c.key, name: c.name })), categories: cats.map((c) => c.value), signals: Object.entries(PROCESS_SIGNALS).map(([key, s]) => ({ key, label: s.label, text: s.text, group: s.group })), info: Object.entries(PROCESS_INFO).map(([key, label]) => ({ key, label })), modules: Object.entries(PROCESS_MODULES).map(([key, x]) => ({ key, label: x.label })), icons: PROCESS_ICONS, tones: PROCESS_TONES },
    };
  }

  private async check(tenantId: string, b: z.infer<typeof SAVE>, isDefault: boolean, id?: string): Promise<{ stages: ProcessStage[]; scope: ProcessScope }> {
    const stages = cleanStages(b.stages); if (stages.length !== b.stages.length) throw new BadRequestException("Two stages have the same key, or a stage cannot be read. Reload the page and try again."); const bad = processProblems(stages); if (bad.length) throw new BadRequestException({ message: bad.join(" "), problems: bad });
    const scope = isDefault ? STANDARD.scope : b.scope; if (!isDefault && !scope.industryKeys.length && !scope.serviceKeys.length && !scope.categories.length) throw new BadRequestException("Choose at least one industry, service or project category this workflow is for");
    const same = (x: ProcessScope) => JSON.stringify([x.industryKeys, x.serviceKeys, x.categories].map((l) => [...l].sort())); for (const w of await loadWorkflows(this.prisma, tenantId)) { if (w.id === id || w.archivedAt) continue; if (w.name.toLowerCase() === b.name.toLowerCase()) throw new ConflictException("Another workflow has this name"); if (!isDefault && !w.isDefault && w.versions.length && same(w.versions.at(-1)!.scope) === same(scope)) throw new ConflictException(`"${w.name}" is already for the same bids`); }
    return { stages, scope };
  }

  @RequireFeature("process_config", "full")
  @Post()
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const { isDefault, ...b } = parse(SAVE.extend({ isDefault: z.boolean().default(false) }), body), tenantId = u.tenantId as string; const { stages, scope } = await this.check(tenantId, b, isDefault);
    try {
      const w = await this.prisma.processWorkflow.create({ data: { tenantId, name: b.name, description: b.description || null, isDefault, createdById: u.id, versions: { create: { number: 1, scope: scope as object, stages: stages as unknown as Prisma.InputJsonValue, note: b.note || null, createdById: u.id } } } });
      await this.audit.log(u, "process.workflow_created", { entityType: "process", entityId: w.id, after: { name: b.name, scope, stages: stages.map((s) => s.name) }, details: { name: b.name, note: b.note } }); return { id: w.id };
    } catch (e) { if ((e as { code?: string }).code === "P2002") throw new ConflictException("Somebody else just saved the standard process. Reload the page."); throw e; }
  }

  @RequireFeature("process_config", "full")
  @Put(":id")
  async save(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(SAVE, body), tenantId = u.tenantId as string; const w = (await loadWorkflows(this.prisma, tenantId)).find((x) => x.id === id); if (!w) throw new NotFoundException("Workflow not found"); if (w.archivedAt) throw new ConflictException("This workflow is retired. Take it back into use first."); const last = w.versions.at(-1);
    if ((last?.number ?? 0) !== b.base) throw new ConflictException("Somebody else saved a newer version in the meantime. Reload the page, then make your change again.");
    const { stages, scope } = await this.check(tenantId, b, w.isDefault, id); const changed = !last || JSON.stringify([last.stages, last.scope]) !== JSON.stringify([stages, scope]);
    try { await this.prisma.$transaction(async (tx) => { await tx.processWorkflow.update({ where: { id }, data: { name: b.name, description: b.description || null } }); if (changed) await tx.processVersion.create({ data: { workflowId: id, number: b.base + 1, scope: scope as object, stages: stages as unknown as Prisma.InputJsonValue, note: b.note || null, createdById: u.id } }); }); }
    catch (e) { if ((e as { code?: string }).code === "P2002") throw new ConflictException("Somebody else saved a newer version in the meantime. Reload the page, then make your change again."); throw e; }
    await this.audit.log(u, "process.workflow_changed", { entityType: "process", entityId: id, before: { name: w.name, version: last?.number, scope: last?.scope, stages: last?.stages }, after: { name: b.name, version: changed ? b.base + 1 : b.base, scope, stages }, details: { name: b.name, note: b.note } });
    return { id, version: changed ? b.base + 1 : b.base, changed };
  }

  /** Taken out of use for new bids. Bids that follow it go on as before, and nothing is deleted. */
  @RequireFeature("process_config", "full")
  @Delete(":id") retire(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.use(u, id, false); }
  @RequireFeature("process_config", "full")
  @Post(":id/restore") @HttpCode(200) back(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.use(u, id, true); }
  private async use(u: AuthUser, id: string, on: boolean) {
    const list = await loadWorkflows(this.prisma, u.tenantId as string), w = list.find((x) => x.id === id); if (!w) throw new NotFoundException("Workflow not found"); if (w.isDefault) throw new BadRequestException("Every organisation needs its standard process. Change its stages instead.");
    if (on && w.archivedAt) { const s = JSON.stringify(w.versions.at(-1)?.scope); const other = list.find((x) => x.id !== id && !x.archivedAt && !x.isDefault && (x.name.toLowerCase() === w.name.toLowerCase() || JSON.stringify(x.versions.at(-1)?.scope) === s)); if (other) throw new ConflictException(`"${other.name}" is already for the same bids`); }
    await this.prisma.processWorkflow.update({ where: { id }, data: on ? { archivedAt: null, ...(w.archivedAt ? { pauses: [...(w.pauses ?? []), { from: w.archivedAt, to: new Date() }] as unknown as Prisma.InputJsonValue } : {}) } : { archivedAt: w.archivedAt ?? new Date() } }); await this.audit.log(u, on ? "process.workflow_restored" : "process.workflow_retired", { entityType: "process", entityId: id, details: { name: w.name } }); return { id };
  }
}
