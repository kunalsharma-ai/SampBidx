import { Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import {
  BID360_PARTS, BID_CATEGORIES, BID_STATUS_LABELS, bidJourney, countryByCode, FOLLOWUP_TASK_TYPES, formatColumns, isDecided, journeyPercent, knownFormat, MAIL_PURPOSES, maySee, outcomeKind, reasonList, redactQuote, REMARK_LABEL,
  sanitizeProfile, specParts, stripQuotedReply, SUBMISSION_METHODS, wentOut,
  type AwardLine, type Bid360Part, type BidStatus, type JourneyKey, type Mark, type Outcome, type QuoteResult,
  type BidScope,
} from "@sampbidx/core";
import { can, type AuthUser } from "../common/context";
import { teamAdmins } from "../common/organisation";
import { PrismaService } from "../common/prisma.service";
import { bidWhere } from "../common/scope";
import { clockOf, tatConfig } from "../dashboards/clock";

export const QUOTE_KINDS = ["QUOTATION", "SCHEDULED_QUOTATION"];
const QUOTE_PURPOSES = ["INITIAL_BID", "QUOTATION", "REVISED_QUOTATION", "UPDATED_PROPOSAL", "COMMERCIAL_PROPOSAL", "TECHNICAL_PROPOSAL"];
const SOURCES: Record<string, string> = { MANUAL: "Manual", PASTE: "Pasted e-mail text", EMAIL: "E-mail", UPLOAD: "Imported", API: "Connected system", SAMPFORCE: "SampForce", CLIENT_WORKSPACE: "Client Workspace" };
const MAIL = { id: true, sentById: true, to: true, cc: true, bcc: true, subject: true, kind: true, purpose: true, attachmentIds: true, status: true, error: true, provider: true, fromName: true, fromEmail: true, templateId: true, templateKey: true, scheduledAt: true, sentAt: true, deliveredAt: true, bouncedAt: true, events: true, smtpResponse: true, automatic: true, conversationId: true, createdAt: true } satisfies Prisma.EmailLogSelect;
const OPEN_TASKS = ["PENDING", "RESCHEDULED", "IN_PROGRESS", "PAUSED"];
const str = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
const first = <T>(rows: T[], ok: (x: T) => boolean): T | null => rows.find(ok) ?? null;
const lastOf = <T>(rows: T[], ok: (x: T) => boolean = () => true): T | null => [...rows].reverse().find(ok) ?? null;

/** Reads everything recorded about one bid. Parts a person may not see are never put into an answer. */
@Injectable()
export class Bid360Service {
  constructor(private prisma: PrismaService) {}

  see(u: AuthUser): Record<Bid360Part, boolean> {
    const s = Object.fromEntries(Object.entries(BID360_PARTS).map(([k, f]) => [k, can(u, f)])) as Record<Bid360Part, boolean>;
    return { ...s, commercial: s.commercial && can(u, "view_selling") };
  }

  /** The bid with every record that belongs to it, oldest first. */
  async load(u: AuthUser, id: string) {
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id }), include: { countries: { orderBy: { country: "asc" } }, client: { select: { id: true, name: true, contacts: { select: { name: true, email: true, designation: true } } } }, rfq: true } });
    if (!bid) throw new NotFoundException("Bid not found");
    const db = this.prisma, bidId = bid.id, rfqId = bid.rfqId ?? "-", about = { OR: [{ bidId }, ...(bid.rfqId ? [{ rfqId: bid.rfqId }] : [])] }, tenantId = bid.tenantId;
    const [history, stages, assignments, approvals, events, versions, costings, reviews, submissions, documents, mails, remarks, tasks, tat, notes, negotiations, feasibility, scheduled, sequences, sheet, vendors, chains, invites] = await Promise.all([
      db.bidStatusHistory.findMany({ where: { bidId }, orderBy: { at: "asc" } }), db.rfqStageHistory.findMany({ where: { rfqId }, orderBy: { at: "asc" } }), db.rfqAssignment.findMany({ where: { rfqId }, orderBy: { assignedAt: "asc" } }),
      db.approval.findMany({ where: { bidId }, orderBy: { createdAt: "asc" } }), db.approvalEvent.findMany({ where: { tenantId, ...about }, orderBy: { at: "asc" } }),
      db.quoteVersion.findMany({ where: { bidId }, orderBy: { number: "asc" }, select: { id: true, number: true, revision: true, event: true, currency: true, grandTotal: true, hash: true, createdById: true, createdAt: true } }),
      db.costingWork.findMany({ where: { bidId }, orderBy: { round: "asc" } }), db.reviewRequest.findMany({ where: { tenantId, ...about }, orderBy: { createdAt: "asc" } }), db.bidSubmission.findMany({ where: { bidId }, orderBy: [{ submittedAt: "asc" }, { createdAt: "asc" }] }),
      db.quoteDocument.findMany({ where: { bidId }, orderBy: { createdAt: "asc" } }), /* e-mails to vendors belong to their requests below, never to what the client got */ db.emailLog.findMany({ where: { tenantId, bidId, status: { notIn: ["DRAFT"] }, NOT: { kind: { startsWith: "VENDOR_" } } }, orderBy: { createdAt: "asc" }, select: MAIL }),
      db.bidRemark.findMany({ where: { tenantId, bidId }, orderBy: { createdAt: "asc" } }), db.followUpTask.findMany({ where: { tenantId, ...about }, orderBy: { dueAt: "asc" } }), db.tatEvent.findMany({ where: { rfqId }, orderBy: { at: "asc" } }),
      db.rfqNote.findMany({ where: { rfqId }, orderBy: { createdAt: "asc" } }), db.negotiationEntry.findMany({ where: { tenantId, scope: "CLIENT", bidId }, orderBy: { createdAt: "asc" } }), db.feasibilityCheck.findUnique({ where: { bidId } }),
      db.scheduledSend.findMany({ where: { bidId }, orderBy: { createdAt: "asc" }, select: { id: true, status: true, sendAt: true, to: true, cc: true, subject: true, createdById: true, createdAt: true, lastError: true } }),
      db.followUpSequence.findMany({ where: { tenantId, bidId, target: "CLIENT" }, orderBy: { createdAt: "asc" }, select: { id: true, status: true, ownerId: true, createdById: true, nextAt: true, createdAt: true, attempts: true, maxAttempts: true, mode: true } }),
      db.costSheet.findUnique({ where: { bidId }, select: { totalCost: true, currency: true, version: true, updatedById: true, createdAt: true, updatedAt: true } }), db.rfqVendor.findMany({ where: { rfqId, archivedAt: null }, orderBy: { createdAt: "asc" } }),
      db.mailConversation.findMany({ where: { tenantId, ...about }, orderBy: { createdAt: "asc" }, select: { id: true, source: true, subject: true, fromEmail: true, fromName: true, to: true, cc: true, sentAt: true, text: true, createdAt: true, createdById: true } }),
      db.vendorInvite.findMany({ where: { tenantId, vendorRfq: { bidId } }, orderBy: { createdAt: "asc" }, include: { vendorRfq: { select: { ref: true, createdById: true } }, quotes: { orderBy: { version: "asc" } } } }).then(async (list) => { const names = new Map((list.length ? await db.company.findMany({ where: { tenantId, id: { in: list.map((x) => x.vendorId) } }, select: { id: true, name: true } }) : []).map((c) => [c.id, c.name])); return list.map((x) => ({ ...x, vendorName: names.get(x.vendorId) ?? "Vendor" })); }),
    ]);
    // Notes for the management are for Admins and Super Admins only, on every way they could be read.
    const member = u.level === "member";
    return { bid, rfq: bid.rfq, history, stages, assignments, approvals, events, versions, costings, reviews, submissions, documents, mails, remarks: remarks.filter((r) => !member || r.kind !== "MANAGER" || r.byId === u.id), tasks, tat, notes: notes.filter((n) => !member || n.kind !== "MANAGEMENT"), negotiations, feasibility, scheduled, sequences, sheet, vendors, chains, invites };
  }

  /** Colleagues by id. The e-mail address follows the person's own choice, except for those who manage users and see it there anyway. */
  async people(u: AuthUser, ids: (string | null | undefined)[]) {
    const rows = await this.prisma.user.findMany({ where: { tenantId: u.tenantId as string, id: { in: [...new Set(ids.filter((x): x is string => !!x))] } }, select: { id: true, name: true, title: true, department: true, email: true, role: true, status: true, workspaceId: true, personal: { select: { data: true } } } });
    const manages = can(u, "users");
    return new Map(rows.map((p) => [p.id, { id: p.id, name: p.name, title: p.title ?? p.department ?? null, role: p.role, active: p.status === "ACTIVE", email: p.id === u.id || manages || maySee(u.workspaceId && p.workspaceId === u.workspaceId ? "TEAM" : "ORG", sanitizeProfile(p.personal?.data).visibility.email) ? p.email : null }]));
  }

  /** Mails that carried the quotation, and the last one that really left. */
  quoteMails(d: Loaded) { const all = d.mails.filter((m) => QUOTE_KINDS.includes(m.kind) || QUOTE_PURPOSES.includes(m.purpose ?? "")); return { all, sent: lastOf(all, wentOut), latest: all.at(-1) ?? null }; }

  /** Finished and started steps. Each mark is the record it came from. */
  steps(d: Loaded) {
    const { bid, rfq } = d; const q = this.quoteMails(d); const decided = isDecided(bid.status);
    const m = (at: Date | null | undefined, by?: string | null, note?: string | null, files = 0): Mark | null => (at ? { at, by: by ?? null, note: note ?? null, files } : null);
    const born = first(d.history, (h) => !h.from), owner = first(d.assignments, (a) => a.role === "OWNER"); const review = (rfq?.review ?? {}) as { updatedAt?: string; updatedBy?: string; remarks?: string | null; technicalFeasibility?: string | null };
    const costing = d.costings[0], approvals = d.approvals.filter((a) => a.status === "APPROVED"), returned = lastOf(d.approvals, (a) => ["RETURNED", "REJECTED"].includes(a.status) && !!a.decidedAt);
    const answered = lastOf(d.reviews, (r) => !!r.decidedAt && !!r.decidedById); const reviewed = [answered && m(answered.decidedAt, answered.decidedById, answered.comment), returned && m(returned.decidedAt, returned.decidedById, returned.comment)].filter((x): x is Mark => !!x).sort((a, b) => +new Date(b.at) - +new Date(a.at))[0] ?? null;
    const waits = lastOf(d.approvals, (a) => a.status === "PENDING"), asked = lastOf(d.reviews, (r) => r.status === "PENDING");
    const sub = d.submissions[0], sentMail = first(q.all, wentOut), marked = first(d.history, (h) => h.to === "quotation_sent");
    const sent = [sentMail && m(sentMail.sentAt, sentMail.sentById, "Accepted by the mail server", sentMail.attachmentIds.length), sub && sub.method !== "OTHER" && m(sub.submittedAt, sub.submittedById, `Submitted: ${SUBMISSION_METHODS[sub.method as keyof typeof SUBMISSION_METHODS] ?? sub.method}`, sub.attachmentIds.length)].filter((x): x is Mark => !!x).sort((a, b) => +new Date(a.at) - +new Date(b.at))[0]
      ?? (marked && m(marked.at, marked.byId, "Marked as sent by hand. No e-mail from SampBidX is recorded.")) ?? null;
    const followed = [...d.tasks.filter((t) => t.status === "COMPLETED").map((t) => m(t.completedAt ?? t.sentAt ?? t.updatedAt, t.assigneeId, t.outcome)), ...d.mails.filter((x) => x.purpose === "FOLLOW_UP" && wentOut(x)).map((x) => m(x.sentAt, x.sentById, x.automatic ? "Sent automatically" : null))].filter((x): x is Mark => !!x && (!sent || +new Date(x.at) >= +new Date(sent.at))).sort((a, b) => +new Date(a.at) - +new Date(b.at));
    const replies = [...d.remarks.filter((r) => r.kind === "CLIENT_FEEDBACK").map((r) => m(r.createdAt, r.byId, stripQuotedReply(r.text).slice(0, 200), r.attachmentIds.length)), ...d.submissions.filter((s) => s.clientResponse && s.respondedAt).map((s) => m(s.respondedAt, s.submittedById, s.clientResponse))].filter((x): x is Mark => !!x).sort((a, b) => +new Date(a.at) - +new Date(b.at));
    const talks = d.history.filter((h) => ["negotiation", "revised"].includes(h.to)), entry = d.negotiations.find((n) => n.kind !== "NOTE" && n.kind !== "ORIGINAL"); const began = [talks[0] && m(talks[0].at, talks[0].byId, talks[0].note), entry && m(entry.createdAt, entry.byUserId, null)].filter((x): x is Mark => !!x).sort((a, b) => +new Date(a.at) - +new Date(b.at))[0] ?? null;
    const resent = talks.length ? first(d.history, (h) => h.to === "quotation_sent" && h.at > talks.at(-1)!.at) : null, end = lastOf(d.history, (h) => isDecided(h.to) && h.to !== "converted_to_project");
    const done: Partial<Record<JourneyKey, Mark | null>> = {
      received: m(rfq?.receivedAt, rfq?.createdById, rfq ? SOURCES[rfq.source] ?? null : null, rfq?.attachmentIds.length), created: m(born?.at ?? bid.createdAt, born?.byId, null), assigned: m(owner?.assignedAt ?? (rfq?.assigneeId ? rfq.assignedAt : null), owner?.assignedById, owner?.instructions),
      specs: review.updatedAt ? { at: review.updatedAt, byName: review.updatedBy ?? null, note: review.remarks ?? null } : null, feasibility: d.feasibility ? m(d.feasibility.updatedAt, d.feasibility.updatedById) : review.updatedAt && review.technicalFeasibility && review.technicalFeasibility !== "UNKNOWN" ? { at: review.updatedAt, byName: review.updatedBy ?? null } : null,
      prepared: costing ? m(costing.at, costing.userId) : m(first(d.history, (h) => h.to === "quotation_prepared")?.at, first(d.history, (h) => h.to === "quotation_prepared")?.byId), review: reviewed, approved: approvals[0] ? { at: approvals[0].decidedAt ?? approvals[0].createdAt, by: approvals[0].decidedById, byName: approvals[0].decidedById ? null : "Approval policy", note: approvals[0].comment } : null,
      sent, followup: followed[0] ?? null, response: replies[0] ?? null, negotiation: began && (decided || resent) ? { ...began, at: (resent ?? end)?.at ?? began.at } : null, outcome: decided ? m(bid.decidedAt ?? end?.at ?? bid.updatedAt, end?.byId, bid.outcomeReason ?? end?.note) : null,
    };
    const next = first(d.tasks, (t) => OPEN_TASKS.includes(t.status)); const deadline = rfq?.tatDeadline ?? bid.dueAt ?? rfq?.dueAt ?? null, inner = rfq?.internalDeadline ?? null;
    const list = bidJourney({
      status: bid.status, done, times: { approved: approvals.length || undefined, prepared: d.costings.length || undefined, followup: followed.length || undefined, response: replies.length || undefined, sent: Math.max(q.all.filter(wentOut).length, d.submissions.length) || undefined, review: d.reviews.filter((r) => r.decidedAt).length + d.approvals.filter((a) => ["RETURNED", "REJECTED"].includes(a.status)).length || undefined } as Partial<Record<JourneyKey, number>>,
      started: { review: waits ? m(waits.createdAt, waits.requestedById, "Waits for approval") : asked ? m(asked.createdAt, asked.requestedById, asked.summary) : null, negotiation: began, outcome: bid.status === "on_hold" ? m(lastOf(d.history, (h) => h.to === "on_hold")?.at, lastOf(d.history, (h) => h.to === "on_hold")?.byId, lastOf(d.history, (h) => h.to === "on_hold")?.note) : null },
      due: { specs: inner ?? deadline, feasibility: inner ?? deadline, prepared: inner ?? deadline, review: inner ?? deadline, approved: deadline, sent: deadline, followup: next?.dueAt ?? null },
    });
    return { list, percent: journeyPercent(list), sent };
  }

  async overview(u: AuthUser, id: string) {
    const d = await this.load(u, id), { bid, rfq } = d; const see = this.see(u); const money = see.commercial, costs = money && can(u, "view_costs"), margins = money && can(u, "view_margins");
    const steps = this.steps(d), q = this.quoteMails(d); const tenantId = bid.tenantId;
    const [admins, sales, lastAudit, cfg, tracking] = await Promise.all([
      teamAdmins(this.prisma, tenantId, bid.workspaceId ?? rfq?.workspaceId), rfq?.relationshipOwnerId ?? bid.relationshipOwnerId ? this.prisma.relationshipOwner.findFirst({ where: { tenantId, id: (rfq?.relationshipOwnerId ?? bid.relationshipOwnerId) as string }, select: { id: true, name: true, designation: true, email: true, userId: true, active: true } }) : null,
      this.prisma.auditLog.findFirst({ where: { tenantId, actorId: { not: null }, OR: [{ entityType: { in: ["bid", "Bid"] }, entityId: bid.id }, ...(bid.rfqId ? [{ rfqId: bid.rfqId }] : [])], NOT: { action: { in: ["rfq.opened", "bid.summary_downloaded", "rfq.reminder_sent"] } } }, orderBy: { at: "desc" }, select: { actorId: true, at: true } }),
      tatConfig(this.prisma, tenantId), this.prisma.projectTracking.findFirst({ where: { tenantId, bidId: bid.id }, select: { state: true, projectStatus: true, pushStatus: true } }),
    ]);
    const current = d.assignments.filter((a) => !a.endedAt), lead = lastOf(current, (a) => a.role === "OWNER"); const born = first(d.history, (h) => !h.from);
    const names = await this.people(u, [bid.ownerId, rfq?.assigneeId, rfq?.createdById, born?.byId, sales?.userId, lastAudit?.actorId, ...admins, ...current.flatMap((a) => [a.userId, a.assignedById]), ...steps.list.map((s) => s.by), ...d.costings.map((c) => c.userId), ...d.approvals.flatMap((a) => [a.requestedById, a.decidedById]), ...d.reviews.flatMap((r) => [r.requestedById, r.decidedById]), ...d.versions.map((v) => v.createdById), ...d.mails.map((x) => x.sentById), ...d.submissions.map((s) => s.submittedById), ...d.scheduled.map((s) => s.createdById), ...d.tasks.map((t) => t.assigneeId), ...d.remarks.map((r) => r.byId), ...d.tat.map((t) => t.byId), ...d.negotiations.map((n) => n.byUserId)]);
    const who = (x: string | null | undefined) => (x ? names.get(x) ?? null : null); const nameOf = (x: string | null | undefined) => who(x)?.name ?? null;
    const senderEmail = rfq?.senderEmail ?? rfq?.contactEmail ?? null, senderName = rfq?.senderName ?? rfq?.contactName ?? null; const known = bid.client.contacts.find((c) => (senderEmail && c.email?.toLowerCase() === senderEmail.toLowerCase()) || (!senderEmail && senderName && c.name === senderName));
    const clock = rfq && can(u, "tat") ? clockOf(rfq) : null; const executive = who(rfq?.assigneeId ?? bid.ownerId); const spec = { ...((rfq?.spec ?? {}) as object), ...((bid.masterSpec ?? {}) as object) } as Record<string, unknown>;
    const parts = bid.countries.flatMap((c) => specParts(c.country, c.values as Record<string, unknown>, bid.category)); const services = [...new Set([...parts.map((p) => str(p.values.methodology)), str(spec.methodology)].flatMap((x) => (x ? x.split(/\s*,\s*/) : [])).filter(Boolean))];
    const result = bid.pricingResult ? redactQuote(bid.pricingResult as unknown as QuoteResult, { viewPurchaseCosts: costs, viewMargins: margins }) : null;
    const submitted = d.submissions.at(-1) ?? null, ended = steps.list.find((s) => s.key === "outcome" && s.state === "done")?.at ?? null; const due = bid.dueAt ?? rfq?.dueAt ?? null; const actual = steps.sent?.at ?? submitted?.submittedAt ?? null;
    return {
      see, money,
      head: {
        id: bid.id, rfqId: bid.rfqId, ref: bid.ref, revision: bid.revision, title: bid.title, emailSubject: rfq?.emailSubject && rfq.emailSubject.trim() !== bid.title.trim() ? rfq.emailSubject : null, client: { id: bid.client.id, name: bid.client.name }, status: bid.status, statusLabel: BID_STATUS_LABELS[bid.status as BidStatus] ?? bid.status, priority: rfq?.priority ?? "NORMAL",
        createdAt: bid.createdAt, sender: { name: senderName ?? known?.name ?? null, email: senderEmail ?? known?.email ?? null, designation: known?.designation ?? null }, managers: admins.map((a) => who(a)).filter(Boolean), executive, archived: !!bid.archivedAt, decided: isDecided(bid.status),
        amount: money ? { value: str(bid.quotedValue ?? result?.grandTotal), currency: bid.currency } : null, clock, calendar: { timezone: cfg.timezone, workingDays: cfg.workingDays, start: cfg.start, end: cfg.end, holidays: cfg.holidays }, dueAt: due, sentAt: actual,
      },
      basic: { receivedAt: rfq?.receivedAt ?? null, createdAt: bid.createdAt, updatedAt: rfq && rfq.updatedAt > bid.updatedAt ? rfq.updatedAt : bid.updatedAt, source: rfq ? SOURCES[rfq.source] ?? rfq.source : null, category: bid.industryKey && bid.industryKey !== "market-research" ? (bid.scope as unknown as BidScope | null)?.industry.name ?? bid.category : BID_CATEGORIES[bid.category as keyof typeof BID_CATEGORIES] ?? bid.category, projectCategory: rfq?.projectCategory ?? null, industry: bid.industry ?? rfq?.industry ?? null, countries: (bid.countries.length ? bid.countries.map((c) => c.country) : rfq?.countries ?? []).map((c) => countryByCode(c)?.name ?? c), currency: bid.currency },
      spec: !see.spec ? null : {
        /** False for a bid of another industry: it has quantities, but no sample, LOI or incidence */
        research: !bid.industryKey || bid.industryKey === "market-research",
        description: rfq?.description ?? null, objective: str(spec.objective), methodologies: services, formats: [...new Set(services.map((s) => knownFormat(s)?.key).filter(Boolean))], audience: str(spec.audience) ?? ([...new Set(parts.map((p) => str(p.values.audience)).filter(Boolean))].join(", ") || null), segments: [...new Set(parts.map((p) => str(p.values.segment)).filter(Boolean))], sampleSize: str(spec.sampleSize), targetCompletes: str(spec.targetCompletes), ir: str(spec.ir), loi: str(spec.loi), languages: str(spec.languages), timeline: str(spec.timeline), duration: rfq?.projectDuration ?? null, startAt: rfq?.projectStartAt ?? null, deliverables: str(spec.deliverables) ?? str((bid.quoteDetails as Record<string, unknown>).scope), complexity: str((rfq?.review as Record<string, unknown> | undefined)?.complexity), requirements: str(spec.notes), instructions: rfq?.instructions ?? null, attachments: rfq?.attachmentIds.length ?? 0,
        columns: formatColumns(parts.map((p) => p.values), bid.category).map((c) => ({ key: c.k, label: c.label, unit: c.unit ?? null })), rows: parts.map((p) => ({ key: p.key, country: countryByCode(p.country)?.name ?? p.country, code: p.country, group: str(p.values.groupName), values: Object.fromEntries(Object.entries(p.values).filter(([, v]) => ["string", "number"].includes(typeof v))) })),
        extra: Object.entries((spec.industryConfig as { values?: Record<string, unknown> } | undefined)?.values ?? {}).map(([k, v]) => ({ label: k.replace(/_/g, " "), value: String(v) })), original: rfq?.sourceText || rfq?.emailSubject ? { subject: rfq.emailSubject, text: rfq.sourceText } : null,
      },
      commercial: !money ? null : this.commercial(d, result, { costs, margins, nameOf }),
      email: !see.email ? null : await this.email(u, d, q, nameOf),
      tat: {
        clock, receivedAt: rfq?.receivedAt ?? null, assignedAt: lead?.assignedAt ?? rfq?.assignedAt ?? null, reviewDeadline: rfq?.internalDeadline ?? null, prepareDeadline: lead?.deadline ?? null, expectedAt: due, tatDeadline: clock?.deadline ?? null, originalDeadline: clock ? rfq?.tatOriginalAt ?? null : null, submittedAt: actual,
        delay: clock ? [...d.tat].reverse().filter((e) => e.kind === "EXTENDED").map((e) => ({ reason: e.reason, by: nameOf(e.byId), at: e.at }))[0] ?? null : null,
      },
      team: !see.team ? null : {
        managers: admins.map((a) => who(a)).filter(Boolean), executive, sales: sales ? { id: sales.userId, name: sales.name, title: sales.designation, email: sales.email, active: sales.active } : null, createdBy: who(born?.byId), receivedBy: who(rfq?.createdById), assignedBy: who(lead?.assignedById), updatedBy: lastAudit ? { ...who(lastAudit.actorId), at: lastAudit.at } : null,
        members: current.map((a) => ({ ...(who(a.userId) ?? { id: a.userId, name: null }), assignment: a.id, role: a.role, assignedAt: a.assignedAt, assignedBy: nameOf(a.assignedById), deadline: a.deadline, opened: a.openedAt })),
      },
      ownership: !see.ownership ? null : this.ownership(d, q, nameOf, money),
      progress: !see.progress ? null : { percent: steps.percent, steps: steps.list.map((s) => ({ ...s, person: who(s.by) ? { id: s.by, name: nameOf(s.by) } : s.byName ? { id: null, name: s.byName } : null })) },
      followups: !see.followups || !(can(u, "follow_up_tasks") || can(u, "follow_ups")) ? null : this.followups(d, nameOf),
      outcome: !see.outcome ? null : this.outcome(d, { money, nameOf, ended, tracking }),
    };
  }

  private commercial(d: Loaded, result: QuoteResult | null, o: { costs: boolean; margins: boolean; nameOf: (x: string | null | undefined) => string | null }) {
    const { bid, rfq } = d; const terms = bid.quoteDetails as Record<string, unknown>; const units = (result?.lines ?? []).filter((l) => l.component !== "other" && Number(l.quantity) > 0); const prices = units.map((l) => Number(l.unitPrice)).filter((n) => Number.isFinite(n) && n > 0);
    const version = (v: Loaded["versions"][number] | null) => (v ? { value: str(v.grandTotal), currency: v.currency, number: v.number, at: v.createdAt } : null); const counter = lastOf(d.negotiations, (n) => n.kind === "CLIENT_COUNTER"), agreed = lastOf(d.negotiations, (n) => n.kind === "AGREED");
    const cost = result?.internal.totalCost ?? (o.costs ? str(d.sheet?.totalCost) : null);
    return {
      currency: bid.currency, total: str(bid.quotedValue ?? result?.grandTotal), priced: !!result, estimate: rfq?.estimatedValue ? { value: str(rfq.estimatedValue), currency: rfq.currency ?? bid.currency } : null, budget: rfq?.budget ? { value: str(rfq.budget), currency: rfq.currency ?? bid.currency } : null,
      first: version(d.versions[0] ?? null), revised: version(lastOf(d.versions, (v) => v.revision > d.versions[0].revision || str(v.grandTotal) !== str(d.versions[0].grandTotal))), submitted: version(lastOf(d.versions, (v) => v.event === "SUBMITTED")), counter: counter?.amount ? { value: str(counter.amount), currency: counter.currency ?? bid.currency, at: counter.createdAt } : null, agreed: agreed?.amount ? { value: str(agreed.amount), currency: agreed.currency ?? bid.currency, at: agreed.createdAt } : null, awarded: bid.awardedValue ? { value: str(bid.awardedValue), currency: bid.currency } : null,
      unitPrice: prices.length ? { min: Math.min(...prices), max: Math.max(...prices) } : null, units: units.length ? units.reduce((a, l) => a + Number(l.quantity), 0) : null, subtotal: result?.subtotal ?? null, discount: result?.discountTotal ?? null, charges: result?.charges.map((c) => ({ label: c.label, amount: c.amount })) ?? [], taxes: result?.taxes ?? [], taxTotal: result?.taxTotal ?? null, advance: result?.advance ?? null,
      lines: (result?.lines ?? []).slice(0, 60).map((l) => ({ label: l.label, quantity: l.quantity, unitPrice: l.unitPrice, total: l.lineTotal })), moreLines: Math.max(0, (result?.lines.length ?? 0) - 60),
      cost: o.costs ? cost ?? null : undefined, profit: o.margins ? result?.internal.grossProfit ?? null : undefined, margin: o.margins ? result?.internal.grossMarginPercent ?? null : undefined,
      submittedAt: d.submissions.at(-1)?.submittedAt ?? null, validUntil: bid.validUntil, paymentTerms: str(terms.paymentTerms), conditions: str(terms.conditions), notes: str(terms.notes),
      versions: [...d.versions].reverse().map((v, i, all) => ({ id: v.id, number: v.number, revision: v.revision, event: VERSION_EVENT[v.event] ?? v.event, total: str(v.grandTotal), currency: v.currency, change: all[i + 1]?.grandTotal && v.grandTotal && all[i + 1].currency === v.currency ? v.grandTotal.minus(all[i + 1].grandTotal!).toFixed(2) : null, by: o.nameOf(v.createdById) ?? (v.createdById ? null : "Approval policy"), at: v.createdAt })),
    };
  }

  private async email(u: AuthUser, d: Loaded, q: ReturnType<Bid360Service["quoteMails"]>, nameOf: (x: string | null | undefined) => string | null) {
    const templates = new Map((await this.prisma.mailTemplate.findMany({ where: { tenantId: d.bid.tenantId, id: { in: [...new Set(d.mails.map((x) => x.templateId).filter((x): x is string => !!x))] } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));
    const show = (x: Loaded["mails"][number]) => { const all = x.sentById === u.id || u.level !== "member"; return { id: x.id, status: x.status, sentAt: x.sentAt, deliveredAt: x.deliveredAt, bouncedAt: x.bouncedAt, scheduledAt: x.scheduledAt, createdAt: x.createdAt, subject: x.subject, purpose: MAIL_PURPOSES[x.purpose as keyof typeof MAIL_PURPOSES] ?? (QUOTE_KINDS.includes(x.kind) ? "Quotation" : null), from: x.fromEmail, fromName: x.fromName, sender: nameOf(x.sentById), to: x.to, cc: x.cc, bcc: all ? x.bcc : [], hiddenCopies: all ? 0 : x.bcc.length, template: x.templateId ? templates.get(x.templateId) ?? null : null, attachments: x.attachmentIds.length, error: x.error, answer: all ? x.smtpResponse : null, automatic: x.automatic, conversationId: x.conversationId }; };
    const replies = d.remarks.filter((r) => r.kind === "CLIENT_FEEDBACK"); const waiting = lastOf(d.scheduled, (s) => s.status === "SCHEDULED"); const out = d.mails.filter(wentOut); const last = [...out.map((x) => ({ at: x.sentAt ?? x.createdAt, what: "sent" as const })), ...replies.map((r) => ({ at: r.createdAt, what: "reply" as const }))].sort((a, b) => +b.at - +a.at)[0] ?? null;
    // The newest attempt counts: a quotation that went out and a later one that failed must not look like a success.
    return { quotation: q.latest ? show(q.latest) : null, lastSent: q.sent && q.sent.id !== q.latest?.id ? show(q.sent) : null, scheduled: waiting && (!q.latest || waiting.createdAt > q.latest.createdAt) ? { at: waiting.sendAt, to: waiting.to, subject: waiting.subject } : null, replies: replies.length, lastReply: replies.at(-1) ? { at: replies.at(-1)!.createdAt, text: stripQuotedReply(replies.at(-1)!.text).slice(0, 400), by: nameOf(replies.at(-1)!.byId) } : null, last, sent: out.length, failed: d.mails.filter((x) => ["FAILED", "BOUNCED"].includes(x.status)).length, recent: [...d.mails].reverse().slice(0, 6).map(show), total: d.mails.length, chain: d.chains.find((c) => c.id === d.bid.conversationId)?.id ?? d.chains.at(-1)?.id ?? null };
  }

  private ownership(d: Loaded, q: ReturnType<Bid360Service["quoteMails"]>, nameOf: (x: string | null | undefined) => string | null, money: boolean) {
    const one = (key: string, label: string, by: string | null | undefined, at: Date | null | undefined, note: string | null = null, byName: string | null = null) => ({ key, label, person: nameOf(by) ? { id: by as string, name: nameOf(by) as string } : byName ? { id: null, name: byName } : null, at: at ?? null, note });
    const prep = d.costings[0], revised = d.costings.length > 1 ? d.costings.at(-1)! : null, ok = lastOf(d.approvals, (a) => a.status === "APPROVED"); const reviews = [...d.reviews.filter((r) => r.decidedAt && r.decidedById).map((r) => ({ by: r.decidedById, at: r.decidedAt!, note: r.comment })), ...d.approvals.filter((a) => ["RETURNED", "REJECTED"].includes(a.status) && a.decidedById && a.decidedAt).map((a) => ({ by: a.decidedById, at: a.decidedAt!, note: a.comment }))].sort((a, b) => +a.at - +b.at).at(-1);
    const sub = d.submissions.at(-1), mail = q.sent;
    return {
      steps: [
        one("prepared", "Prepared by", prep?.userId, prep?.at), ...(revised ? [one("revised", "Last revised by", revised.userId, revised.at)] : []), one("reviewed", "Reviewed by", reviews?.by, reviews?.at, reviews?.note ?? null), one("approved", "Approved by", ok?.decidedById, ok ? ok.decidedAt ?? ok.createdAt : null, ok?.comment ?? null, ok && !ok.decidedById ? "Approval policy" : null),
        one("sent", "Sent by", mail?.sentById, mail?.sentAt, mail ? (mail.automatic ? "Sent at the planned time" : null) : "No quotation e-mail went out from SampBidX."), one("submitted", "Final version submitted by", sub?.submittedById, sub?.submittedAt, sub ? SUBMISSION_METHODS[sub.method as keyof typeof SUBMISSION_METHODS] ?? sub.method : null),
      ],
      versions: [...d.versions].reverse().slice(0, 12).map((v) => ({ id: v.id, number: v.number, revision: v.revision, event: VERSION_EVENT[v.event] ?? v.event, total: money ? str(v.grandTotal) : null, currency: v.currency, by: nameOf(v.createdById) ?? (v.createdById ? null : "Approval policy"), at: v.createdAt })),
    };
  }

  private followups(d: Loaded, nameOf: (x: string | null | undefined) => string | null) {
    const show = (t: Loaded["tasks"][number]) => ({ id: t.id, type: FOLLOWUP_TASK_TYPES[t.type as keyof typeof FOLLOWUP_TASK_TYPES] ?? t.type, method: t.emailLogId || t.sequenceId ? "E-mail" : null, action: t.nextAction, dueAt: t.dueAt, doneAt: t.completedAt, status: OPEN_TASKS.includes(t.status) && t.dueAt < new Date() ? "OVERDUE" : t.status, assignee: nameOf(t.assigneeId), assigneeId: t.assigneeId, outcome: t.outcome, notes: t.remarks, contact: t.contactName ?? t.contactEmail });
    const done = d.tasks.filter((t) => t.status === "COMPLETED").sort((a, b) => +(a.completedAt ?? a.updatedAt) - +(b.completedAt ?? b.updatedAt)), open = d.tasks.filter((t) => OPEN_TASKS.includes(t.status)); const replies = d.remarks.filter((r) => r.kind === "CLIENT_FEEDBACK"); const plan = d.sequences.at(-1);
    return { done: done.length, open: open.length, overdue: open.filter((t) => t.dueAt < new Date()).length, last: done.at(-1) ? show(done.at(-1)!) : null, next: open[0] ? show(open[0]) : null, list: [...open, ...done.reverse()].slice(0, 8).map(show), response: replies.at(-1) ? { text: stripQuotedReply(replies.at(-1)!.text).slice(0, 400), at: replies.at(-1)!.createdAt } : null, plan: plan ? { status: plan.status, sent: plan.attempts, max: plan.maxAttempts, nextAt: plan.nextAt } : null };
  }

  private outcome(d: Loaded, o: { money: boolean; nameOf: (x: string | null | undefined) => string | null; ended: Date | string | null; tracking: { state: string; projectStatus: string | null; pushStatus: string } | null }) {
    const { bid, rfq } = d; const x = bid.outcome as unknown as Outcome | null, kind = outcomeKind(bid.status), reasons = kind ? reasonList(kind) : {}; const agreed = lastOf(d.negotiations, (n) => n.kind === "AGREED"); const end = o.ended ? new Date(o.ended) : null, start = rfq?.receivedAt ?? bid.createdAt;
    const lines = bid.awardLines as unknown as AwardLine[] | null; const last = lastOf(d.history, (h) => h.to === bid.status);
    return {
      status: bid.status, label: BID_STATUS_LABELS[bid.status as BidStatus] ?? bid.status, kind: kind === "won" ? "won" : ["lost", "cancelled", "no_bid"].includes(bid.status) ? "closed" : bid.status === "on_hold" ? "hold" : "pending", currency: bid.currency, quoted: o.money ? str(bid.quotedValue) : null, negotiated: o.money ? str(agreed?.amount) : null, confirmed: o.money ? str(bid.awardedValue) : null, hidden: !o.money,
      // An open bid keeps the note of its last change there, which is no reason for a result.
      reason: kind || isDecided(bid.status) || bid.status === "on_hold" ? bid.outcomeReason : null, more: x?.secondary.map((s) => reasons[s] ?? s) ?? [], feedback: x?.clientCommunication ?? null, analysis: x?.internalAnalysis ?? null, competitor: x?.competitor ?? null, by: o.nameOf(last?.byId), closedAt: end, minutes: Math.max(0, Math.round((+(end ?? new Date()) - +start) / 60_000)), running: !end,
      conversion: bid.status === "converted_to_project" ? "Converted to project" : kind === "won" ? (o.tracking?.pushStatus === "PUSHED" ? "Handed over to SampTrek" : "Won, not converted yet") : null, project: o.tracking?.projectStatus ?? null, awarded: lines?.length ? lines.filter((l) => (l.awardedSample ?? 0) > 0 || Number(l.awardedValue ?? 0) > 0).length : null, scopes: lines?.length ?? null,
    };
  }
}
export const VERSION_EVENT: Record<string, string> = { SUBMITTED_FOR_APPROVAL: "Submitted for approval", APPROVED: "Approved", SUBMITTED: "Submitted", REVISED: "Revised" };
export type Loaded = Awaited<ReturnType<Bid360Service["load"]>>;
export const remarkLabel = (k: string) => REMARK_LABEL[k as keyof typeof REMARK_LABEL] ?? k;
export const sourceLabel = (k: string) => SOURCES[k] ?? k;
