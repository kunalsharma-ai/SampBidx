import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Patch, Post, Put, Query, Res } from "@nestjs/common";
import type { OnboardingSubmission, Prisma } from "@prisma/client";
import { createHash, randomUUID } from "crypto";
import ExcelJS from "exceljs";
import type { Response } from "express";
import {
  asText, DUPLICATE_REASON, HUB_CATEGORIES, HUB_OPEN_STATUSES, HUB_PICKABLE, HUB_PRIORITIES, HUB_SOURCES, HUB_STATUSES, HUB_TABS, hubCategoryLabel, hubField, hubFields, hubStatusLabel, mapAnswers, missingItems, normDomain, toCountryCode,
  type HubProfile, type OnboardingKind, type ProfileValue,
} from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { CompaniesService } from "../directory/companies.service";
import { NotifyService } from "../notifications/notify.service";
import { checkFile } from "./filecheck";
import { featureFor, HubService, MAX_DOC_BYTES, taxHash, unseal, type Duplicate } from "./hub.service";

const PAGE = 25;
const INLINE = ["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp"];
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const DAY = 86400_000;
const category = z.enum(HUB_CATEGORIES.map((c) => c.key) as [string, ...string[]]);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const profileInput = z.record(z.string().max(60), z.union([z.string().max(10_000), z.array(z.string().max(300)).max(200), z.null()]));
const listQuery = z.object({
  q: z.string().trim().max(200).optional(), status: z.string().max(200).optional(), priority: z.enum(HUB_PRIORITIES).optional(), country: z.string().max(80).optional(), service: z.string().max(300).optional(),
  assignee: z.string().max(60).optional(), docs: z.enum(["with", "without"]).optional(), from: day.optional(), to: day.optional(), followUpBy: day.optional(), unread: z.enum(["1"]).optional(), merged: z.enum(["1"]).optional(),
  sort: z.enum(["received", "name", "followUp", "priority", "status", "updated"]).default("received"), dir: z.enum(["asc", "desc"]).default("desc"), page: z.coerce.number().int().min(1).max(100_000).default(1),
});
type ListQuery = z.infer<typeof listQuery>;
/** Excel and CSV readers must never run a value as a formula. */
const cell = (v: unknown) => { const s = v === null || v === undefined ? "" : String(v); return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; };
const endOf = (d: string) => new Date(new Date(`${d}T00:00:00Z`).getTime() + DAY - 1);

/** Onboarding Hub: submissions, profiles, documents, workflow and adding to Clients or Vendors. `side` is clients or vendors. */
@Controller("onboarding")
export class HubController {
  constructor(private prisma: PrismaService, private audit: AuditService, private hub: HubService, private companies: CompaniesService, private notify: NotifyService) {}

