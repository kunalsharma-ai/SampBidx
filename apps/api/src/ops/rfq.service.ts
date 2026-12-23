import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { DUPLICATE_AT, duplicateScore, extractRfq, PRIORITIES, TERMINAL_STAGES, type DupInput, type RfqStage } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { FilesService } from "../files/files.service";
import { NotifyService } from "../notifications/notify.service";
import { WorkflowService } from "../workflows/workflows";
import type { AuthUser } from "../common/context";
import { z } from "../common/zod";
import { nextRef } from "../common/counters";
import { rfqWhere, workspaceScope } from "../common/scope";
import { assignOwner, openRfq, setRfqStage, textHash, type AssignInput } from "./flow";

const txt = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v === "" ? null : v));
const email = z.string().trim().toLowerCase().email("Enter a valid e-mail").nullable().optional().or(z.literal("").transform(() => null));

export const SPEC = z.object({
  sampleSize: z.number().int().min(0).max(10_000_000).nullable().optional(), audience: txt(2000), methodology: txt(500), ir: z.number().min(0).max(100).nullable().optional(), loi: z.number().min(0).max(600).nullable().optional(),
  targetCompletes: txt(1000), languages: txt(300), timeline: txt(500), notes: txt(5000),
});
export const RFQ_FIELDS = z.object({
  title: z.string().trim().min(3, "Give the RFQ a short title").max(200),
  clientId: z.string().uuid().nullable().optional(),
  source: z.enum(["MANUAL", "PASTE", "EMAIL", "UPLOAD", "API", "SAMPFORCE"]).default("MANUAL"),
  sourceText: z.string().max(200_000).optional().nullable(),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL"),
  dueAt: z.coerce.date().nullable().optional(),
  extracted: z.record(z.string(), z.unknown()).optional(),
  clientCompany: txt(200), contactName: txt(120), contactEmail: email, contactPhone: txt(40),
  countries: z.array(z.string().length(2).toUpperCase()).max(250).transform((v) => [...new Set(v)]).optional(), industry: txt(80), projectCategory: txt(80),
  receivedAt: z.coerce.date().optional(), projectStartAt: z.coerce.date().nullable().optional(), projectDuration: txt(80), description: txt(50_000),
  budget: z.union([z.string(), z.number()]).transform(String).refine((v) => /^\d{1,14}(\.\d{1,2})?$/.test(v), "Enter a number").nullable().optional(), currency: z.string().length(3).toUpperCase().nullable().optional(),
  emailSubject: txt(300), senderName: txt(120), senderEmail: email,
  internalDeadline: z.coerce.date().nullable().optional(), spec: SPEC.optional(), attachmentIds: z.array(z.string().uuid()).max(30).optional(),
});
export type RfqInput = z.infer<typeof RFQ_FIELDS>;
export interface DupHit { id: string | null; ref: string; title: string | null; score: number; reasons: string[]; owner: string | null; stage: string }

