import { teamAdmins } from "../common/organisation";
import { hasIndustry } from "../ops/query";
import { WriteRule } from "../ops/ownership.guard";
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { addInterval, classifyReply, DEFAULT_SEQUENCE, FOLLOWUP_MODE_LABEL, FOLLOWUP_TARGET_LABEL, REMARK_KINDS, REMARK_LABEL, REPLY_LABEL, REPLY_SUGGESTION, type FollowUpStep, mailTable } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { NotifyService } from "../notifications/notify.service";
import { SmtpService } from "../smtp/smtp.service";
import { FilesService } from "../files/files.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { unreachable } from "../bids/recipients";
import { bidWhere } from "../common/scope";
import { FollowUpsService, type MailDraft } from "./followups.service";
import { PlansService, type PlanStep } from "./plans.service";
import { WorkflowService } from "../workflows/workflows";

const step = z.object({ after: z.number().min(0).max(365), unit: z.enum(["hours", "days", "business_days", "weeks"]), subject: z.string().max(250).optional(), body: z.string().max(20000).optional(), templateId: z.string().uuid().nullish(), attachPdf: z.boolean().optional(), prices: z.boolean().optional(), visual: z.string().max(40).optional() });
const seqBody = z.object({
  target: z.enum(["CLIENT", "VENDOR_INVITE", "PURCHASE_ORDER", "APPROVAL"]).default("CLIENT"), bidId: z.string().uuid().nullish(), targetId: z.string().uuid().nullish(),
  mode: z.enum(["AUTO", "SEMI", "MANUAL", "REMINDER"]).default("AUTO"), steps: z.array(step).min(1).max(12).optional(), continuous: z.boolean().optional(),
  maxAttempts: z.number().int().min(1).max(20).optional(), reviewAfter: z.number().int().min(0).max(20).optional(), recipients: z.array(z.string().email()).max(10).optional(), replace: z.boolean().optional(),
});
const filters = z.object({
  bidIds: z.array(z.string().uuid()).max(500).optional(), clientIds: z.array(z.string().uuid()).max(200).optional(), clientGroup: z.string().max(80).optional(), country: z.string().max(3).optional(),
  industry: z.string().max(80).optional(), category: z.array(z.string()).max(4).optional(), ownerIds: z.array(z.string().uuid()).max(100).optional(), workspaceIds: z.array(z.string().uuid()).max(100).optional(),
  sentFrom: z.string().max(30).optional(), sentTo: z.string().max(30).optional(), minDaysSinceSent: z.number().int().min(0).max(3650).optional(), unansweredOnly: z.boolean().default(true),
});
const remarkBody = z.object({
  kind: z.enum(REMARK_KINDS), text: z.string().min(1).max(20000), tags: z.array(z.string().max(40)).max(10).default([]), mentions: z.array(z.string().uuid()).max(20).default([]),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL"), nextActionAt: z.string().max(30).nullish(), attachmentIds: z.array(z.string().uuid()).max(10).default([]), clientVisible: z.boolean().default(false),
});

@Controller()
export class FollowUpsController {
  constructor(private prisma: PrismaService, private svc: FollowUpsService, private audit: AuditService, private notify: NotifyService, private smtp: SmtpService, private files: FilesService, private workflows: WorkflowService, private plans: PlansService) {}
  private tid(u: AuthUser) { return u.tenantId as string; }