  private open(u: AuthUser, side: string, level: "view" | "edit" | "full" = "view") { const kind = this.hub.side(side); this.hub.need(u, kind, level); return kind; }
  private async names(ids: (string | null | undefined)[]) {
    const list = [...new Set(ids.filter(Boolean) as string[])];
    return new Map((list.length ? await this.prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, name: true } }) : []).map((x) => [x.id, x.name]));
  }
  /** Which sides this person has, why the others are locked, and unread counts for the menu badge. */
  @Get("access")
  async access(@CurrentUser() u: AuthUser) {
    if (u.isPlatform) throw new ForbiddenException("Console accounts cannot open client business data");
    const one = async (kind: OnboardingKind) => {
      const a = u.access[featureFor(kind)];
      if (!a || a.level === "none") return { state: "locked" as const, reason: this.hub.lockReason(u, kind), level: "none", unread: 0, canManage: false, canAdd: false };
      return { state: "active" as const, reason: null, level: a.level, unread: await this.prisma.onboardingSubmission.count({ where: { AND: [this.hub.where(u, kind), { unread: true, mergedIntoId: null, status: { not: "DRAFT" } }] } }), canManage: this.hub.canManage(u, kind), canAdd: this.hub.canAdd(u, kind) };
    };
    const [clients, vendors] = await Promise.all([one("CLIENT"), one("VENDOR")]);
    return { clients, vendors, unread: clients.unread + vendors.unread };
  }

  @Get(":side/options")
  async options(@CurrentUser() u: AuthUser, @Param("side") side: string) {
    const kind = this.open(u, side);
    const rows = await this.prisma.onboardingSubmission.findMany({ where: this.hub.where(u, kind), select: { country: true, services: true, assigneeId: true }, take: 20_000 });
    const names = await this.names(rows.map((r) => r.assigneeId));
    return { countries: [...new Set(rows.map((r) => r.country).filter(Boolean))].sort(), services: [...new Set(rows.flatMap((r) => r.services))].sort().slice(0, 300), assignees: [...names].map(([id, name]) => ({ id, name })), people: await this.hub.assignable(u, kind) };
  }

  // ---------------------------------------------------------------- dashboard

  @Get(":side/dashboard")
  async dashboard(@CurrentUser() u: AuthUser, @Param("side") side: string) {
    const kind = this.open(u, side);
    const now = new Date();
    const scope: Prisma.OnboardingSubmissionWhereInput = { AND: [this.hub.where(u, kind), { status: { not: "DRAFT" }, mergedIntoId: null }] };
    const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - ((now.getUTCDay() + 6) % 7)));
    const start = new Date(monday.getTime() - 11 * 7 * DAY);
    const card = { id: true, ref: true, name: true, status: true, country: true, receivedAt: true, unread: true, priority: true } as const;
    const pendingDocs: Prisma.OnboardingSubmissionWhereInput = { OR: [{ status: "DOCS_PENDING" }, { status: { in: [...HUB_OPEN_STATUSES] }, documents: { some: { current: true, missing: true } } }] };
    const [byStatus, unread, docsPending, followUps, dates, geo, recent, pending, documents, decisions, connections] = await Promise.all([
      this.prisma.onboardingSubmission.groupBy({ by: ["status"], where: scope, _count: true }),
      this.prisma.onboardingSubmission.count({ where: { AND: [scope, { unread: true }] } }),
      this.prisma.onboardingSubmission.count({ where: { AND: [scope, pendingDocs] } }),
      this.prisma.onboardingSubmission.count({ where: { AND: [scope, { followUpAt: { lte: endOf(now.toISOString().slice(0, 10)) }, status: { notIn: ["ADDED", "REJECTED", "DUPLICATE"] } }] } }),
      this.prisma.onboardingSubmission.findMany({ where: { AND: [scope, { OR: [{ receivedAt: { gte: start } }, { approvedAt: { gte: start } }, { addedAt: { gte: start } }] }] }, select: { receivedAt: true, approvedAt: true, addedAt: true } }),
      this.prisma.onboardingSubmission.findMany({ where: scope, select: { country: true, services: true } }),
      this.prisma.onboardingSubmission.findMany({ where: scope, select: card, orderBy: { receivedAt: "desc" }, take: 6 }),
      this.prisma.onboardingSubmission.findMany({ where: { AND: [scope, { status: { in: [...HUB_OPEN_STATUSES] } }] }, select: card, orderBy: [{ priority: "desc" }, { receivedAt: "asc" }], take: 6 }),
      this.prisma.onboardingDocument.findMany({ where: { submission: scope, current: true }, select: { id: true, name: true, category: true, missing: true, createdAt: true, submission: { select: { id: true, ref: true, name: true } } }, orderBy: { createdAt: "desc" }, take: 6 }),
      this.prisma.onboardingActivity.findMany({ where: { submission: scope, action: "status", to: { in: ["APPROVED", "REJECTED"] } }, include: { submission: { select: { id: true, ref: true, name: true } } }, orderBy: { at: "desc" }, take: 6 }),
      this.hub.canManage(u, kind) ? this.prisma.onboardingIntegration.findMany({ where: { tenantId: u.tenantId as string, kind, deletedAt: null }, select: { id: true, name: true, enabled: true, lastSuccessAt: true, lastFailureAt: true, lastError: true, receivedCount: true, failedCount: true } }) : null,
    ]);
    const week = (d: Date | null) => { if (!d || d < start) return -1; return Math.min(11, Math.floor((d.getTime() - start.getTime()) / (7 * DAY))); };
    const trend = Array.from({ length: 12 }, (_, i) => ({ week: new Date(start.getTime() + i * 7 * DAY).toISOString().slice(0, 10), received: 0, approved: 0, added: 0 }));
    for (const r of dates) for (const [k, d] of [["received", r.receivedAt], ["approved", r.approvedAt], ["added", r.addedAt]] as const) { const w = week(d); if (w >= 0) trend[w][k]++; }
    const top = (list: string[]) => { const m = new Map<string, number>(); for (const x of list) m.set(x, (m.get(x) ?? 0) + 1); return [...m].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count).slice(0, 8); };
    const who = await this.names(decisions.map((d) => d.actorId));
    const failed = connections ? new Map((await this.prisma.onboardingDelivery.groupBy({ by: ["integrationId"], where: { tenantId: u.tenantId as string, kind, state: "FAILED" }, _count: true })).map((x) => [x.integrationId, x._count])) : new Map();
    return {
      total: byStatus.reduce((n, x) => n + x._count, 0), byStatus: HUB_STATUSES.map((s) => ({ status: s.key, label: hubStatusLabel(s.key, kind), count: byStatus.find((x) => x.status === s.key)?._count ?? 0 })),
      unread, docsPending, followUpsDue: followUps, trend, byCountry: top(geo.map((g) => g.country ?? "Not given")), byService: top(geo.flatMap((g) => g.services)), recent, pending, documents,
      decisions: decisions.map((d) => ({ id: d.id, decision: d.to, at: d.at, by: who.get(d.actorId ?? "") ?? null, note: d.note, submission: d.submission })),
      connections: connections?.map((c) => ({ ...c, waiting: failed.get(c.id) ?? 0 })) ?? null,
    };
  }

  // ---------------------------------------------------------------- lists

  private filter(u: AuthUser, kind: OnboardingKind, f: ListQuery): Prisma.OnboardingSubmissionWhereInput {
    const statuses = f.status?.split(",").filter(Boolean);
    const and: Prisma.OnboardingSubmissionWhereInput[] = [this.hub.where(u, kind), { mergedIntoId: f.merged ? { not: null } : null }];
    if (statuses?.length) and.push({ status: { in: statuses } });
    if (f.q) and.push({ OR: ["name", "ref", "formRef", "contactName", "email"].map((k) => ({ [k]: { contains: f.q, mode: "insensitive" } })) });
    if (f.priority) and.push({ priority: HUB_PRIORITIES.indexOf(f.priority) });
    if (f.country) and.push({ country: f.country });
    if (f.service) and.push({ services: { has: f.service } });
    if (f.assignee) and.push({ assigneeId: f.assignee === "none" ? null : f.assignee });
    if (f.docs) and.push({ documents: f.docs === "with" ? { some: { current: true, missing: false } } : { none: { current: true, missing: false } } });
    if (f.from) and.push({ receivedAt: { gte: new Date(`${f.from}T00:00:00Z`) } });
    if (f.to) and.push({ receivedAt: { lte: endOf(f.to) } });
    if (f.followUpBy) and.push({ followUpAt: { lte: endOf(f.followUpBy) } });
    if (f.unread) and.push({ unread: true });
    return { AND: and };
  }
  private order(f: ListQuery): Prisma.OnboardingSubmissionOrderByWithRelationInput[] {
    const by: Record<ListQuery["sort"], Prisma.OnboardingSubmissionOrderByWithRelationInput> = { received: { receivedAt: f.dir }, name: { name: f.dir }, followUp: { followUpAt: { sort: f.dir, nulls: "last" } }, priority: { priority: f.dir }, status: { status: f.dir }, updated: { updatedAt: f.dir } };
    return [...(f.unread ? [] : f.sort === "received" && f.status === "NEW" ? [{ unread: "desc" as const }] : []), by[f.sort], { id: "asc" }];
  }

  @Get(":side/submissions")
  async list(@CurrentUser() u: AuthUser, @Param("side") side: string, @Query() query: unknown) {
    const kind = this.open(u, side), f = parse(listQuery, query);
    const where = this.filter(u, kind, f);
    const [total, rows] = await Promise.all([
      this.prisma.onboardingSubmission.count({ where }),
      this.prisma.onboardingSubmission.findMany({ where, orderBy: this.order(f), skip: (f.page - 1) * PAGE, take: PAGE, select: { id: true, ref: true, formRef: true, name: true, contactName: true, email: true, country: true, services: true, status: true, priority: true, source: true, unread: true, assigneeId: true, followUpAt: true, duplicates: true, receivedAt: true, updatedAt: true, _count: { select: { documents: { where: { current: true, missing: false } } } } } }),
    ]);
    const names = await this.names(rows.map((r) => r.assigneeId));
    return { total, page: f.page, pages: Math.max(1, Math.ceil(total / PAGE)), items: rows.map(({ _count, duplicates, ...r }) => ({ ...r, priority: HUB_PRIORITIES[r.priority], assignee: r.assigneeId ? names.get(r.assigneeId) ?? null : null, documents: _count.documents, duplicates: (duplicates as unknown as Duplicate[]).length })) };
  }

  @Get(":side/export")
  async export(@CurrentUser() u: AuthUser, @Param("side") side: string, @Query() query: Record<string, string>, @Res() res: Response) {
    const kind = this.open(u, side), f = parse(listQuery, query), format = query.format === "csv" ? "csv" : "xlsx";
    const rows = await this.prisma.onboardingSubmission.findMany({ where: this.filter(u, kind, f), orderBy: this.order(f), take: 10_000, omit: { data: true, originalEnc: true, extraEnc: true, formProfileEnc: true, sensitiveEnc: true } });
    const names = await this.names(rows.map((r) => r.assigneeId));
    const fields = hubFields(kind).filter((x) => !x.sensitive);
    const head = ["Number", "Form reference", "Status", "Priority", "Assignee", "Received", "Follow-up", "Source", ...fields.map((x) => x.label), "Pending action", "Remarks"];
    const data = rows.map((r) => [r.ref, r.formRef, hubStatusLabel(r.status, kind), HUB_PRIORITIES[r.priority].toLowerCase(), r.assigneeId ? names.get(r.assigneeId) : "", r.receivedAt.toISOString().slice(0, 10), r.followUpAt?.toISOString().slice(0, 10), HUB_SOURCES[r.source] ?? r.source, ...fields.map((x) => asText((r.profile as HubProfile)[x.key])), r.pendingAction, r.remarks].map(cell));
    await this.audit.log(u, "onboarding.exported", { entityType: "OnboardingSubmission", details: { side, format, rows: rows.length } });
    const name = `onboarding-${side}-${new Date().toISOString().slice(0, 10)}.${format}`;
    if (format === "csv") return this.send(res, name, "text/csv; charset=utf-8", Buffer.from("\uFEFF" + [head, ...data].map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(",")).join("\r\n")));
    const wb = new ExcelJS.Workbook();
    this.sheet(wb, side === "clients" ? "Clients" : "Vendors", head, data);
    this.send(res, name, XLSX, Buffer.from(await wb.xlsx.writeBuffer()));
  }
  private sheet(wb: ExcelJS.Workbook, name: string, head: string[], rows: string[][]) {
    const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
    ws.addRow(head).font = { bold: true };
    for (const r of rows) ws.addRow(r);
    ws.columns.forEach((c, i) => { c.width = Math.min(50, Math.max(12, head[i].length + 2, ...rows.slice(0, 100).map((r) => (r[i] ?? "").length))); });
  }
  private send(res: Response, name: string, mime: string, data: Buffer, inline = false) {
    res.setHeader("Content-Type", mime);
    res.setHeader("Content-Disposition", `${inline ? "inline" : "attachment"}; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
    res.setHeader("Cache-Control", "private, no-store");
    res.send(data);
  }

  /** A person adds a client or vendor who sent details another way, such as by e-mail. */
  @Post(":side/submissions")
  async manual(@CurrentUser() u: AuthUser, @Param("side") side: string, @Body() body: unknown) {
    const kind = this.open(u, side, "edit");
    const b = parse(z.object({ profile: profileInput }), body);
    const profile = this.clean(kind, b.profile);
    if (!asText(profile.companyName as ProfileValue)) throw new BadRequestException({ message: "Enter the company name", fields: [{ path: "companyName", message: "Required" }] });
    const list = Object.entries(profile).filter(([, v]) => v !== null).map(([k, v]) => ({ path: k, label: hubField(k)!.label, value: v as ProfileValue }));
    const r = await this.hub.store(u.tenantId as string, kind, { formRef: null, submittedAt: null, original: Object.fromEntries(list.map((a) => [a.path, a.value])), answers: list, files: [], hash: randomUUID(), isTest: false }, { source: "MANUAL", fieldMap: Object.fromEntries(list.map((a) => [a.path, a.path])), auto: false, actorId: u.id, assigneeId: u.level === "member" ? u.id : null });
    await this.prisma.onboardingSubmission.update({ where: { id: r.submission.id }, data: { unread: false } });
    await this.audit.log(u, "onboarding.added_by_hand", { entityType: "OnboardingSubmission", entityId: r.submission.id, details: { ref: r.submission.ref } });
    return { id: r.submission.id, ref: r.submission.ref };
  }
  private clean(kind: OnboardingKind, input: Record<string, string | string[] | null>) {
    const out: Record<string, ProfileValue | null> = {};
    for (const [k, v] of Object.entries(input)) {
      const f = hubFields(kind).find((x) => x.key === k);
      if (!f) throw new BadRequestException(`Unknown field ${k}`);
      if (f.rule === "list") { const l = (Array.isArray(v) ? v : (v ?? "").split(/[,;\n]+/)).map((x) => x.trim()).filter(Boolean); out[k] = l.length ? [...new Set(l)] : null; }
      else { const t = asText(v).trim(); out[k] = t || null; }
      const t = asText(out[k]);
      if (t && f.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) throw new BadRequestException({ message: `${f.label}: enter a valid email`, fields: [{ path: k, message: "Enter a valid email" }] });
    }
    return out;
  }

  // ---------------------------------------------------------------- one record

  @Get(":side/submissions/:id")
  async get(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Query("reveal") reveal?: string) {
    const kind = this.open(u, side);
    const s = await this.hub.find(u, kind, id, true);
    const full = u.access[featureFor(kind)].level === "full", show = reveal === "1";
    if (show && !full) throw new ForbiddenException("Only people with full onboarding access can see bank and tax details");
    if (s.unread) {
      await this.prisma.onboardingSubmission.update({ where: { id }, data: { unread: false } });
      s.unread = false;
    }
    await this.audit.log(u, show ? "onboarding.sensitive_viewed" : "onboarding.viewed", { entityType: "OnboardingSubmission", entityId: id, details: { ref: s.ref } });
    return this.view(u, kind, s, show);
  }

  private async view(u: AuthUser, kind: OnboardingKind, s: OnboardingSubmission, show = false) {
    const tenantId = u.tenantId as string;
    const [docs, notes, activity] = await Promise.all([
      this.prisma.onboardingDocument.findMany({ where: { submissionId: s.id }, orderBy: [{ createdAt: "desc" }, { version: "desc" }] }),
      this.prisma.onboardingNote.findMany({ where: { submissionId: s.id }, orderBy: { createdAt: "desc" } }),
      this.prisma.onboardingActivity.findMany({ where: { submissionId: s.id }, orderBy: { at: "desc" }, take: 500 }),
    ]);
    const dups = s.duplicates as unknown as Duplicate[];
    const [others, mergedInto, mergedFrom, company] = await Promise.all([
      dups.length ? this.prisma.onboardingSubmission.findMany({ where: { AND: [this.hub.where(u, kind), { id: { in: dups.map((d) => d.id) }, mergedIntoId: null }] }, select: { id: true, ref: true, name: true, status: true, receivedAt: true } }) : [],
      s.mergedIntoId ? this.prisma.onboardingSubmission.findFirst({ where: { id: s.mergedIntoId, tenantId, kind }, select: { id: true, ref: true, name: true } }) : null,
      this.prisma.onboardingSubmission.findMany({ where: { tenantId, kind, mergedIntoId: s.id }, select: { id: true, ref: true, name: true } }),
      s.companyId ? this.prisma.company.findFirst({ where: { id: s.companyId, tenantId }, select: { id: true, code: true, name: true } }) : null,
    ]);
    const names = await this.names([s.assigneeId, ...notes.map((n) => n.authorId), ...activity.map((a) => a.actorId), ...docs.map((d) => d.addedById)]);
    const profile = this.hub.fullProfile(s), form = unseal<HubProfile>(s.formProfileEnc, {}), edited = s.edited as Record<string, { at: string; by: string }>;
    const editors = await this.names(Object.values(edited).map((e) => e.by));
    const original = this.hub.original(s), used = mapAnswers(kind, original, {}, true).used;
    const level = u.access[featureFor(kind)].level;
    return {
      id: s.id, side: kind === "CLIENT" ? "clients" : "vendors", ref: s.ref, formRef: s.formRef, name: s.name, status: s.status, source: s.source, priority: HUB_PRIORITIES[s.priority], assigneeId: s.assigneeId, assignee: s.assigneeId ? names.get(s.assigneeId) ?? null : null,
      followUpAt: s.followUpAt, pendingAction: s.pendingAction, remarks: s.remarks, submittedAt: s.submittedAt, receivedAt: s.receivedAt, approvedAt: s.approvedAt, addedAt: s.addedAt, updatedAt: s.updatedAt, contactId: s.contactId, company, mergedInto, mergedFrom,
      profile: Object.fromEntries(hubFields(kind).filter((f) => profile[f.key] !== undefined).map((f) => [f.key, this.hub.maskField(f.key, profile[f.key], show)])),
      edited: Object.fromEntries(Object.entries(edited).map(([k, e]) => [k, { at: e.at, by: editors.get(e.by) ?? null, original: this.hub.maskField(k, form[k], show) ?? null }])),
      extra: this.hub.showAnswers(kind, this.hub.extra(s), show), original: this.hub.showAnswers(kind, original, show, used), revealed: show,
      archivedAt: s.archivedAt, hasSensitive: Object.keys(this.hub.secrets(s)).length > 0,
      documents: docs.map(({ tenantId: _t, attachmentId, ...d }) => ({ ...d, available: !!attachmentId, addedBy: d.addedById ? names.get(d.addedById) ?? null : null })),
      notes: notes.map((n) => ({ id: n.id, body: n.body, author: n.authorId ? names.get(n.authorId) ?? null : null, createdAt: n.createdAt })),
      activity: activity.map((a) => ({ id: a.id, action: a.action, field: a.field, from: a.from, to: a.to, note: a.note, actor: a.actorId ? names.get(a.actorId) ?? "Former user" : null, at: a.at })),
      duplicates: others.map((o) => ({ ...o, reasons: (dups.find((d) => d.id === o.id)?.reasons ?? []).map((r) => DUPLICATE_REASON[r] ?? r) })),
      missing: missingItems(profile, docs.filter((d) => d.current && !d.missing).map((d) => d.category)),
      can: s.archivedAt ? { edit: false, work: false, decide: false, reveal: level === "full", add: false } : { edit: level !== "view" && s.status !== "ADDED" && !s.mergedIntoId, work: level !== "view", decide: level === "full" && !s.mergedIntoId, reveal: level === "full", add: this.hub.canAdd(u, kind) && s.status === "APPROVED" && !s.mergedIntoId },
    };
  }

  private async editable(u: AuthUser, kind: OnboardingKind, id: string) {
    const s = await this.hub.find(u, kind, id);
    if (s.status === "DRAFT") throw new BadRequestException("Finish and submit the draft first");
    if (s.mergedIntoId) throw new BadRequestException("This record was merged into another one");
    return s;
  }

  /** Edits profile fields. The form's own value stays visible next to an edited one. */
  @Put(":side/submissions/:id/fields")
  async fields(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Body() body: unknown) {
    const kind = this.open(u, side, "edit");
    const input = this.clean(kind, parse(z.object({ fields: profileInput }), body).fields);
    const full = u.access[featureFor(kind)].level === "full";
    await this.editable(u, kind, id);
    const changed = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "OnboardingSubmission" WHERE id = ${id} FOR UPDATE`;
      const s = await tx.onboardingSubmission.findUniqueOrThrow({ where: { id } });
      if (s.status === "ADDED") throw new BadRequestException("This record was already added. Change the details in the clients or vendors list.");
      const profile = this.hub.fullProfile(s), form = unseal<HubProfile>(s.formProfileEnc, {}), edited = { ...(s.edited as Record<string, unknown>) };
      const keys: string[] = [];
      for (const [k, v] of Object.entries(input)) {
        const f = hubField(k)!;
        if (f.sensitive && asText(v).includes("•")) continue; // masked: not changed
        if (asText(profile[k]) === asText(v)) continue;
        if (f.sensitive && !full) throw new ForbiddenException("Only people with full onboarding access can change bank and tax details");
        await this.hub.act(tx, s, "field", { field: f.label, from: asText(this.hub.maskField(k, profile[k], false)), to: asText(this.hub.maskField(k, v ?? undefined, false)), actorId: u.id });
        if (v === null) delete profile[k]; else profile[k] = v;
        if (asText(v) === asText(form[k])) delete edited[k]; else edited[k] = { at: new Date().toISOString(), by: u.id };
        keys.push(k);
      }
      if (keys.length) {
        const up = await tx.onboardingSubmission.update({ where: { id }, data: { ...this.hub.columns(profile, s.formRef), edited: edited as object } });
        await this.hub.refreshDuplicates(tx, up);
      }
      return keys;
    });
    if (changed.length) await this.audit.log(u, "onboarding.edited", { entityType: "OnboardingSubmission", entityId: id, details: { fields: changed } });
    return this.view(u, kind, await this.hub.find(u, kind, id));
  }

  @Patch(":side/submissions/:id")
  async workflow(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Body() body: unknown) {
    const kind = this.open(u, side, "edit");
    const b = parse(z.object({
      status: z.enum(HUB_PICKABLE as [string, ...string[]], { error: "Choose another status. “Added” is set when you add the record to the list." }).optional(), reason: z.string().trim().max(1000).optional(), priority: z.enum(HUB_PRIORITIES).optional(),
      assigneeId: z.string().uuid().nullable().optional(), followUpAt: day.nullable().optional(), pendingAction: z.string().trim().max(1000).nullable().optional(), remarks: z.string().trim().max(5000).nullable().optional(),
    }), body);
    const before = await this.editable(u, kind, id);
    const full = u.access[featureFor(kind)].level === "full";
    const people = b.assigneeId ? await this.hub.assignable(u, kind) : [];
    if (b.assigneeId && b.assigneeId !== before.assigneeId && !people.some((p) => p.id === b.assigneeId)) throw new BadRequestException("This person cannot work on this side. Hand the side to their workspace first.");
    const saved = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "OnboardingSubmission" WHERE id = ${id} FOR UPDATE`;
      const s = await tx.onboardingSubmission.findUniqueOrThrow({ where: { id } });
      const data: Prisma.OnboardingSubmissionUncheckedUpdateInput = {};
      const act = (action: string, from: string | null, to: string | null, note?: string) => this.hub.act(tx, s, action, { from, to, note, actorId: u.id });
      if (b.status && b.status !== s.status) {
        if (s.status === "ADDED") throw new BadRequestException("This record was already added. Its status is final.");
        if (!full && [b.status, s.status].some((x) => ["APPROVED", "REJECTED"].includes(x))) throw new ForbiddenException("Only people with full onboarding access can approve, reject or reopen");
        const decided = ["APPROVED", "REJECTED"].includes(b.status);
        Object.assign(data, { status: b.status, approvedAt: b.status === "APPROVED" ? new Date() : null }, decided ? { reviewedAt: new Date(), reviewedById: u.id, reviewNote: b.reason ?? null } : {});
        await act("status", s.status, b.status, b.reason);
      }
      if (b.priority && HUB_PRIORITIES.indexOf(b.priority) !== s.priority) { data.priority = HUB_PRIORITIES.indexOf(b.priority); await act("priority", HUB_PRIORITIES[s.priority], b.priority); }
      if (b.assigneeId !== undefined && b.assigneeId !== s.assigneeId) {
        const names = await this.names([s.assigneeId, b.assigneeId]);
        data.assigneeId = b.assigneeId;
        await act("assignee", names.get(s.assigneeId ?? "") ?? null, names.get(b.assigneeId ?? "") ?? null);
      }
      if (b.followUpAt !== undefined) {
        const was = s.followUpAt?.toISOString().slice(0, 10) ?? null;
        if (was !== b.followUpAt) { data.followUpAt = b.followUpAt ? new Date(`${b.followUpAt}T00:00:00Z`) : null; data.followUpNotifiedAt = null; await act("follow_up", was, b.followUpAt); }
      }
      if (b.pendingAction !== undefined && (b.pendingAction || null) !== s.pendingAction) { data.pendingAction = b.pendingAction || null; await act("pending_action", s.pendingAction, b.pendingAction || null); }
      if (b.remarks !== undefined && (b.remarks || null) !== s.remarks) { data.remarks = b.remarks || null; await act("remarks", s.remarks, b.remarks || null); }
      return Object.keys(data).length ? tx.onboardingSubmission.update({ where: { id }, data }) : s;
    });
    if (b.status && b.status !== before.status) {
      await this.audit.log(u, "onboarding.status", { entityType: "OnboardingSubmission", entityId: id, details: { from: before.status, to: b.status, reason: b.reason } });
      if (["APPROVED", "REJECTED"].includes(b.status)) await this.notify.send([before.createdById, before.assigneeId].filter((x): x is string => !!x && x !== u.id), { category: kind === "CLIENT" ? "client_onboarding" : "vendor_onboarding", type: "onboarding.decided", params: { ref: before.ref, decision: b.status.toLowerCase() }, link: this.hub.link(before), tenantId: before.tenantId });
    }
    if (saved.assigneeId && saved.assigneeId !== before.assigneeId && saved.assigneeId !== u.id) await this.notify.send([saved.assigneeId], { category: kind === "CLIENT" ? "client_onboarding" : "vendor_onboarding", type: "onboarding.assigned", params: { ref: saved.ref, name: saved.name }, link: this.hub.link(saved), tenantId: saved.tenantId });
    return this.view(u, kind, await this.hub.find(u, kind, id));
  }

  @Post(":side/submissions/:id/notes")
  async note(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Body() body: unknown) {
    const kind = this.open(u, side, "edit");
    const b = parse(z.object({ body: z.string().trim().min(1, "Write a note").max(5000) }), body);
    const s = await this.editable(u, kind, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.onboardingNote.create({ data: { tenantId: s.tenantId, kind, submissionId: id, body: b.body, authorId: u.id } });
      await this.hub.act(tx, s, "note", { actorId: u.id });
    });
    return this.view(u, kind, s);
  }

  // ---------------------------------------------------------------- documents

  @Get(":side/documents")
  async documents(@CurrentUser() u: AuthUser, @Param("side") side: string, @Query("category") cat?: string, @Query("q") q?: string, @Query("page") page = "1") {
    const kind = this.open(u, side);
    const n = Math.max(1, Number(page) || 1);
    const where: Prisma.OnboardingDocumentWhereInput = { current: true, submission: { AND: [this.hub.where(u, kind), { mergedIntoId: null, status: { not: "DRAFT" } }] }, ...(cat ? { category: cat } : {}), ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { submission: { name: { contains: q, mode: "insensitive" } } }, { submission: { ref: { contains: q, mode: "insensitive" } } }] } : {}) };
    const [total, rows, counts] = await Promise.all([
      this.prisma.onboardingDocument.count({ where }),
      this.prisma.onboardingDocument.findMany({ where, include: { submission: { select: { id: true, ref: true, name: true } } }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip: (n - 1) * PAGE, take: PAGE }),
      this.prisma.onboardingDocument.groupBy({ by: ["category"], where: { ...where, category: undefined }, _count: true }),
    ]);
    return { total, page: n, pages: Math.max(1, Math.ceil(total / PAGE)), counts: Object.fromEntries(counts.map((c) => [c.category, c._count])), items: rows.map((d) => ({ id: d.id, name: d.name, category: d.category, mime: d.mime, size: d.size, version: d.version, missing: d.missing, missingWhy: d.missingWhy, available: !!d.attachmentId, createdAt: d.createdAt, submission: d.submission })) };
  }

  @Post(":side/submissions/:id/documents")
  async upload(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Body() body: unknown) {
    const kind = this.open(u, side, "edit");
    const b = parse(z.object({ name: z.string().trim().min(1).max(200), dataBase64: z.string().min(1), category: category.default("OTHER"), label: z.string().trim().max(200).optional(), replaces: z.string().uuid().optional() }), body);
    const s = await this.editable(u, kind, id);
    const data = Buffer.from(b.dataBase64, "base64");
    if (data.length > MAX_DOC_BYTES) throw new BadRequestException("Files can be at most 15 MB");
    const c = checkFile(b.name, data);
    if (!c.ok) throw new BadRequestException(c.why);
    const old = b.replaces ? await this.prisma.onboardingDocument.findFirst({ where: { id: b.replaces, submissionId: id, current: true } }) : null;
    if (b.replaces && !old) throw new BadRequestException("The document to replace has changed. Refresh and try again.");
    await this.prisma.$transaction(async (tx) => {
      if (old && !(await tx.onboardingDocument.updateMany({ where: { id: old.id, current: true }, data: { current: false } })).count) throw new ConflictException("The document was replaced by someone else. Refresh and try again.");
      const att = await tx.attachment.create({ data: { tenantId: s.tenantId, ownerId: "onboarding", scope: "onboarding_hub", name: b.name.replace(/[\\/\0\r\n]/g, "_"), mime: c.type.mime, size: data.length, data: new Uint8Array(data) }, select: { id: true, name: true } });
      await tx.onboardingDocument.create({ data: { tenantId: s.tenantId, kind, submissionId: id, attachmentId: att.id, category: old?.category ?? b.category, label: b.label ?? old?.label, name: att.name, mime: c.type.mime, size: data.length, sha256: createHash("sha256").update(data).digest("hex"), fieldName: old?.fieldName, versionGroup: old?.versionGroup ?? randomUUID(), version: (old?.version ?? 0) + 1, addedById: u.id } });
      await this.hub.act(tx, s, old ? "document_replaced" : "document_added", { from: old?.name, to: att.name, actorId: u.id });
    }, { timeout: 60_000 });
    await this.audit.log(u, "onboarding.document_added", { entityType: "OnboardingSubmission", entityId: id, details: { name: b.name, replaced: !!old } });
    return this.view(u, kind, s);
  }

  @Patch(":side/documents/:docId")
  async categorise(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("docId") docId: string, @Body() body: unknown) {
    const kind = this.open(u, side, "edit");
    const b = parse(z.object({ category: category.optional(), label: z.string().trim().max(200).nullable().optional() }), body);
    const d = await this.doc(u, kind, docId);
    await this.prisma.$transaction(async (tx) => {
      await tx.onboardingDocument.updateMany({ where: { versionGroup: d.versionGroup, submissionId: d.submissionId }, data: { category: b.category, label: b.label } });
      if (b.category && b.category !== d.category) await this.hub.act(tx, d.submission, "document_category", { field: d.name, from: hubCategoryLabel(d.category), to: hubCategoryLabel(b.category), actorId: u.id });
    });
    return { ok: true };
  }
  private async doc(u: AuthUser, kind: OnboardingKind, id: string, archivedToo = false) {
    const d = await this.prisma.onboardingDocument.findFirst({ where: { id, submission: this.hub.where(u, kind, archivedToo) }, include: { submission: true } });
    if (!d) throw new NotFoundException("Document not found");
    return d;
  }

  @Get(":side/documents/:docId/file")
  async file(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("docId") docId: string, @Res() res: Response, @Query("inline") inline?: string) {
    const kind = this.open(u, side);
    const d = await this.doc(u, kind, docId, true);
    const a = d.attachmentId ? await this.prisma.attachment.findFirst({ where: { id: d.attachmentId, tenantId: u.tenantId } }) : null;
    if (!a) throw new NotFoundException(d.missing ? "This file was not received" : "File not found");
    await this.audit.log(u, "onboarding.document_downloaded", { entityType: "OnboardingSubmission", entityId: d.submissionId, details: { document: d.id, name: d.name } });
    const mime = d.mime ?? "application/octet-stream";
    this.send(res, d.name, mime, Buffer.from(a.data), inline === "1" && INLINE.includes(mime));
  }

  /** One record as a workbook. Tax and bank details stay masked. */
  @Get(":side/submissions/:id/workbook")
  async workbook(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Res() res: Response) {
    const kind = this.open(u, side);
    const v = await this.view(u, kind, await this.hub.find(u, kind, id, true));
    const wb = new ExcelJS.Workbook();
    const rows = (list: unknown[][]) => list.map((r) => r.map(cell));
    this.sheet(wb, "Profile", ["Section", "Field", "Value", "Form's original value"], rows([["Record", "Number", v.ref, ""], ["Record", "Form reference", v.formRef, ""], ["Record", "Status", hubStatusLabel(v.status, kind), ""], ...hubFields(kind).map((f) => [HUB_TABS.find((t) => t.key === f.tab)!.label, f.label, asText(v.profile[f.key]), v.edited[f.key] ? asText(v.edited[f.key].original) : ""])]));
    this.sheet(wb, "Additional information", ["Question", "Answer"], rows(v.extra.map((a) => [a.label, asText(a.value)])));
    this.sheet(wb, "Original submission", ["Field", "Question", "Answer"], rows(v.original.map((a) => [a.path, a.label, asText(a.value)])));
    this.sheet(wb, "Documents", ["Name", "Category", "Version", "Size (bytes)", "SHA-256", "Added", "State"], rows(v.documents.map((d) => [d.name, hubCategoryLabel(d.category), d.version, d.size, d.sha256, d.createdAt.toISOString(), d.missing ? d.missingWhy : d.current ? "Current" : "Older version"])));
    this.sheet(wb, "Notes", ["When", "Who", "Note"], rows(v.notes.map((n) => [n.createdAt.toISOString(), n.author, n.body])));
    this.sheet(wb, "Activity", ["When", "Who", "What", "Field", "From", "To", "Note"], rows(v.activity.map((a) => [a.at.toISOString(), a.actor ?? "Form or system", a.action.replace(/_/g, " "), a.field, a.from, a.to, a.note])));
    await this.audit.log(u, "onboarding.workbook_downloaded", { entityType: "OnboardingSubmission", entityId: id, details: { ref: v.ref } });
    this.send(res, `${v.ref}.xlsx`, XLSX, Buffer.from(await wb.xlsx.writeBuffer()));
  }

  // ---------------------------------------------------------------- merge

  /** Merges this record into another one of the same side. The merged record stays, marked, and its documents and notes are copied across. */
  @Post(":side/submissions/:id/merge")
  @HttpCode(200)
  async merge(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Body() body: unknown) {
    const kind = this.open(u, side, "edit");
    const b = parse(z.object({ intoId: z.string().uuid(), reason: z.string({ error: "Give a reason" }).trim().min(3, "Give a reason").max(1000) }), body);
    if (b.intoId === id) throw new BadRequestException("Choose another record");
    await this.editable(u, kind, id); await this.editable(u, kind, b.intoId);
    await this.prisma.$transaction(async (tx) => {
      const [first, second] = [id, b.intoId].sort();
      await tx.$queryRaw`SELECT 1 FROM "OnboardingSubmission" WHERE id IN (${first}, ${second}) ORDER BY id FOR UPDATE`;
      const from = await tx.onboardingSubmission.findUniqueOrThrow({ where: { id } }), into = await tx.onboardingSubmission.findUniqueOrThrow({ where: { id: b.intoId } });
      if (from.mergedIntoId || into.mergedIntoId) throw new ConflictException("One of the records was just merged. Refresh and try again.");
      if (from.status === "ADDED") throw new BadRequestException("This record was already added. Merge the other one into it instead.");
      const groups = new Map<string, string>();
      for (const d of await tx.onboardingDocument.findMany({ where: { submissionId: id }, orderBy: { createdAt: "asc" } })) {
        if (!groups.has(d.versionGroup)) groups.set(d.versionGroup, randomUUID());
        const { id: _id, submissionId: _s, versionGroup, ...rest } = d;
        await tx.onboardingDocument.create({ data: { ...rest, submissionId: into.id, versionGroup: groups.get(versionGroup) as string } });
      }
      for (const n of await tx.onboardingNote.findMany({ where: { submissionId: id } })) await tx.onboardingNote.create({ data: { tenantId: n.tenantId, kind: n.kind, submissionId: into.id, body: n.body, authorId: n.authorId, createdAt: n.createdAt } });
      const done = await tx.onboardingSubmission.update({ where: { id }, data: { mergedIntoId: into.id, unread: false } });
      // Records merged into this one earlier now point at the same final record
      await tx.onboardingSubmission.updateMany({ where: { tenantId: from.tenantId, kind, mergedIntoId: id }, data: { mergedIntoId: into.id } });
      await this.hub.act(tx, from, "merged_into", { to: `${into.ref} ${into.name}`, note: b.reason, actorId: u.id });
      await this.hub.act(tx, into, "merged_from", { from: `${from.ref} ${from.name}`, note: b.reason, actorId: u.id });
      await this.hub.refreshDuplicates(tx, done);
    }, { timeout: 60_000 });
    await this.audit.log(u, "onboarding.merged", { entityType: "OnboardingSubmission", entityId: id, details: { into: b.intoId, reason: b.reason } });
    return { id: b.intoId };
  }

  // ---------------------------------------------------------------- add to Clients or Vendors

  private async matches(tenantId: string, profile: HubProfile) {
    const website = asText(profile.website) || null, domain = normDomain(website);
    const found = await this.companies.findDuplicates(tenantId, asText(profile.companyName) || asText(profile.registeredName), website);
    const hashes = [taxHash(asText(profile.taxNumber)), taxHash(asText(profile.pan))].filter(Boolean) as string[];
    const tax = hashes.length ? await this.prisma.company.findMany({ where: { tenantId, archivedAt: null, id: { notIn: found.map((f) => f.id) }, OR: hashes.map((h) => ({ customFields: { path: ["_taxHashes"], array_contains: [h] } })) }, select: { id: true, code: true, name: true, website: true, type: true } }) : [];
    return [...found.map((c) => ({ ...c, reason: domain && normDomain(c.website) === domain ? "Same website" : "Same name" })), ...tax.map((c) => ({ ...c, reason: "Same tax number" }))].sort((a, b) => Number(b.reason === "Same website") - Number(a.reason === "Same website"));
  }
  /** What the client service will receive. Values it would refuse are left out and named, never guessed. */
  private draft(kind: OnboardingKind, p: HubProfile) {
    const t = (k: string, max: number) => asText(p[k]).trim().slice(0, max) || null;
    const left: string[] = [];
    const country = t("country", 200), code = country ? toCountryCode(country) : null;
    if (country && !code) left.push(`Country "${country}"`);
    const cur = t("currency", 60)?.toUpperCase().match(/\b[A-Z]{3}\b/)?.[0] ?? null;
    if (t("currency", 60) && !cur) left.push(`Currency "${t("currency", 60)}"`);
    const list = (k: string) => (Array.isArray(p[k]) ? (p[k] as string[]) : []);
    const address = [t("address1", 400), t("address2", 200), t("city", 100), t("state", 100), t("postalCode", 40), country].filter(Boolean).join(", ") || null;
    const company = {
      type: kind, name: (t("companyName", 200) ?? t("registeredName", 200) ?? "") as string, website: t("website", 300), industry: t("industry", 200), entityType: t("entityType", 200), companySize: t("companySize", 200), state: t("state", 200), city: t("city", 200), timeZone: t("timeZone", 200), clientCategory: t("businessCategory", 200), country: code, registeredAddress: address, billingAddress: t("billingAddress", 1000), registrationNo: t("registrationNumber", 80), currency: cur ?? "USD", paymentTerms: t("paymentTerms", 200),
      countriesCovered: kind === "VENDOR" ? [...new Set(list("countriesCovered").map(toCountryCode).filter(Boolean))] as string[] : [], services: kind === "VENDOR" ? list("servicesOffered").map((x) => x.slice(0, 80)).slice(0, 50) : [],
    };
    const email = t("email", 200)?.toLowerCase() ?? null, valid = email && z.string().email().safeParse(email).success ? email : null;
    if (email && !valid) left.push(`Email "${email}"`);
    const contact = t("contactName", 120) ? { name: t("contactName", 120) as string, designation: t("designation", 200), department: t("department", 200), email: valid, phone: t("phone", 40) } : null;
    return { company, contact, left };
  }

  @Get(":side/submissions/:id/add-preview")
  async addPreview(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string) {
    const kind = this.open(u, side, "full");
    if (!this.hub.canAdd(u, kind)) throw new ForbiddenException(`You need permission to add ${side} first`);
    const s = await this.editable(u, kind, id), p = this.hub.fullProfile(s), d = this.draft(kind, p);
    const matches = await this.matches(s.tenantId, p);
    const existing = matches[0] && d.contact?.email ? await this.prisma.contact.findFirst({ where: { companyId: matches[0].id, email: { equals: d.contact.email, mode: "insensitive" } }, select: { id: true, name: true } }) : null;
    return { ready: s.status === "APPROVED", ...d, matches, existingContact: existing };
  }

  /** Links the approved record to an existing company with the same website, name or tax number, or creates it through the Clients service. */
  @Post(":side/submissions/:id/add")
  @HttpCode(200)
  async add(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Body() body: unknown) {
    const kind = this.open(u, side, "full");
    if (!this.hub.canAdd(u, kind)) throw new ForbiddenException(`You need permission to add ${side} first`);
    const b = parse(z.object({ companyId: z.string().uuid().optional(), addContact: z.boolean().default(true) }), body ?? {});
    const s = await this.editable(u, kind, id);
    if (s.status === "ADDED") throw new ConflictException("This record was already added");
    if (s.status !== "APPROVED") throw new BadRequestException("Approve the record first");
    const r = await this.prisma.$transaction(async (tx) => {
      // The claim: only one request can move the record out of Approved. If anything below fails, it returns to Approved.
      const claim = await tx.onboardingSubmission.updateMany({ where: { id, tenantId: s.tenantId, kind, status: "APPROVED", mergedIntoId: null }, data: { status: "ADDED", addedAt: new Date() } });
      if (!claim.count) throw new ConflictException("This record was already added or its status changed");
      const now = await tx.onboardingSubmission.findUniqueOrThrow({ where: { id } });
      const p = this.hub.fullProfile(now), { company: draft, contact } = this.draft(kind, p);
      const found = await this.matches(s.tenantId, p);
      if (b.companyId && !found.some((m) => m.id === b.companyId)) throw new BadRequestException("Choose one of the matching companies");
      const match = found.find((m) => m.id === b.companyId) ?? found[0];
      const hashes = [taxHash(asText(p.taxNumber)), taxHash(asText(p.pan))].filter(Boolean) as string[];
      const made = match ? null : await this.companies.create(u, draft, tx, { source: "FORM" });
      const old = await tx.company.findUniqueOrThrow({ where: { id: match?.id ?? (made as { id: string }).id }, include: { contacts: true } });
      // A client that is also a vendor becomes both. Details already in the list are never overwritten.
      const type = !match ? old.type : kind === "CLIENT" ? (old.type === "VENDOR" ? "BOTH" : old.type === "PROSPECT" ? "CLIENT" : old.type) : ["VENDOR", "BOTH"].includes(old.type) ? old.type : "BOTH";
      const custom = old.customFields as { _taxHashes?: string[] };
      const c = await tx.company.update({ where: { id: old.id }, data: { type, sources: [...new Set([...old.sources, "FORM"])], profile: { ...(old.profile as object), onboarding: now.profile } as object, sensitiveEnc: old.sensitiveEnc ?? now.sensitiveEnc, customFields: { ...custom, _taxHashes: [...new Set([...(custom._taxHashes ?? []), ...hashes])] } } });
      let contactId: string | null = null, contactLinked = false;
      if (b.addContact && contact) {
        const same = contact.email ? old.contacts.find((x) => x.email?.toLowerCase() === contact.email) : undefined;
        contactLinked = !!same;
        contactId = same?.id ?? (await tx.contact.create({ data: { ...contact, tenantId: s.tenantId, companyId: c.id, isPrimary: !old.contacts.length, defaultTo: !old.contacts.length } })).id;
      }
      await tx.onboardingSubmission.update({ where: { id }, data: { companyId: c.id, contactId, unread: false } });
      await this.hub.act(tx, s, "status", { from: "APPROVED", to: "ADDED", note: `${match ? "Linked to existing" : "Created"} ${c.code} ${c.name}`, actorId: u.id });
      return { companyId: c.id, code: c.code, name: c.name, linked: !!match, contactId, contactLinked };
    }, { timeout: 60_000 });
    await this.audit.log(u, "onboarding.added", { entityType: "OnboardingSubmission", entityId: id, details: r });
    return r;
  }
}
