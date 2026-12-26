import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { DELAY_CAUSES, DUTIES, DUTY_KEYS, judge, REPORTABLE_CAUSES, stageLabel, TERMINAL_STAGES, WORK_CATEGORIES, workTime, type DelayCause, type Duty } from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import { can, mayDo, type AuthUser } from "../common/context";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { PrismaService } from "../common/prisma.service";
import { workspaceScope } from "../common/scope";
import { parse, z } from "../common/zod";
import { NotifyService } from "../notifications/notify.service";
import { opsSettings } from "../ops/settings";
import { dueFor, dutyEvidence, holders, loadFacts, type Deal } from "./facts";
import { ProductivityService } from "./productivity.service";

const uid = z.string().uuid(), words = (max: number) => z.string().trim().max(max);
/** Duties a Super Admin can have as well: they decide and answer questions, but receive no bids. */
const LEADING: Duty[] = ["MANAGER", "REVIEW", "APPROVE", "RESEARCH", "FINANCE"];

/** Who did what on one bid. Everything is read from recorded steps; responsibilities are the only thing people enter here. */
@RequireFeature("emp_contribution", "view")
@Controller("productivity")
export class ContributionController {
  constructor(private prisma: PrismaService, private svc: ProductivityService, private audit: AuditService, private notify: NotifyService) {}