  private async sequences(u: AuthUser, where: Record<string, unknown> = {}) {
    const bids = await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u, { archivedAt: null }), select: { id: true, ref: true, title: true, status: true, client: { select: { id: true, name: true } } } });
    const map = new Map(bids.map((b) => [b.id, b]));
    const rows = await this.prisma.followUpSequence.findMany({ where: { tenantId: this.tid(u), OR: [{ bidId: { in: [...map.keys()] } }, { createdById: u.id }], ...where }, orderBy: [{ status: "asc" }, { nextAt: "asc" }], include: { events: { orderBy: { at: "desc" }, take: 20 } }, take: 500 });
    return rows.map((s) => ({ ...s, bid: s.bidId ? map.get(s.bidId) ?? null : null, targetLabel: FOLLOWUP_TARGET_LABEL[s.target as keyof typeof FOLLOWUP_TARGET_LABEL] }));
  }
  private async mine(u: AuthUser, id: string) {
    const s = (await this.sequences(u, { id }))[0];
    if (!s) throw new NotFoundException("Follow-up not found");
    const edit = s.target === "CLIENT" ? can(u, "follow_ups", "edit") : s.target === "APPROVAL" ? can(u, "bids", "edit") : can(u, "procurement", "edit");
    if (!edit) throw new ForbiddenException("You cannot change this follow-up");
    return s;
  }

  @RequireFeature("follow_ups", "view")
  @Get("followups")
  async list(@CurrentUser() u: AuthUser, @Query("status") status?: string, @Query("target") target?: string) {
    const rows = await this.sequences(u, { ...(status ? { status } : {}), ...(target ? { target } : {}) });
    const counts = rows.reduce<Record<string, number>>((a, s) => ((a[s.status] = (a[s.status] ?? 0) + 1), a), {});
    return { rows, counts, defaults: DEFAULT_SEQUENCE, modes: FOLLOWUP_MODE_LABEL, targets: FOLLOWUP_TARGET_LABEL, replyLabels: REPLY_LABEL };
  }

  @RequireFeature("follow_ups", "view")
  @Get("followups/:id")
  async one(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const s = (await this.sequences(u, { id }))[0];
    if (!s) throw new NotFoundException("Follow-up not found");
    const preview = ["ACTIVE", "PAUSED", "AWAITING_APPROVAL"].includes(s.status) ? (s.pendingDraft as { subject: string; body: string } | null) ?? (await this.svc.draft(s)) : null;
    return { ...s, preview };
  }

  /** Shows a follow-up as the client will receive it. */
  @RequireFeature("follow_ups", "view")
  @Post("followups/preview")
  preview(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ bidId: z.string().uuid(), step }), body);
    return this.svc.preview(u, b.bidId, b.step as FollowUpStep);
  }

  @Post("followups")
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(seqBody, body);
    if (!can(u, "follow_ups", "view") && b.target === "CLIENT") throw new ForbiddenException("Follow-ups are not available to you");
    return this.svc.create(u, { ...b, steps: (b.steps as FollowUpStep[] | undefined) ?? DEFAULT_SEQUENCE });
  }

  @Patch("followups/:id")
  async action(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ action: z.enum(["pause", "resume", "stop", "skip", "send_now", "approve", "reschedule", "edit"]), at: z.string().max(30).optional(), subject: z.string().max(250).optional(), body: z.string().max(20000).optional(), steps: z.array(step).min(1).max(12).optional(), maxAttempts: z.number().int().min(1).max(20).optional(), continuous: z.boolean().optional(), mode: z.enum(["AUTO", "SEMI", "MANUAL", "REMINDER"]).optional() }), body);
    const s = await this.mine(u, id);
    const open = ["ACTIVE", "PAUSED", "AWAITING_APPROVAL"].includes(s.status);
    if (!open) throw new ConflictException("This follow-up has finished");
    const rules = await this.svc.rules(s.tenantId);
    const steps = s.steps as unknown as FollowUpStep[];
    let r;
    switch (b.action) {
      case "pause": r = await this.prisma.followUpSequence.update({ where: { id }, data: { status: "PAUSED", nextAt: null, stopReason: "Paused by a user" } }); break;
      case "resume": {
        // Going on after a reply is a person's own decision; everything else still has to be open.
        const pending = await this.svc.stillPending({ ...s, replySeenAt: new Date() });
        if (pending) { r = await this.svc.stop(id, pending, u.id, "COMPLETED"); break; }
        const st = steps[Math.min(s.attempts, steps.length - 1)];
        r = await this.prisma.followUpSequence.update({ where: { id }, data: { status: "ACTIVE", stopReason: null, replySeenAt: new Date(), nextAt: s.origin === "POLICY" ? this.plans.due(s, st as PlanStep, new Date(), await this.plans.policy(s.tenantId)) : addInterval(new Date(), s.attempts ? st.after : 0, s.attempts ? st.unit : "hours", rules) } });
        break;
      }
      case "stop": r = await this.svc.stop(id, "Stopped by a user", u.id); break;
      case "skip": {
        const attempts = s.attempts + 1;
        const more = attempts < s.maxAttempts && (attempts < steps.length || s.continuous);
        const st = steps[Math.min(attempts, steps.length - 1)];
        r = await this.prisma.followUpSequence.update({ where: { id }, data: { attempts, status: more ? s.status : "COMPLETED", nextAt: more && s.status === "ACTIVE" ? addInterval(new Date(), st.after, st.unit, rules) : null } });
        break;
      }
      case "send_now": case "approve": {
        if (b.action === "approve" && s.status !== "AWAITING_APPROVAL") throw new BadRequestException("Nothing waits for approval");
        const d = b.subject && b.body ? { subject: b.subject, body: b.body } : (s.pendingDraft as unknown as MailDraft | null) ?? undefined;
        r = await this.svc.fire(id, { force: true, byId: u.id, draft: d });
        break;
      }
      case "reschedule": {
        const at = b.at ? new Date(b.at) : null;
        if (!at || isNaN(+at) || at < new Date(Date.now() - 60_000)) throw new BadRequestException("Choose a future time");
        r = await this.prisma.followUpSequence.update({ where: { id }, data: { nextAt: at, status: "ACTIVE" } });
        break;
      }
      case "edit": r = await this.prisma.followUpSequence.update({ where: { id }, data: { ...(b.steps ? { steps: b.steps as object[] } : {}), ...(b.maxAttempts ? { maxAttempts: b.maxAttempts } : {}), ...(b.continuous !== undefined ? { continuous: b.continuous } : {}), ...(b.mode ? { mode: s.target === "APPROVAL" ? "REMINDER" : b.mode } : {}) } }); break;
    }
    if (!["send_now", "approve"].includes(b.action)) await this.prisma.followUpEvent.create({ data: { tenantId: s.tenantId, sequenceId: id, kind: b.action.toUpperCase(), byId: u.id, note: b.action === "reschedule" ? b.at : undefined } });
    await this.plans.sync(this.prisma, id);
    await this.audit.log(u, `followup.${b.action}`, { entityType: "followup", entityId: id });
    return r;
  }

  /** Eligible unanswered quotations for bulk and historical follow-up. Based on replies recorded in SampBidX; mailbox history import is not connected. */
  private async eligible(u: AuthUser, f: z.infer<typeof filters>) {
    const bids = await this.prisma.bid.findMany({
      where: await bidWhere(this.prisma, u, {
        archivedAt: null, ...(f.bidIds?.length ? { id: { in: f.bidIds } } : {}), ...(f.clientIds?.length ? { clientId: { in: f.clientIds } } : {}), ...(f.category?.length ? { category: { in: f.category } } : {}),
        ...(f.ownerIds?.length ? { ownerId: { in: f.ownerIds } } : {}), ...(f.workspaceIds?.length ? { workspaceId: { in: f.workspaceIds } } : {}), ...(f.industry ? { AND: [{ OR: hasIndustry([f.industry]) }] } : {}),
        ...(f.clientGroup ? { client: { clientGroup: f.clientGroup } } : {}), ...(f.country ? { countries: { some: { country: f.country } } } : {}),
      }),
      include: { recipients: { where: { line: "TO" }, select: { email: true } }, client: { select: { id: true, name: true, contacts: { select: { email: true, isPrimary: true, defaultTo: true, status: true } } } }, history: { where: { to: "quotation_sent" }, orderBy: { at: "desc" }, take: 1 } },
      orderBy: { updatedAt: "desc" }, take: 2000,
    });
    const ids = bids.map((b) => b.id);
    const [active, replies, supp] = await Promise.all([
      this.prisma.followUpSequence.findMany({ where: { tenantId: this.tid(u), target: "CLIENT", bidId: { in: ids }, status: { in: ["ACTIVE", "PAUSED", "AWAITING_APPROVAL"] } }, select: { bidId: true, status: true, origin: true } }),
      this.prisma.bidRemark.findMany({ where: { tenantId: this.tid(u), bidId: { in: ids }, kind: "CLIENT_FEEDBACK" }, select: { bidId: true, createdAt: true } }),
      this.prisma.suppression.findMany({ where: { tenantId: this.tid(u) }, select: { email: true } }),
    ]);
    const suppressed = new Set(supp.map((s) => s.email));
    const from = f.sentFrom ? new Date(f.sentFrom) : null, to = f.sentTo ? new Date(f.sentTo) : null;
    return Promise.all(bids.map(async (b) => {
      const sent = b.history[0]?.at ?? null;
      let reason = await this.svc.ineligible(b);
      const replied = replies.some((r) => r.bidId === b.id && (!sent || r.createdAt >= sent));
      if (!reason && !sent) reason = "No sent date recorded";
      if (!reason && from && sent! < from) reason = "Sent before the chosen range";
      if (!reason && to && sent! > to) reason = "Sent after the chosen range";
      if (!reason && f.minDaysSinceSent && Date.now() - sent!.getTime() < f.minDaysSinceSent * 86400_000) reason = `Sent less than ${f.minDaysSinceSent} days ago`;
      if (!reason && f.unansweredOnly && replied) reason = "The client already replied";
      const gone = new Set(b.client.contacts.filter((c) => c.status === "INACTIVE").map((c) => c.email?.toLowerCase()));
      const emails = (b.recipients.length ? b.recipients.map((r) => r.email) : b.client.contacts.filter((c) => c.email && (c.isPrimary || c.defaultTo)).map((c) => c.email!.toLowerCase())).filter((e) => !gone.has(e));
      if (!reason && !emails.length) reason = "No client contact e-mail";
      if (!reason && emails.every((e) => suppressed.has(e))) reason = "Client contacts opted out or bounced";
      const existing = active.find((a) => a.bidId === b.id);
      return { id: b.id, ref: b.ref, title: b.title, client: b.client.name, clientId: b.client.id, status: b.status, sentAt: sent, daysSinceSent: sent ? Math.floor((Date.now() - sent.getTime()) / 86400_000) : null, replied, existing: existing?.status ?? null, automatic: existing?.origin === "POLICY", reason };
    }));
  }

  @RequireFeature("follow_ups", "view")
  @Post("followups/opportunities")
  async opportunities(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const rows = await this.eligible(u, parse(filters, body ?? {}));
    const shown = rows.filter((r) => r.sentAt || !r.reason);
    return { rows: shown, eligible: shown.filter((r) => !r.reason && !r.existing).length, covered: shown.filter((r) => r.existing).length, note: "Replies are those recorded in SampBidX. Mailbox history import is not connected, so a bid without a recorded reply may still have been answered by e-mail." };
  }

  @RequireFeature("follow_ups", "edit")
  @Post("followups/bulk")
  async bulk(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ filters, sequence: seqBody.omit({ target: true, bidId: true, targetId: true, recipients: true }), replace: z.boolean().default(false) }), body);
    if (b.replace && !can(u, "follow_ups", "full")) throw new ForbiddenException("Replacing existing sequences needs full follow-up access");
    const rows = await this.eligible(u, b.filters);
    const created: string[] = [], skipped: { ref: string; reason: string }[] = [];
    for (const r of rows) {
      if (r.reason) { skipped.push({ ref: r.ref, reason: r.reason }); continue; }
      // A plan somebody set up stays; the automatic one of the policy gives way to this choice.
      if (r.existing && !r.automatic && !b.replace) { skipped.push({ ref: r.ref, reason: "Existing automation kept" }); continue; }
      try { await this.svc.create(u, { ...b.sequence, steps: (b.sequence.steps as FollowUpStep[] | undefined) ?? DEFAULT_SEQUENCE, target: "CLIENT", bidId: r.id, replace: b.replace }); created.push(r.ref); }
      catch (e) { skipped.push({ ref: r.ref, reason: e instanceof Error ? e.message : String(e) }); }
    }
    await this.audit.log(u, "followup.bulk", { details: { created: created.length, skipped: skipped.length } });
    return { created, skipped };
  }

  /** One e-mail to a client covering several pending quotations, with a reference table. */
  @RequireFeature("follow_ups", "edit")
  @Post("followups/consolidated")
  async consolidated(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ clientId: z.string().uuid(), bidIds: z.array(z.string().uuid()).min(1).max(50), to: z.array(z.string().email()).min(1).max(5), subject: z.string().min(2).max(250), intro: z.string().max(5000) }), body);
    const bids = await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u, { id: { in: b.bidIds }, clientId: b.clientId }), include: { history: { where: { to: "quotation_sent" }, orderBy: { at: "desc" }, take: 1 } } });
    if (bids.length !== b.bidIds.length) throw new NotFoundException("Some bids were not found for this client");
    for (const bid of bids) { const why = await this.svc.ineligible(bid); if (why) throw new ConflictException(`${bid.ref}: ${why}`); }
    const contacts = await this.prisma.contact.findMany({ where: { tenantId: this.tid(u), companyId: b.clientId } });
    const known = new Set(contacts.map((c) => c.email?.toLowerCase()));
    if (b.to.some((e) => !known.has(e.toLowerCase())) && !can(u, "mailer", "full")) throw new ForbiddenException("Only the client's saved contacts can receive follow-ups");
    const supp = await this.prisma.suppression.findMany({ where: { tenantId: this.tid(u), email: { in: b.to.map((e) => e.toLowerCase()) } } });
    if (supp.length) throw new ConflictException(`Opted out or bounced: ${supp.map((s) => s.email).join(", ")}`);
    const left = [...(await unreachable(this.prisma, this.tid(u), b.clientId, b.to)).values()]; if (left.length) throw new ConflictException(left.map((w) => w.message).join(" "));
    const sel = can(u, "view_selling");
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    const rowsTxt = bids.map((x) => `- ${x.ref} ${x.title} (sent ${x.history[0]?.at.toISOString().slice(0, 10) ?? "n/a"}${sel && x.quotedValue ? `, ${x.currency} ${x.quotedValue.toFixed(2)}` : ""})`).join("\n");
    const html = `<p>${esc(b.intro).replace(/\n/g, "<br>")}</p>${mailTable(["Reference", "Project", "Sent", ...(sel ? ["Value"] : [])], bids.map((x) => [`<b>${esc(x.ref)}</b>`, esc(x.title), x.history[0]?.at.toISOString().slice(0, 10) ?? "", ...(sel ? [x.quotedValue ? `${x.currency} ${x.quotedValue.toFixed(2)}` : ""] : [])]), [3])}`;
    const r = await this.smtp.send(this.tid(u), u.id, { to: b.to, subject: b.subject, text: `${b.intro}\n\n${rowsTxt}`, html }, { kind: "FOLLOW_UP" });
    if (!r.ok) throw new ConflictException(`Not sent: ${r.error}`);
    for (const bid of bids) {
      const seq = await this.prisma.followUpSequence.create({ data: { tenantId: this.tid(u), target: "CLIENT", bidId: bid.id, mode: "MANUAL", status: "COMPLETED", steps: [], recipients: b.to, attempts: 1, lastSentAt: new Date(), stopReason: "Consolidated follow-up", createdById: u.id } });
      await this.prisma.followUpEvent.create({ data: { tenantId: this.tid(u), sequenceId: seq.id, kind: "SENT", note: b.subject, emailLogId: r.log.id, byId: u.id } });
    }
    await this.audit.log(u, "followup.consolidated", { details: { clientId: b.clientId, bids: bids.length } });
    return { ok: true, bids: bids.length };
  }

  @RequireFeature("follow_ups", "view")
  @Post("followups/classify")
  classify(@Body() body: unknown) {
    const b = parse(z.object({ text: z.string().max(20000) }), body);
    const c = classifyReply(b.text);
    return { ...c, labelText: REPLY_LABEL[c.label], suggestion: REPLY_SUGGESTION[c.label] };
  }

  // ---------------------------------------------------------------- Remarks and client replies
  @RequireFeature("bids", "view")
  @Get("bids/:id/remarks")
  async remarks(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id }) });
    if (!bid) throw new NotFoundException("Bid not found");
    const rows = await this.prisma.bidRemark.findMany({ where: { tenantId: bid.tenantId, bidId: id }, orderBy: { createdAt: "desc" } });
    const people = new Map((await this.prisma.user.findMany({ where: { tenantId: bid.tenantId }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
    const files = await this.files.meta(rows.flatMap((r) => r.attachmentIds));
    const seqs = await this.prisma.followUpSequence.findMany({ where: { tenantId: bid.tenantId, bidId: id }, include: { events: { orderBy: { at: "desc" }, take: 10 } }, orderBy: { createdAt: "desc" } });
    return {
      remarks: rows.map((r) => ({ ...r, by: people.get(r.byId) ?? null, mentionNames: r.mentions.map((m) => people.get(m) ?? ""), files: files.filter((f) => r.attachmentIds.includes(f.id)), mine: r.byId === u.id, kindLabel: REMARK_LABEL[r.kind as keyof typeof REMARK_LABEL], classificationLabel: r.classification ? REPLY_LABEL[r.classification as keyof typeof REPLY_LABEL] : null })),
      followUps: seqs, kinds: REMARK_LABEL, replyLabels: REPLY_LABEL,
    };
  }

  @RequireFeature("bids", "edit")
  @WriteRule("team")
  @Post("bids/:id/remarks")
  async addRemark(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(remarkBody, body);
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id }) });
    if (!bid) throw new NotFoundException("Bid not found");
    if (b.kind === "MANAGER" && u.level === "member") throw new ForbiddenException("Admin remarks are for Admins and Super Admins");
    if (b.kind === "CLIENT_FEEDBACK") throw new BadRequestException("Record client replies with the client reply form");
    const ids = await this.files.ownIds(u, "remark", b.attachmentIds);
    const mentions = (await this.prisma.user.findMany({ where: { tenantId: bid.tenantId, id: { in: b.mentions } }, select: { id: true } })).map((m) => m.id);
    const next = b.nextActionAt ? new Date(b.nextActionAt) : null;
    const r = await this.prisma.bidRemark.create({ data: { tenantId: bid.tenantId, bidId: id, kind: b.kind, text: b.text, tags: b.tags, mentions, priority: b.priority, nextActionAt: next && !isNaN(+next) ? next : null, attachmentIds: ids, revision: bid.revision, clientVisible: false, byId: u.id } });
    if (mentions.length) await this.notify.send(mentions.filter((m) => m !== u.id), { category: "chat_message", type: "remark.mention", params: { from: u.name, ref: bid.ref }, link: `/bids/${id}`, tenantId: bid.tenantId });
    await this.audit.log(u, "bid.remark", { entityType: "bid", entityId: id, details: { kind: b.kind } });
    return r;
  }

  @RequireFeature("bids", "edit")
  @Put("remarks/:id")
  async editRemark(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ text: z.string().min(1).max(20000), tags: z.array(z.string().max(40)).max(10).optional(), priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(), nextActionAt: z.string().max(30).nullish() }), body);
    const r = await this.prisma.bidRemark.findFirst({ where: { id, tenantId: this.tid(u) } });
    if (!r || !(await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: r.bidId }) }))) throw new NotFoundException("Remark not found");
    if (r.byId !== u.id) throw new ForbiddenException("Only the author can edit a remark");
    if (r.kind === "CLIENT_FEEDBACK") throw new ForbiddenException("Original client communication cannot be edited");
    const history = [...(r.history as object[]), { text: r.text, tags: r.tags, priority: r.priority, at: (r.editedAt ?? r.createdAt).toISOString() }];
    const next = b.nextActionAt ? new Date(b.nextActionAt) : b.nextActionAt === null ? null : undefined;
    return this.prisma.bidRemark.update({ where: { id }, data: { text: b.text, tags: b.tags ?? r.tags, priority: b.priority ?? r.priority, ...(next !== undefined ? { nextActionAt: next && !isNaN(+next) ? next : null } : {}), history, editedAt: new Date() } });
  }

  @RequireFeature("bids", "edit")
  @WriteRule("team")
  @Post("bids/:id/client-reply")
  async reply(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ text: z.string().min(1).max(20000), fromEmail: z.string().email().nullish(), classification: z.enum(Object.keys(REPLY_LABEL) as [string, ...string[]]).nullish() }), body);
    const r = await this.svc.recordReply(u, id, b);
    await this.workflows.emit(u.tenantId as string, "client.replied", { bidId: id, classification: r.classification.label });
    return r;
  }

  @RequireFeature("bids", "edit")
  @Patch("remarks/:id/review")
  async reviewed(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ classification: z.enum(Object.keys(REPLY_LABEL) as [string, ...string[]]) }), body);
    const r = await this.prisma.bidRemark.findFirst({ where: { id, tenantId: this.tid(u), kind: "CLIENT_FEEDBACK" } });
    if (!r || !(await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: r.bidId }) }))) throw new NotFoundException("Reply not found");
    const history = [...(r.history as object[]), { classification: r.classification, reviewedBy: u.id, at: new Date().toISOString() }];
    return this.prisma.bidRemark.update({ where: { id }, data: { classification: b.classification, needsReview: false, tags: [REPLY_LABEL[b.classification as keyof typeof REPLY_LABEL]], history } });
  }

  /** People who can be mentioned on a bid: Super Admins, the bid's team and the Admins who look after it. */
  @RequireFeature("bids", "edit")
  @Get("bids/:id/mentionable")
  async mentionable(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id }), select: { workspaceId: true, tenantId: true, ownerId: true } });
    if (!bid) throw new NotFoundException("Bid not found");
    const admins = await teamAdmins(this.prisma, bid.tenantId, bid.workspaceId);
    return this.prisma.user.findMany({ where: { tenantId: bid.tenantId, status: "ACTIVE", OR: [{ role: "SUPER_ADMIN" }, { id: { in: [...admins, bid.ownerId] } }, ...(bid.workspaceId ? [{ workspaceId: bid.workspaceId }] : [])] }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  }
}