@Injectable()
export class RfqService {
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotifyService, private workflows: WorkflowService, private files: FilesService) {}

  /** Likely duplicates in the whole organisation. Someone who may not open the other RFQ learns its number and owner, not its content. */
  async duplicates(u: AuthUser, i: DupInput, exceptId?: string, db: Prisma.TransactionClient = this.prisma): Promise<DupHit[]> {
    const tenantId = u.tenantId as string;
    const since = new Date(Date.now() - 120 * 86400_000);
    const rows = await db.rfq.findMany({
      where: { tenantId, archivedAt: null, id: exceptId ? { not: exceptId } : undefined, OR: [{ createdAt: { gt: since } }, ...(i.textHash ? [{ textHash: i.textHash }] : [])] },
      select: { id: true, ref: true, title: true, clientId: true, contactEmail: true, senderEmail: true, textHash: true, countries: true, spec: true, dueAt: true, assigneeId: true, stage: true }, orderBy: { createdAt: "desc" }, take: 3000,
    });
    const hits = rows.map((r) => ({ r, ...duplicateScore(i, { title: r.title, clientId: r.clientId, clientEmail: r.contactEmail ?? r.senderEmail, textHash: r.textHash, countries: r.countries, sampleSize: (r.spec as { sampleSize?: number }).sampleSize, dueAt: r.dueAt }) }))
      .filter((h) => h.score >= DUPLICATE_AT).sort((a, b) => b.score - a.score).slice(0, 5);
    if (!hits.length) return [];
    const visible = new Set((await db.rfq.findMany({ where: await rfqWhere(this.prisma, u, { id: { in: hits.map((h) => h.r.id) } }), select: { id: true } })).map((x) => x.id));
    const names = new Map((await db.user.findMany({ where: { id: { in: hits.map((h) => h.r.assigneeId).filter(Boolean) as string[] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    return hits.map((h) => ({ id: visible.has(h.r.id) ? h.r.id : null, ref: h.r.ref, title: visible.has(h.r.id) ? h.r.title : null, score: h.score, reasons: h.reasons, owner: h.r.assigneeId ? names.get(h.r.assigneeId) ?? null : null, stage: h.r.stage }));
  }

  dupInput(b: Partial<RfqInput>): DupInput {
    return { title: b.title ?? "", clientId: b.clientId, clientEmail: b.contactEmail ?? b.senderEmail, textHash: textHash(b.sourceText), countries: b.countries ?? [], sampleSize: b.spec?.sampleSize, dueAt: b.dueAt };
  }

  private async checkRefs(u: AuthUser, b: Partial<RfqInput>) {
    if (b.clientId && !(await this.prisma.company.findFirst({ where: { id: b.clientId, tenantId: u.tenantId as string } }))) throw new BadRequestException("Client not found");
  }

  data(b: Partial<RfqInput>) {
    const { source: _s, extracted: _e, spec, attachmentIds: _a, ...rest } = b;
    return { ...rest, ...(spec ? { spec: spec as object } : {}), ...(b.sourceText !== undefined ? { textHash: textHash(b.sourceText) } : {}) };
  }

  /** Every new RFQ made in the app: typed in, pasted, imported or taken from the inbox. */
  async create(u: AuthUser, b: RfqInput, o: { confirmDuplicate: boolean; quiet?: boolean }) {
    const tenantId = u.tenantId as string;
    await this.checkRefs(u, b);
    const ex = b.sourceText ? extractRfq(b.sourceText) : null;
    const extracted = ex ? { ...ex, ...(b.extracted ?? {}) } : b.extracted ?? {};
    if (!b.countries?.length && ex?.countries?.length) b.countries = ex.countries.map((c) => c.value);
    const attachmentIds = await this.files.ownIds(u, "rfq", b.attachmentIds);
    const mine = u.level === "executive";
    const r = await this.prisma.$transaction(async (tx) => {
      // One at a time per organisation, so that two people entering the same request at once are both checked.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`rfq-create:${tenantId}`}))`;
      const dups = await this.duplicates(u, this.dupInput(b), undefined, tx);
      if (dups.length && !o.confirmDuplicate) {
        const d = dups[0];
        throw new BadRequestException({ message: `This looks like ${d.ref}${d.title ? ` "${d.title}"` : ""}${d.owner ? `, handled by ${d.owner}` : ""}`, duplicate: { id: d.id, ref: d.ref, title: d.title }, duplicates: dups });
      }
      const dupId = dups.length ? (await tx.rfq.findUnique({ where: { tenantId_ref: { tenantId, ref: dups[0].ref } }, select: { id: true } }))?.id : null;
      const ref = await nextRef(tx, tenantId, "rfq", "RFQ");
      const made = await tx.rfq.create({
        data: {
          ...this.data(b), title: b.title, tenantId, ref, source: b.source, extracted: extracted as object, ownerId: u.id, createdById: u.id, workspaceId: u.workspaceId, attachmentIds,
          assigneeId: mine ? u.id : null, assignedAt: mine ? new Date() : null, stage: mine ? "REQUIREMENT_ANALYSIS" : "REGISTERED", status: mine ? "IN_PROGRESS" : "NEW", duplicateOf: dupId ?? null,
        },
      });
      await openRfq(tx, made, u.id, b.source === "PASTE" || b.source === "EMAIL" ? "Transferred from an e-mail" : b.source === "UPLOAD" ? "Imported from a file" : "Entered by hand");
      return made;
    }, { timeout: 20_000 });
    await this.audit.log(u, "rfq.created", { entityType: "rfq", entityId: r.id, details: { ref: r.ref, title: r.title, source: b.source, duplicateOf: r.duplicateOf ?? undefined } });
    void this.workflows.emit(r.tenantId, "rfq.created", { rfqId: r.id });
    if (!o.quiet) await this.notify.send((await this.managers(tenantId, u.workspaceId)).filter((x) => x !== u.id), { category: "rfq_received", type: "rfq.received", params: { ref: r.ref, title: r.title }, link: `/rfqs/${r.id}`, tenantId });
    return r;
  }

  /** The people who run bidding for a workspace: its Bid Managers and the Super Workspace administrators. */
  async managers(tenantId: string, workspaceId: string | null | undefined) {
    const ids = new Set(await this.notify.superAdmins(tenantId));
    if (workspaceId) {
      const ws = await this.prisma.workspace.findFirst({ where: { id: workspaceId, tenantId } });
      const mgr = ws?.type === "MANAGER" ? ws.id : ws?.parentId;
      if (mgr) for (const x of await this.prisma.user.findMany({ where: { tenantId, workspaceId: mgr, status: "ACTIVE" }, select: { id: true } })) ids.add(x.id);
    }
    return [...ids];
  }

  async load(u: AuthUser, id: string) {
    const r = await this.prisma.rfq.findFirst({ where: await rfqWhere(this.prisma, u, { id }) });
    if (!r) throw new NotFoundException("RFQ not found");
    return r;
  }

  async update(u: AuthUser, id: string, b: Partial<RfqInput> & { version?: number; reason?: string }) {
    const r = await this.load(u, id);
    await this.checkRefs(u, b);
    const { version, reason, ...fields } = b;
    const clean = Object.fromEntries(Object.entries(this.data(fields)).filter(([, v]) => v !== undefined));
    // The client's deadline and the priority steer everyone's work, so changing them needs a reason once the RFQ is being worked on.
    const sensitive = [fields.dueAt !== undefined && +(fields.dueAt ?? 0) !== +(r.dueAt ?? 0), fields.priority !== undefined && fields.priority !== r.priority];
    if (sensitive.some(Boolean) && r.assigneeId && !reason) throw new BadRequestException({ message: "Give a reason for changing the deadline or priority", fields: [{ path: "reason", message: "Required" }] });
    if (fields.priority !== undefined && fields.priority !== r.priority && u.level === "executive") throw new ForbiddenException("A Bid Manager sets the priority");
    if (fields.spec) clean.spec = { ...(r.spec as object), ...fields.spec };
    const before = Object.fromEntries(Object.keys(clean).filter((k) => k !== "textHash").map((k) => [k, k === "sourceText" ? "(earlier text)" : (r as Record<string, unknown>)[k]]));
    const done = await this.prisma.rfq.updateMany({ where: { id, ...(version ? { version } : {}) }, data: { ...clean, ...(fields.extracted ? { extracted: fields.extracted as object } : {}), version: { increment: 1 } } });
    if (!done.count) throw new ConflictException("Someone else saved this RFQ in the meantime. Reload it, then make your change again.");
    const after = Object.fromEntries(Object.keys(before).map((k) => [k, k === "sourceText" ? "(updated)" : clean[k]]));
    await this.audit.log(u, "rfq.updated", { entityType: "rfq", entityId: id, before, after, details: { fields: Object.keys(before), reason } });
    if (sensitive.some(Boolean) && r.assigneeId && r.assigneeId !== u.id) await this.notify.send([r.assigneeId], { category: "deadline", type: sensitive[1] ? "rfq.priority" : "rfq.deadline", params: { ref: r.ref, reason }, link: `/rfqs/${id}`, tenantId: r.tenantId });
    return this.prisma.rfq.findUniqueOrThrow({ where: { id } });
  }

  async moveStage(u: AuthUser, id: string, to: RfqStage, note?: string) {
    const r = await this.load(u, id);
    await this.prisma.$transaction(async (tx) => {
      const same = await tx.rfq.updateMany({ where: { id, stage: r.stage }, data: { version: { increment: 1 } } });
      if (!same.count) throw new ConflictException("Someone just moved this RFQ. Reload and try again.");
      await setRfqStage(tx, id, r.stage, to, u.id, note);
    });
    await this.audit.log(u, "rfq.stage_changed", { entityType: "rfq", entityId: id, before: { stage: r.stage }, after: { stage: to }, details: { note } });
    if (TERMINAL_STAGES.includes(to)) {
      const to2 = [...(await this.managers(r.tenantId, r.workspaceId)), r.assigneeId ?? ""].filter((x) => x && x !== u.id);
      await this.notify.send(to2, { category: "bid_status", type: "rfq.closed", params: { ref: r.ref, stage: to.toLowerCase().replace("_", " "), reason: note }, link: `/rfqs/${id}`, tenantId: r.tenantId });
    }
    return this.prisma.rfq.findUniqueOrThrow({ where: { id } });
  }

  /** Checks that a person may receive work from this manager. */
  async target(u: AuthUser, userId: string) {
    const t = await this.prisma.user.findFirst({ where: { id: userId, tenantId: u.tenantId as string, status: "ACTIVE", tenantRole: "MEMBER", workspace: { archivedAt: null } }, select: { id: true, name: true, workspaceId: true } });
    if (!t) throw new BadRequestException("That person is not active in your organisation");
    const scope = await workspaceScope(this.prisma, u);
    if (scope && !scope.includes(t.workspaceId ?? "")) throw new ForbiddenException("You can only assign to people in your own team");
    return t;
  }

  async assign(u: AuthUser, id: string, userId: string, o: AssignInput) {
    const r = await this.load(u, id);
    if (TERMINAL_STAGES.includes(r.stage as RfqStage)) throw new ConflictException(`${r.ref} is closed`);
    const t = await this.target(u, userId);
    if (o.priority && !(PRIORITIES as readonly string[]).includes(o.priority)) throw new BadRequestException("Unknown priority");
    const res = await this.prisma.$transaction((tx) => assignOwner(tx, id, t, u.id, o));
    const moved = res.previous && res.previous !== t.id;
    await this.audit.log(u, moved ? "rfq.reassigned" : "rfq.assigned", { entityType: "rfq", entityId: id, before: { assigneeId: res.previous }, after: { assigneeId: t.id }, details: { to: t.name, deadline: o.deadline, priority: o.priority, reason: o.reason } });
    if (t.id !== u.id) await this.notify.send([t.id], { category: "rfq_assigned", type: "rfq.assigned", params: { ref: r.ref, title: r.title, deadline: o.deadline }, link: `/rfqs/${id}`, tenantId: r.tenantId });
    if (moved && res.previous !== u.id) await this.notify.send([res.previous as string], { category: "rfq_assigned", type: "rfq.moved", params: { ref: r.ref, to: t.name }, tenantId: r.tenantId });
    return t;
  }

  async remind(r: { id: string; ref: string; assigneeId: string | null; dueAt: Date | null; tenantId: string }, by: AuthUser) {
    if (r.assigneeId) await this.notify.send([r.assigneeId], { category: "deadline", type: "rfq.reminder", params: { ref: r.ref, from: by.name, dueAt: r.dueAt }, link: `/rfqs/${r.id}`, tenantId: r.tenantId, priority: "high" });
  }
}