  @Get("bids/:id/contribution")
  async contribution(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const t = u.tenantId as string, only = await this.svc.deal(u, id), r = await this.svc.rules(t); const f = await loadFacts(this.prisma, { tenantId: t, since: new Date(0), policy: r.policy, cal: r.cal, now: r.now, only }); const d = f.deals.get(only.id); if (!d) throw new NotFoundException("Bid not found");
    const [owner, first, stages] = await Promise.all([
      d.relationshipOwnerId ? this.prisma.relationshipOwner.findFirst({ where: { id: d.relationshipOwnerId, tenantId: t }, select: { id: true, name: true, designation: true, userId: true } }) : null,
      d.relationshipOwnerId ? this.prisma.ownershipChange.findMany({ where: { tenantId: t, OR: [{ entityType: "DEAL", entityId: d.id }, ...(d.clientId ? [{ entityType: "CLIENT", entityId: d.clientId }] : [])] }, orderBy: { at: "desc" }, select: { entityType: true, from: true, at: true, shares: true } }) : [],
      opsSettings(this.prisma, t),
    ]);
    const chain = holders(d), m = d.moments; const ids = new Set<string>([...d.assignments.map((a) => a.userId), ...d.duties.map((x) => x.userId), ...d.steps.map((s) => s.uid), ...[...f.followUps.values()].map((x) => x.uid), ...[m.quoteStartBy, m.quoteReadyBy, m.approvedBy, m.sentBy, m.closedBy].filter((x): x is string => !!x)]);
    const face = await this.svc.faces(t, [...ids, owner?.userId, d.createdById, ...d.assignments.map((a) => a.byId), ...d.duties.flatMap((x) => [x.assignedById, x.completedById]), ...d.reasons.flatMap((x) => [x.createdById, x.decidedById])]);
    const closed = (TERMINAL_STAGES as string[]).includes(d.stage), manage = mayDo(u, "rfq_assignment", "manage"), seesAll = u.level !== "member"; const label = (s: string) => stageLabel(s, stages.stages);
    const acquired = first.find((x) => x.entityType === "CLIENT" && (x.shares as { ownerId?: string }[]).some((s) => s.ownerId === d.relationshipOwnerId));

    const people = [...ids].filter((x) => face(x)).map((id) => {
      const tasks = f.tasks.filter((x) => x.uid === id), steps = d.steps.filter((s) => s.uid === id), held = chain.filter((a) => a.userId === id), judged = tasks.map((x) => ({ x, j: judge(x, r.now, r.cal) })); const bids = judged.filter((y) => y.x.kind === "BID"), main = bids.at(-1), open = judged.filter((y) => y.j.state === "OPEN"), done = judged.filter((y) => y.j.state === "DONE");
      const team = d.assignments.filter((a) => a.userId === id && a.role !== "OWNER"), duties = d.duties.filter((x) => x.userId === id); const given = [...held.map((a) => a.at), ...team.map((a) => a.at), ...duties.map((x) => x.assignedAt)].sort((a, b) => +a - +b)[0] ?? null;
      const recorded = [m.quoteStartBy === id && m.quoteStart, m.quoteReadyBy === id && m.quoteReady, m.approvedBy === id && m.approved, m.sentBy === id && m.sent, m.closedBy === id && m.closed, ...steps.map((s) => s.first)].filter((x): x is Date => !!x).sort((a, b) => +a - +b);
      const now = [...(chain.at(-1)?.userId === id && !chain.at(-1)!.endedAt ? ["Execution owner"] : held.length ? ["Earlier execution owner"] : []), ...duties.filter((x) => !x.endedAt).map((x) => DUTIES[x.duty].label), ...new Set(team.filter((a) => !a.endedAt).map((a) => ({ COLLABORATOR: "Collaborator", BACKUP: "Backup", VIEWER: "Viewer" })[a.role] ?? a.role))]; const open_ = seesAll || id === u.id;
      return {
        person: face(id)!, roles: [...new Set(now)], assignedAt: given, startedAt: recorded[0] ?? null, lastAt: [...steps.map((s) => s.last), ...recorded].sort((a, b) => +b - +a)[0] ?? null, tasksDone: done.length, tasksOpen: open.length,
        work: steps.map((s) => ({ category: s.category, label: WORK_CATEGORIES[s.category], n: s.n, first: s.first, last: s.last })).sort((a, b) => b.n - a.n),
        did: [m.quoteStartBy === id && { key: "quoteStart", label: "Entered the first prices", at: m.quoteStart }, m.quoteReadyBy === id && { key: "quoteReady", label: "Sent the quotation for approval", at: m.quoteReady }, m.approvedBy === id && { key: "approved", label: "Approved the quotation", at: m.approved }, m.sentBy === id && { key: "sent", label: "Sent the quotation to the client", at: m.sent }, m.closedBy === id && { key: "closed", label: "Closed the bid", at: m.closed }].filter((x): x is { key: string; label: string; at: Date } => !!x),
        /** How long the bid was with the person. Time spent working is not measured. */ heldMinutes: held.length ? bids.reduce((n, y) => n + y.j.netMinutes, 0) : null, waitedMinutes: bids.reduce((n, y) => n + y.j.blockedMinutes, 0),
        followUps: [...f.followUps.values()].filter((x) => x.uid === id).reduce((n, x) => ({ done: n.done + +(x.status === "COMPLETED"), open: n.open + +["PENDING", "RESCHEDULED", "PAUSED"].includes(x.status) }), { done: 0, open: 0 }),
        completedAt: main?.j.state === "DONE" ? main.x.doneAt : !bids.length && done.length && !open.length ? done.map((y) => y.x.doneAt!).sort((a, b) => +b - +a)[0] : null, dueAt: main?.x.dueAt ?? null,
        // Whether a colleague was late is for the person and those who lead, not for everybody on the bid.
        result: open_ && main ? { state: main.j.state, delay: main.j.delay, lateMinutes: main.j.lateMinutes } : null,
      };
    }).filter((p) => p.roles.length || p.startedAt || p.assignedAt).sort((a, b) => +(a.assignedAt ?? a.startedAt ?? 0) - +(b.assignedAt ?? b.startedAt ?? 0));

    const latest = (duty: Duty): { id: string; at: Date }[] => { const x = (id: string | null, at: Date | null) => (id && at ? [{ id, at }] : []); switch (duty) { case "EXECUTIVE": { const a = chain.at(-1); return a && !a.endedAt ? [{ id: a.userId, at: a.at }] : []; } case "QUOTE": return x(m.quoteStartBy, m.quoteStart); case "APPROVE": return x(m.approvedBy, m.approved); case "SEND": return x(m.sentBy, m.sent); case "COMPLETE": return x(m.closedBy, m.closed); case "REVIEW": return [...new Map(d.reviewers.map((v) => [v.userId, { id: v.userId, at: v.at }])).values()]; case "FOLLOW_UP": return [...new Map([...f.followUps.values()].filter((v) => v.status === "COMPLETED" && v.completedAt).map((v) => [v.uid, { id: v.uid, at: v.completedAt! }])).values()]; default: return []; } };
    const execution = DUTY_KEYS.map((duty) => {
      const rows = d.duties.filter((x) => x.duty === duty).map((x) => ({ id: x.id, person: face(x.userId), by: face(x.assignedById)?.name ?? null, at: x.assignedAt, dueAt: x.dueAt, note: x.note, completedAt: x.completedAt ?? dutyEvidence(d, duty, x.userId, x.assignedAt), completedBy: face(x.completedById)?.name ?? null, endedAt: x.endedAt, endReason: x.endReason, mine: x.userId === u.id }));
      const named = new Set(rows.filter((x) => !x.endedAt).map((x) => x.person?.id)); return { duty, ...DUTIES[duty], people: rows.filter((x) => !x.endedAt), earlier: rows.filter((x) => x.endedAt), recorded: latest(duty).filter((x) => !named.has(x.id) && face(x.id)).map((x) => ({ person: face(x.id)!, at: x.at })) };
    });

    const at = [["received", "Request received", d.receivedAt, null], ["assigned", "Assigned", chain[0]?.at ?? null, chain[0]?.byId ?? null], ["started", "Work started", people.map((p) => p.startedAt).filter((x): x is Date => !!x && !!chain[0] && x >= chain[0].at).sort((a, b) => +a - +b)[0] ?? null, null], ["quoteStart", "Quotation started", m.quoteStart, m.quoteStartBy], ["quoteReady", "Sent for approval", m.quoteReady, m.quoteReadyBy], ["approved", "Approved", m.approved, m.approvedBy], ["sent", m.sentHow === "EMAIL" ? "E-mailed to the client" : "Submitted to the client", m.sent, m.sentBy], ["closed", closed ? label(d.stage) : "Closed", m.closed, m.closedBy]] as [string, string, Date | null, string | null][];
    let last: Date | null = null; const timeline = at.map(([key, text, when, by]) => { const minutes: number | null = when && last && when >= last ? workTime(last, when, r.cal) : null; if (when && (!last || when > last)) last = when; return { key, label: text, at: when, by: face(by)?.name ?? null, minutes }; });
    const mine = f.tasks.filter((x) => x.uid === u.id && x.kind !== "FOLLOW_UP");
    return {
      id: d.id, ref: d.ref, title: d.title, stage: label(d.stage), closed, timezone: r.tz, unproven: d.unproven, complexity: d.points,
      relationship: owner ? { name: owner.name, designation: owner.designation, photo: face(owner.userId)?.photo ?? null, userId: owner.userId, code: face(owner.userId)?.code ?? null, since: acquired?.from ?? acquired?.at ?? null } : null,
      assignments: chain.map((a, i) => { const after = chain[i + 1]; return { id: a.id, person: face(a.userId), by: a.byId ? face(a.byId)?.name ?? null : null, own: a.byId === a.userId, at: a.at, openedAt: a.openedAt, dueAt: dueFor(d, a, r.cal), deadline: a.deadline, priority: a.priority, instructions: a.instructions, endedAt: a.endedAt, reason: a.endedAt ? a.endReason : null, movedTo: after ? face(after.userId)?.name ?? null : null, movedBy: after?.byId ? face(after.byId)?.name ?? null : null }; }),
      execution, people, timeline, waits: d.waits.filter((w) => w.cause !== "APPROVAL" || !w.to || workTime(w.from, w.to, r.cal) >= 1).map((w) => ({ ...w, label: DELAY_CAUSES[w.cause].label })),
      reasons: d.reasons.filter((x) => seesAll || x.userId === u.id).map((x) => ({ id: x.id, person: face(x.userId)?.name ?? null, mine: x.userId === u.id, cause: DELAY_CAUSES[x.cause].label, external: DELAY_CAUSES[x.cause].external, comment: x.comment, from: x.fromAt, to: x.toAt, status: x.status, decidedBy: face(x.decidedById)?.name ?? null, note: x.decisionNote, at: x.createdAt })),
      can: { duties: manage && !closed, reason: mine.length > 0 && mayDo(u, "emp_perf", "view"), done: d.duties.filter((x) => !x.endedAt && !x.completedAt && (x.userId === u.id || manage)).map((x) => x.id) },
      choices: manage && !closed ? await this.choices(u, d) : [], causes: REPORTABLE_CAUSES.map((k) => ({ key: k, label: DELAY_CAUSES[k as DelayCause].label })),
    };
  }
  /** People who can get a responsibility: the own teams, whoever is on the bid already, and those who lead. */
  private async choices(u: AuthUser, d?: Deal) {
    const scope = await workspaceScope(this.prisma, u); const l = await this.prisma.user.findMany({ where: { tenantId: u.tenantId, status: "ACTIVE", deletedAt: null, activatedAt: { not: null }, ...(scope ? { OR: [{ workspaceId: { in: scope } }, { id: { in: [u.id, ...(d?.assignments.map((a) => a.userId) ?? [])] } }, { role: { in: ["ADMIN", "SUPER_ADMIN"] } }] } : {}) }, select: { id: true, name: true, title: true, role: true }, orderBy: { name: "asc" }, take: 2000 });
    return l.map((x) => ({ id: x.id, name: x.name, title: x.title, leads: x.role !== "MEMBER", super: x.role === "SUPER_ADMIN" }));
  }

  @RequireFeature("rfq_assignment", "edit")
  @Post("bids/:id/duties")
  async give(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ duty: z.enum(DUTY_KEYS as [Duty, ...Duty[]]), userId: uid, dueAt: z.coerce.date().nullish(), note: words(300).nullish() }), body); const t = u.tenantId as string; this.section(u); const only = await this.svc.deal(u, id);
    if (b.dueAt && b.dueAt < new Date()) throw new BadRequestException({ message: "The date is in the past", fields: [{ path: "dueAt", message: "Choose a later date" }] });
    const r = await this.prisma.rfq.findFirst({ where: { id: only.id, tenantId: t }, select: { id: true, ref: true, title: true, stage: true, assigneeId: true, priority: true, bids: { select: { id: true, ref: true }, take: 1, orderBy: { createdAt: "asc" } } } }); const old = r ? null : await this.prisma.bid.findFirstOrThrow({ where: { id: only.id, tenantId: t }, select: { ref: true, title: true, ownerId: true, status: true } });
    if (r ? (TERMINAL_STAGES as string[]).includes(r.stage) : ["won", "partially_won", "converted_to_project", "lost", "cancelled", "no_bid"].includes(old!.status)) throw new ConflictException("This bid is closed. Its history is not changed any more");
    const who = (await this.choices(u)).find((x) => x.id === b.userId) ?? (r?.assigneeId === b.userId || old?.ownerId === b.userId ? { id: b.userId, name: "", super: false } : null); if (!who) throw new ForbiddenException("You can only choose active people of your own team, or those who lead");
    if (who.super && !LEADING.includes(b.duty)) throw new BadRequestException("Super Admins decide and answer questions, but do not process bids");
    const row = await this.prisma.$transaction(async (tx) => {
      const made = await tx.bidDuty.create({ data: { tenantId: t, dealId: only.id, duty: b.duty, userId: b.userId, assignedById: u.id, dueAt: b.dueAt ?? null, note: b.note || null } }).catch((e: unknown) => { if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new ConflictException("This person already has this responsibility"); throw e; });
      // Somebody who is responsible for a part has to be able to open the bid.
      const member = await tx.user.findFirst({ where: { id: b.userId, role: { not: "SUPER_ADMIN" } }, select: { id: true } });
      if (r && member && r.assigneeId !== b.userId && !(await tx.rfqAssignment.findFirst({ where: { rfqId: r.id, userId: b.userId, endedAt: null }, select: { id: true } }))) await tx.rfqAssignment.create({ data: { tenantId: t, rfqId: r.id, userId: b.userId, role: "COLLABORATOR", assignedById: u.id, priority: r.priority, deadline: b.dueAt ?? null, instructions: b.note || null } });
      return made;
    });
    const ref = r?.bids[0]?.ref ?? r?.ref ?? old!.ref; await this.audit.log(u, "bid.duty_given", { entityType: r ? "rfq" : "bid", entityId: only.id, details: { duty: DUTIES[b.duty].label, userId: b.userId, dueAt: b.dueAt ?? null, note: b.note ?? null } });
    if (b.userId !== u.id) await this.notify.send([b.userId], { category: "rfq_assigned", type: "bid.duty_given", params: { ref, title: r?.title ?? old!.title, from: u.name, duty: DUTIES[b.duty].label }, link: r ? (r.bids[0] ? `/bids/${r.bids[0].id}` : `/rfqs/${r.id}`) : `/bids/${only.id}`, tenantId: t });
    this.svc.forget(t); return { id: row.id };
  }
  private section(u: AuthUser) { if (!can(u, "emp_contribution")) throw new ForbiddenException("You do not have access to this feature"); }
  private async duty(u: AuthUser, id: string) { this.section(u); const x = await this.prisma.bidDuty.findFirst({ where: { id, tenantId: u.tenantId as string } }); if (!x) throw new NotFoundException("Responsibility not found"); await this.svc.deal(u, x.dealId); if (x.endedAt) throw new ConflictException("This responsibility has already ended"); return x; }

  /** Ends a responsibility. The row stays: it belongs to the history of the bid. */
  @RequireFeature("rfq_assignment", "edit")
  @Post("duties/:id/end")
  async end(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ reason: words(300).min(3, "Write a short reason") }), body), x = await this.duty(u, id);
    const n = await this.prisma.bidDuty.updateMany({ where: { id, endedAt: null }, data: { endedAt: new Date(), endedById: u.id, endReason: b.reason } }); if (!n.count) throw new ConflictException("This responsibility has already ended");
    await this.log(u, x.dealId, "bid.duty_ended", { duty: DUTIES[x.duty as Duty].label, userId: x.userId, reason: b.reason }); this.svc.forget(x.tenantId); return { ok: true };
  }
  @Post("duties/:id/done")
  async done(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const x = await this.duty(u, id); if (x.userId !== u.id && !mayDo(u, "rfq_assignment", "manage")) throw new ForbiddenException("Only the person responsible or whoever assigns bids can mark this as finished");
    const n = await this.prisma.bidDuty.updateMany({ where: { id, endedAt: null, completedAt: null }, data: { completedAt: new Date(), completedById: u.id } }); if (!n.count) throw new ConflictException("This is already marked as finished");
    await this.log(u, x.dealId, "bid.duty_done", { duty: DUTIES[x.duty as Duty].label, userId: x.userId }); this.svc.forget(x.tenantId); return { ok: true };
  }
  private async log(u: AuthUser, dealId: string, action: string, details: Record<string, unknown>) { const r = await this.prisma.rfq.findFirst({ where: { id: dealId, tenantId: u.tenantId as string }, select: { id: true } }); await this.audit.log(u, action, { entityType: r ? "rfq" : "bid", entityId: dealId, details }); }
}
