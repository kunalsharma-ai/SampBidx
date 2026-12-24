import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { Prisma } from "@prisma/client";
import ExcelJS from "exceljs";
import { simpleParser } from "mailparser";
import {
  canMoveStage, countryByCode, DUPLICATE_AT, extractRfq, manualStages, NOTE_KINDS, parseCsv, parsePastedEmail, PRIORITY_LABELS, PRE_SUBMISSION_STAGES, RFQ_STAGES, stageEnabled, stageLabel, OPTIONAL_STAGES, duplicateScore, type RfqStage,
} from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { NotifyService } from "../notifications/notify.service";
import { FilesService } from "../files/files.service";
import { CurrentUser, RequireFeature, SuperOnly } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { rateLimit } from "../common/ratelimit";
import { rfqWhere, workspaceScope } from "../common/scope";
import { METRICS, OpsQuery, parseFilters } from "./query";
import { assignOwner } from "./flow";
import { opsSettings } from "./settings";
import { OwnershipService, WriteRule } from "./ownership.guard";
import { RFQ_FIELDS, RfqService, type RfqInput } from "./rfq.service";

const LOCK_SECONDS = 180;
const SORTS: Record<string, (d: "asc" | "desc") => Prisma.RfqOrderByWithRelationInput> = {
  ref: (d) => ({ ref: d }), title: (d) => ({ title: d }), client: (d) => ({ client: { name: d } }), receivedAt: (d) => ({ receivedAt: d }), dueAt: (d) => ({ dueAt: { sort: d, nulls: "last" } }),
  internalDeadline: (d) => ({ internalDeadline: { sort: d, nulls: "last" } }), stage: (d) => ({ stage: d }), projectCategory: (d) => ({ projectCategory: { sort: d, nulls: "last" } }), budget: (d) => ({ budget: { sort: d, nulls: "last" } }), updatedAt: (d) => ({ updatedAt: d }),
};
/** Spreadsheet programs run cells that start with these characters as formulas. */
export const safeCell = (v: unknown) => { const s = v === null || v === undefined ? "" : String(v); return /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s; };
export async function sendTable(res: Response, format: string, name: string, header: string[], rows: unknown[][]) {
  if (format === "csv") {
    const esc = (v: unknown) => `"${safeCell(v).replace(/"/g, '""')}"`;
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${name}.csv"`);
    return res.send("\ufeff" + [header, ...rows].map((r) => r.map(esc).join(",")).join("\r\n"));
  }
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet(name.slice(0, 30));
  ws.columns = header.map((h) => ({ header: h, width: Math.max(14, h.length + 4) }));
  for (const r of rows) ws.addRow(r.map((v) => (typeof v === "number" ? v : v instanceof Date ? v : safeCell(v))));
  ws.getRow(1).font = { bold: true }; ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: header.length } };
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="${name}.xlsx"`);
  return res.send(Buffer.from(await wb.xlsx.writeBuffer()));
}

const IMPORT_COLUMNS: Record<string, string[]> = {
  title: ["title", "rfq title", "project title", "project"], client: ["client", "client name", "client company", "company"], contactName: ["contact", "contact name", "contact person"], contactEmail: ["email", "client email", "contact email", "e-mail"],
  contactPhone: ["phone", "contact number", "phone number"], countries: ["country", "countries"], industry: ["industry"], projectCategory: ["category", "project category", "type"], priority: ["priority"], receivedAt: ["received", "received date"], dueAt: ["deadline", "submission deadline", "due", "due date"],
  description: ["description", "details", "project description"], budget: ["budget", "estimated budget"], currency: ["currency"], sampleSize: ["sample", "sample size"],
};
const PRIORITY_IN: Record<string, "LOW" | "NORMAL" | "HIGH" | "URGENT"> = { critical: "URGENT", urgent: "URGENT", high: "HIGH", medium: "NORMAL", normal: "NORMAL", low: "LOW" };

@Controller("ops")
export class OpsController {
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotifyService, private q: OpsQuery, private rfqs: RfqService, private own: OwnershipService, private files: FilesService) {}

  // ---------------------------------------------------------------- Settings
  /** Lists used by forms and filters. */
  @RequireFeature("rfqs", "view")
  @Get("lookups")
  async lookups(@CurrentUser() u: AuthUser) {
    const tenantId = u.tenantId as string;
    const s = await opsSettings(this.prisma, tenantId);
    const scope = await workspaceScope(this.prisma, u);
    const where = await rfqWhere(this.prisma, u, { archivedAt: null });
    const [people, clients, ind] = await Promise.all([
      this.prisma.user.findMany({ where: { tenantId, tenantRole: "MEMBER", status: "ACTIVE", ...(scope ? { workspaceId: { in: scope } } : {}) }, select: { id: true, name: true, title: true, department: true, workspaceId: true, projectCategories: true, workspace: { select: { name: true, type: true } } }, orderBy: { name: "asc" } }),
      can(u, "clients") ? this.prisma.company.findMany({ where: { tenantId, type: { not: "VENDOR" }, archivedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" }, take: 2000 }) : [],
      this.prisma.rfq.findMany({ where: { AND: [where, { industry: { not: null } }] }, distinct: ["industry"], select: { industry: true }, take: 200 }),
    ]);
    return {
      projectCategories: s.projectCategories, departments: [...new Set([...s.departments, ...people.map((p) => p.department).filter((d): d is string => !!d)])].sort(), industries: ind.map((x) => x.industry as string).sort(),
      stages: RFQ_STAGES.filter((k) => stageEnabled(k, s.stages)).map((k) => ({ key: k, label: stageLabel(k, s.stages) })), clients,
      people: people.map((p) => ({ id: p.id, name: p.name, title: p.title, department: p.department, workspaceId: p.workspaceId, workspace: p.workspace?.name, level: p.workspace?.type, projectCategories: p.projectCategories })),
      vendors: can(u, "vendor_coordination", "edit") && can(u, "vendors") ? await this.prisma.company.findMany({ where: { tenantId, type: { not: "CLIENT" }, archivedAt: null }, select: { id: true, name: true, currency: true, contacts: { select: { name: true, email: true }, take: 1, orderBy: { isPrimary: "desc" } } }, orderBy: { name: "asc" }, take: 2000 }) : [],
    };
  }

  @SuperOnly()
  @Get("settings")
  async settings(@CurrentUser() u: AuthUser) {
    const ws = await this.prisma.workspace.findMany({ where: { tenantId: u.tenantId as string, type: "EXECUTIVE", archivedAt: null }, select: { id: true, name: true, shareRecords: true }, orderBy: { name: "asc" } });
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId as string }, select: { settings: true } });
    return { ...(await opsSettings(this.prisma, u.tenantId as string)), currency: (t.settings as { defaultCurrency?: string }).defaultCurrency ?? "USD", optionalStages: OPTIONAL_STAGES, allStages: RFQ_STAGES, sharing: ws };
  }

  @SuperOnly()
  @Put("settings")
  async saveSettings(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const list = z.array(z.string().trim().min(1).max(80)).max(200).transform((v) => [...new Set(v)]);
    const amount = z.number().min(0).max(1e12).nullable();
    const b = parse(z.object({
      projectCategories: list.refine((v) => v.length > 0, "Keep at least one category").optional(), departments: list.optional(),
      stages: z.partialRecord(z.enum(RFQ_STAGES), z.object({ label: z.string().trim().max(60).optional(), enabled: z.boolean().optional(), slaHours: z.number().int().min(1).max(8760).nullable().optional() })).optional(),
      approval: z.object({ mode: z.enum(["ALWAYS", "OVER_LIMIT"]), autoApproveUpTo: amount, managerLimit: amount, requireCostSheet: z.boolean() }).optional(),
      defaultCapacity: z.number().int().min(1).max(200).optional(), approvalReminderHours: z.number().int().min(1).max(720).optional(),
      sharing: z.array(z.object({ id: z.string().uuid(), shareRecords: z.boolean() })).max(500).optional(),
    }), body);
    for (const [k, v] of Object.entries(b.stages ?? {})) if (v?.enabled === false && !OPTIONAL_STAGES.includes(k as RfqStage)) throw new BadRequestException(`"${stageLabel(k)}" is always part of the lifecycle and cannot be switched off`);
    if (b.approval?.mode === "OVER_LIMIT" && b.approval.autoApproveUpTo === null) throw new BadRequestException({ message: "Enter the amount up to which quotations are approved automatically", fields: [{ path: "approval.autoApproveUpTo", message: "Required" }] });
    if (b.approval?.managerLimit != null && b.approval.autoApproveUpTo != null && b.approval.autoApproveUpTo > b.approval.managerLimit) throw new BadRequestException("The automatic limit cannot be above the manager limit");
    const tenantId = u.tenantId as string;
    const before = await opsSettings(this.prisma, tenantId);
    const { sharing, ...rest } = b;
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${tenantId} FOR UPDATE`;
      const t = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
      const cur = t.settings as { bidOps?: object };
      await tx.tenant.update({ where: { id: tenantId }, data: { settings: { ...cur, bidOps: { ...(cur.bidOps ?? {}), ...rest } } } });
      for (const s of sharing ?? []) await tx.workspace.updateMany({ where: { id: s.id, tenantId, type: "EXECUTIVE" }, data: { shareRecords: s.shareRecords } });
    });
    await this.audit.log(u, "bidops.settings_updated", { entityType: "tenant", entityId: tenantId, before: Object.fromEntries(Object.keys(rest).map((k) => [k, (before as unknown as Record<string, unknown>)[k]])), after: b });
    return this.settings(u);
  }

  // ---------------------------------------------------------------- RFQ list
  @RequireFeature("rfqs", "view")
  @Get("rfqs")
  async list(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) {
    const f = parseFilters(query);
    if (f.metric && !METRICS[f.metric]) throw new BadRequestException("Unknown figure");
    const where = await this.q.rfqs(u, f, f.metric);
    // Priority is stored as a word; its order is urgency, not the alphabet.
    const [total, rows] = await Promise.all([this.prisma.rfq.count({ where }), f.sort === "priority" ? this.byPriority(where, f) : this.prisma.rfq.findMany({ where, include: this.include, orderBy: [(SORTS[f.sort ?? ""] ?? SORTS.receivedAt)(f.sort && SORTS[f.sort] ? f.dir : "desc"), { id: "asc" }], skip: (f.page - 1) * f.pageSize, take: f.pageSize })]);
    return { total, page: f.page, pageSize: f.pageSize, items: await this.present(u, rows) };
  }
  private include = { client: { select: { id: true, name: true } }, bids: { where: { archivedAt: null }, select: { id: true, ref: true, status: true, quotedValue: true, currency: true }, orderBy: { updatedAt: "desc" as const }, take: 1 } };
  private async byPriority(where: Prisma.RfqWhereInput, f: { dir: "asc" | "desc"; page: number; pageSize: number }) {
    const order = f.dir === "desc" ? ["URGENT", "HIGH", "NORMAL", "LOW"] : ["LOW", "NORMAL", "HIGH", "URGENT"];
    const counts = new Map((await this.prisma.rfq.groupBy({ by: ["priority"], where, _count: true })).map((g) => [g.priority, g._count]));
    let skip = (f.page - 1) * f.pageSize, need = f.pageSize;
    const out: Prisma.RfqGetPayload<{ include: OpsController["include"] }>[] = [];
    for (const p of order) {
      const n = counts.get(p) ?? 0;
      if (skip >= n) { skip -= n; continue; }
      const rows = await this.prisma.rfq.findMany({ where: { AND: [where, { priority: p }] }, include: this.include, orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { id: "asc" }], skip, take: need });
      out.push(...rows); need -= rows.length; skip = 0;
      if (need <= 0) break;
    }
    return out;
  }
  private async present(u: AuthUser, rows: Prisma.RfqGetPayload<{ include: OpsController["include"] }>[]) {
    const s = await opsSettings(this.prisma, u.tenantId as string);
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.assigneeId).filter(Boolean) as string[])] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    const locks = new Map((await this.prisma.workLock.findMany({ where: { key: { in: rows.map((r) => `rfq:${r.id}`) }, expiresAt: { gt: new Date() } } })).map((l) => [l.key.slice(4), l.userName]));
    const sell = can(u, "view_selling"); const now = new Date();
    return rows.map((r) => ({
      id: r.id, ref: r.ref, title: r.title, stage: r.stage, stageLabel: stageLabel(r.stage, s.stages), priority: r.priority, client: r.client?.name ?? r.clientCompany, clientId: r.clientId, contactName: r.contactName, contactEmail: r.contactEmail, countries: r.countries, industry: r.industry, projectCategory: r.projectCategory,
      receivedAt: r.receivedAt, dueAt: r.dueAt, internalDeadline: r.internalDeadline, assigneeId: r.assigneeId, assignee: r.assigneeId ? names.get(r.assigneeId) ?? null : null, source: r.source, duplicateOf: r.duplicateOf, updatedAt: r.updatedAt, version: r.version,
      budget: r.budget?.toString() ?? null, currency: r.currency, bid: r.bids[0] ? { id: r.bids[0].id, ref: r.bids[0].ref, status: r.bids[0].status, value: sell ? r.bids[0].quotedValue?.toString() ?? null : null, currency: r.bids[0].currency } : null,
      overdue: PRE_SUBMISSION_STAGES.includes(r.stage as RfqStage) && ((!!r.dueAt && r.dueAt < now) || (!!r.internalDeadline && r.internalDeadline < now)), lockedBy: locks.get(r.id) ?? null,
    }));
  }

  @RequireFeature("bulk_operations", "view")
  @Get("rfqs/export")
  async export(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>, @Res() res: Response) {
    rateLimit(`ops-export:${u.id}`, 20, 10 * 60_000, "Too many exports. Please wait a few minutes.");
    const { format = "xlsx", ids, ...rest } = query;
    const f = parseFilters(rest);
    const where = await this.q.rfqs(u, f, f.metric);
    const rows = await this.prisma.rfq.findMany({ where: ids ? { AND: [where, { id: { in: ids.split(",").slice(0, 5000) } }] } : where, include: this.include, orderBy: { receivedAt: "desc" }, take: 10_000 });
    const items = await this.present(u, rows);
    const d = (x: Date | null) => x?.toISOString().slice(0, 16).replace("T", " ") ?? "";
    await this.audit.log(u, "rfq.exported", { entityType: "rfq", details: { rows: items.length, format, filters: rest } });
    return sendTable(res, format, `RFQs ${new Date().toISOString().slice(0, 10)}`, ["RFQ", "Title", "Client", "Contact", "Contact e-mail", "Countries", "Industry", "Project category", "Priority", "Stage", "Assigned to", "Received", "Submission deadline", "Internal deadline", "Budget", "Currency", "Bid", ...(can(u, "view_selling") ? ["Quoted value"] : [])],
      items.map((r) => [r.ref, r.title, r.client, r.contactName, r.contactEmail, r.countries.join(", "), r.industry, r.projectCategory, PRIORITY_LABELS[r.priority], r.stageLabel, r.assignee, d(r.receivedAt), d(r.dueAt), d(r.internalDeadline), r.budget ? Number(r.budget) : "", r.currency, r.bid?.ref, ...(can(u, "view_selling") ? [r.bid?.value ? Number(r.bid.value) : ""] : [])]));
  }

  // ---------------------------------------------------------------- One-click transfer and duplicates
  /** Reads a pasted e-mail or an .eml file into form fields by fixed rules. Nothing is saved until the person confirms. */
  @RequireFeature("rfqs", "edit")
  @Post("rfqs/parse-email")
  async parseEmail(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ text: z.string().max(200_000).optional(), emlBase64: z.string().max(11_500_000).optional() }), body);
    let head: ReturnType<typeof parsePastedEmail>; const attachments: { id: string; name: string; size: number }[] = []; const skipped: string[] = [];
    if (b.emlBase64) {
      const p = await simpleParser(Buffer.from(b.emlBase64, "base64"));
      if (!p.from && !p.subject && !p.text) throw new BadRequestException("This file is not an e-mail message");
      const from = p.from?.value[0];
      head = { subject: p.subject?.slice(0, 300), senderName: from?.name?.slice(0, 120) || undefined, senderEmail: from?.address?.toLowerCase(), receivedAt: p.date?.toISOString(), body: (p.text ?? "").slice(0, 200_000) };
      for (const a of p.attachments.slice(0, 30)) {
        if (a.related) continue;
        try { attachments.push(await this.files.store(u, "rfq", { name: a.filename ?? "attachment", mime: a.contentType, dataBase64: a.content.toString("base64") })); } catch (e) { skipped.push(`${a.filename ?? "attachment"}: ${(e as Error).message}`); }
      }
    } else {
      if (!b.text?.trim()) throw new BadRequestException("Paste the e-mail first");
      head = parsePastedEmail(b.text);
    }
    const ex = extractRfq(head.body);
    const mail = head.senderEmail;
    const contact = mail ? await this.prisma.contact.findFirst({ where: { tenantId: u.tenantId as string, email: { equals: mail, mode: "insensitive" }, company: { type: { not: "VENDOR" }, archivedAt: null } }, select: { name: true, phone: true, company: { select: { id: true, name: true } } } }) : null;
    return { ...head, attachments, skipped, client: contact?.company ?? null, contactPhone: contact?.phone ?? null, countries: ex.countries.map((c) => c.value), sampleSize: ex.sampleSize?.value ?? null, loi: ex.loiMinutes?.value ?? null, ir: ex.incidenceRate?.value ?? null, audience: ex.audience?.value ?? null };
  }

  @RequireFeature("rfqs", "edit")
  @Post("rfqs/check-duplicates")
  async check(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(RFQ_FIELDS.partial().extend({ exceptId: z.string().uuid().optional() }), body);
    return { duplicates: b.title || b.sourceText ? await this.rfqs.duplicates(u, this.rfqs.dupInput(b), b.exceptId) : [] };
  }

  /** Turns an unmatched e-mail from the connected mailbox into an RFQ. */
  @SuperOnly()
  @RequireFeature("rfqs", "edit")
  @Post("rfqs/from-inbox/:messageId")
  async fromInbox(@CurrentUser() u: AuthUser, @Param("messageId") messageId: string, @Body() body: unknown) {
    const b = parse(z.object({ confirmDuplicate: z.boolean().default(false) }), body ?? {});
    const m = await this.prisma.inboundEmail.findFirst({ where: { id: messageId, tenantId: u.tenantId as string } });
    if (!m) throw new NotFoundException("Message not found");
    if (m.status === "MATCHED") throw new BadRequestException("This message is already on a bid");
    if (m.note?.startsWith("RFQ ")) throw new ConflictException(`This message already became ${m.note}`);
    const contact = await this.prisma.contact.findFirst({ where: { tenantId: m.tenantId, email: { equals: m.fromEmail, mode: "insensitive" }, company: { type: { not: "VENDOR" } } }, select: { companyId: true, phone: true } });
    const title = m.subject.replace(/^((re|fw|fwd)\s*:\s*)+/i, "").trim();
    const r = await this.rfqs.create(u, { title: title.length >= 3 ? title.slice(0, 200) : `Request from ${m.fromEmail}`, clientId: contact?.companyId ?? null, source: "EMAIL", sourceText: m.text, description: m.text.slice(0, 50_000), priority: "NORMAL", emailSubject: m.subject.slice(0, 300), senderName: m.fromName, senderEmail: m.fromEmail, contactName: m.fromName, contactEmail: m.fromEmail, contactPhone: contact?.phone, receivedAt: m.receivedAt } as RfqInput, b);
    await this.prisma.inboundEmail.update({ where: { id: m.id }, data: { status: "IGNORED", note: `RFQ ${r.ref}` } });
    return r;
  }

  // ---------------------------------------------------------------- Bulk
  private async rows(name: string, dataBase64: string): Promise<string[][]> {
    const buf = Buffer.from(dataBase64, "base64");
    const ext = name.toLowerCase().split(".").pop();
    if (ext === "csv" || ext === "txt") return parseCsv(buf.toString("utf8").replace(/^\ufeff/, ""));
    if (ext !== "xlsx") throw new BadRequestException("Upload a CSV or Excel (.xlsx) file");
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(buf as unknown as ArrayBuffer); } catch { throw new BadRequestException("This Excel file could not be opened. Save it as .xlsx and try again."); }
    const ws = wb.worksheets[0];
    const out: string[][] = [];
    ws?.eachRow((row) => { const cells: string[] = []; for (let i = 1; i <= Math.min(row.cellCount, 60); i++) { const v = row.getCell(i).value; cells.push(v == null ? "" : v instanceof Date ? v.toISOString() : typeof v === "object" ? String((v as { text?: string; result?: unknown }).text ?? (v as { result?: unknown }).result ?? "") : String(v)); } out.push(cells); });
    return out;
  }

  /** Checks every row first (dryRun). Rows with errors are never saved and duplicates only when the person ticks them. */
  @RequireFeature("bulk_operations", "edit")
  @Post("rfqs/import")
  async import(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    rateLimit(`ops-import:${u.id}`, 20, 10 * 60_000, "Too many imports. Please wait a few minutes.");
    if (!can(u, "rfqs", "edit")) throw new ForbiddenException("Your workspace cannot add RFQs");
    const b = parse(z.object({ name: z.string().max(200), dataBase64: z.string().min(1).max(11_500_000), dryRun: z.boolean().default(true), includeDuplicates: z.array(z.number().int()).max(1000).default([]) }), body);
    const all = (await this.rows(b.name, b.dataBase64)).filter((r) => r.some((c) => c.trim()));
    if (all.length < 2) throw new BadRequestException("The file needs a header row and at least one RFQ");
    if (all.length > 1001) throw new BadRequestException("Import at most 1,000 RFQs at a time");
    const head = all[0].map((h) => h.trim().toLowerCase().replace(/[_*]+/g, " ").trim());
    const col = Object.fromEntries(Object.entries(IMPORT_COLUMNS).map(([k, names]) => [k, head.findIndex((h) => names.includes(h))]));
    if (col.title < 0) throw new BadRequestException(`No "Title" column found. Columns in the file: ${all[0].join(", ").slice(0, 300)}`);
    const tenantId = u.tenantId as string;
    const clients = new Map((await this.prisma.company.findMany({ where: { tenantId, type: { not: "VENDOR" }, archivedAt: null }, select: { id: true, name: true } })).map((c) => [c.name.trim().toLowerCase(), c.id]));
    const s = await opsSettings(this.prisma, tenantId);
    const cats = new Map(s.projectCategories.map((c) => [c.toLowerCase(), c]));
    const regions = new Intl.DisplayNames(["en"], { type: "region" });
    const byName = new Map<string, string>();
    for (let a = 65; a < 91; a++) for (let c = 65; c < 91; c++) { const code = String.fromCharCode(a, c); if (countryByCode(code)) { byName.set(code.toLowerCase(), code); byName.set((countryByCode(code)!.name).toLowerCase(), code); const n = regions.of(code); if (n) byName.set(n.toLowerCase(), code); } }
    const seen: { row: number; input: ReturnType<RfqService["dupInput"]> }[] = [];
    const results: { row: number; title: string; client: string; status: "ready" | "error" | "duplicate" | "created" | "skipped"; errors: string[]; duplicate?: string; ref?: string; id?: string }[] = [];
    for (let i = 1; i < all.length; i++) {
      const cell = (k: string) => (col[k] >= 0 ? (all[i][col[k]] ?? "").trim() : "");
      const errors: string[] = [];
      const date = (k: string, label: string) => { const v = cell(k); if (!v) return undefined; const m = v.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})/); if (m) { errors.push(`${label}: write the date as YYYY-MM-DD ("${v}" can be read two ways)`); return undefined; } const d = new Date(v); if (isNaN(+d)) { errors.push(`${label}: "${v}" is not a date`); return undefined; } return d; };
      const names = cell("countries").split(/[,;/|]/).map((x) => x.trim()).filter(Boolean);
      const countries = names.map((n) => byName.get(n.toLowerCase())).filter((x): x is string => !!x);
      names.filter((n) => !byName.has(n.toLowerCase())).forEach((n) => errors.push(`Unknown country "${n}"`));
      const pr = cell("priority").toLowerCase(); if (pr && !PRIORITY_IN[pr]) errors.push(`Unknown priority "${cell("priority")}"`);
      const cat = cell("projectCategory"); if (cat && !cats.has(cat.toLowerCase())) errors.push(`Unknown project category "${cat}"`);
      const budget = cell("budget").replace(/[, ]/g, ""); const sample = cell("sampleSize").replace(/[, ]/g, "");
      if (budget && !/^\d+(\.\d{1,2})?$/.test(budget)) errors.push(`Budget "${cell("budget")}" is not a number`);
      if (sample && !/^\d+$/.test(sample)) errors.push(`Sample size "${cell("sampleSize")}" is not a whole number`);
      const client = cell("client");
      const raw = { title: cell("title"), clientId: clients.get(client.toLowerCase()) ?? null, clientCompany: client || null, contactName: cell("contactName"), contactEmail: cell("contactEmail"), contactPhone: cell("contactPhone"), countries, industry: cell("industry"), projectCategory: cats.get(cat.toLowerCase()) ?? null, priority: PRIORITY_IN[pr] ?? "NORMAL", receivedAt: date("receivedAt", "Received date"), dueAt: date("dueAt", "Submission deadline"), description: cell("description"), budget: /^\d+(\.\d{1,2})?$/.test(budget) ? budget : null, currency: cell("currency") || null, source: "UPLOAD", spec: /^\d+$/.test(sample) ? { sampleSize: Number(sample) } : undefined };
      const p = RFQ_FIELDS.safeParse(raw);
      if (!p.success) errors.push(...p.error.issues.map((x) => x.message));
      const base = { row: i + 1, title: raw.title, client };
      if (errors.length || !p.success) { results.push({ ...base, status: "error", errors: [...new Set(errors)] }); continue; }
      const input = this.rfqs.dupInput(p.data);
      const inFile = seen.find((x) => duplicateScore(input, x.input).score >= DUPLICATE_AT);
      const dup = inFile ? `row ${inFile.row} of this file` : (await this.rfqs.duplicates(u, input))[0]?.ref;
      seen.push({ row: i + 1, input });
      const accept = b.includeDuplicates.includes(i + 1);
      if (b.dryRun) { results.push({ ...base, status: dup ? "duplicate" : "ready", errors: [], duplicate: dup }); continue; }
      if (dup && !accept) { results.push({ ...base, status: "skipped", errors: [], duplicate: dup }); continue; }
      try { const r = await this.rfqs.create(u, p.data, { confirmDuplicate: accept, quiet: true }); results.push({ ...base, status: "created", errors: [], ref: r.ref, id: r.id }); }
      catch (e) { results.push({ ...base, status: "error", errors: [(e as Error).message] }); }
    }
    const count = (k: string) => results.filter((r) => r.status === k).length;
    const summary = { rows: results.length, ready: count("ready"), errors: count("error"), duplicates: count("duplicate"), created: count("created"), skipped: count("skipped") };
    if (!b.dryRun) {
      await this.audit.log(u, "rfq.bulk_imported", { entityType: "rfq", details: { file: b.name, ...summary } });
      if (summary.created) await this.notify.send((await this.rfqs.managers(tenantId, u.workspaceId)).filter((x) => x !== u.id), { category: "rfq_received", type: "rfq.imported", params: { count: summary.created }, link: "/rfqs", tenantId });
    }
    return { summary, results };
  }

  @RequireFeature("bulk_operations", "edit")
  @Post("rfqs/bulk")
  async bulk(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({
      ids: z.array(z.string().uuid()).min(1, "Choose at least one RFQ").max(500), action: z.enum(["assign", "stage", "priority"]),
      assigneeId: z.string().uuid().optional(), deadline: z.coerce.date().nullable().optional(), stage: z.enum(RFQ_STAGES).optional(), priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(), reason: z.string().trim().max(500).optional(),
    }), body);
    if (b.action === "assign" && !can(u, "rfq_assignment", "edit")) throw new ForbiddenException("Your workspace cannot assign RFQs");
    if (b.action !== "assign" && !can(u, "rfqs", "edit")) throw new ForbiddenException("Your workspace cannot change RFQs");
    const results: { id: string; ref?: string; ok: boolean; message?: string }[] = [];
    for (const id of [...new Set(b.ids)]) {
      let ref: string | undefined;
      try {
        const r = await this.rfqs.load(u, id); ref = r.ref;
        if (b.action === "assign") {
          if (!b.assigneeId) throw new BadRequestException("Choose a person");
          if (r.assigneeId && r.assigneeId !== b.assigneeId && !b.reason) throw new BadRequestException("Already assigned. Give a reason to move it.");
          await this.rfqs.assign(u, id, b.assigneeId, { deadline: b.deadline, reason: b.reason });
        } else {
          await this.own.assert(u, { rfqId: id, bidId: null, ownerId: r.assigneeId });
          if (b.action === "stage") { if (!b.stage) throw new BadRequestException("Choose a stage"); await this.changeStage(u, id, b.stage, b.reason); }
          else { if (!b.priority) throw new BadRequestException("Choose a priority"); await this.rfqs.update(u, id, { priority: b.priority, reason: b.reason }); }
        }
        results.push({ id, ref, ok: true });
      } catch (e) { results.push({ id, ref, ok: false, message: (e as Error).message }); }
    }
    await this.audit.log(u, `rfq.bulk_${b.action}`, { entityType: "rfq", details: { requested: results.length, changed: results.filter((r) => r.ok).length } });
    return { changed: results.filter((r) => r.ok).length, results };
  }

  // ---------------------------------------------------------------- Saved filters
  @RequireFeature("rfqs", "view")
  @Get("saved-filters")
  saved(@CurrentUser() u: AuthUser, @Query("view") view = "rfqs") {
    return this.prisma.savedFilter.findMany({ where: { userId: u.id, view }, orderBy: { name: "asc" } });
  }
  @RequireFeature("rfqs", "view")
  @Post("saved-filters")
  async saveFilter(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ view: z.string().max(30).default("rfqs"), name: z.string().trim().min(1, "Give the filter a name").max(60), query: z.record(z.string(), z.string().max(2000)) }), body);
    if ((await this.prisma.savedFilter.count({ where: { userId: u.id } })) >= 100) throw new BadRequestException("Delete a saved filter first (100 at most)");
    return this.prisma.savedFilter.upsert({ where: { userId_view_name: { userId: u.id, view: b.view, name: b.name } }, create: { ...b, userId: u.id, tenantId: u.tenantId as string }, update: { query: b.query } });
  }
  @RequireFeature("rfqs", "view")
  @Delete("saved-filters/:id")
  async dropFilter(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    if (!(await this.prisma.savedFilter.deleteMany({ where: { id, userId: u.id } })).count) throw new NotFoundException("Filter not found");
    return { ok: true };
  }

  // ---------------------------------------------------------------- One RFQ
  /** Everything the RFQ page needs besides the record itself. */
  @RequireFeature("rfqs", "view")
  @Get("rfqs/:id/workspace")
  async workspace(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const r = await this.rfqs.load(u, id);
    const s = await opsSettings(this.prisma, r.tenantId);
    const [stages, assignments, notes, lock, files, reviews] = await Promise.all([
      this.prisma.rfqStageHistory.findMany({ where: { rfqId: id }, orderBy: { at: "desc" }, take: 200 }),
      this.prisma.rfqAssignment.findMany({ where: { rfqId: id }, orderBy: { assignedAt: "desc" }, take: 200 }),
      this.prisma.rfqNote.findMany({ where: { rfqId: id, ...(u.level === "executive" ? { kind: { not: "MANAGEMENT" } } : {}) }, orderBy: { createdAt: "desc" }, take: 300 }),
      this.own.activeLock(`rfq:${id}`), this.files.meta(r.attachmentIds),
      this.prisma.reviewRequest.findMany({ where: { tenantId: r.tenantId, rfqId: id }, orderBy: { createdAt: "desc" }, take: 50 }),
    ]);
    const ids = [...stages.map((x) => x.byId), ...assignments.flatMap((a) => [a.userId, a.assignedById]), ...notes.flatMap((n) => [n.byId, ...n.recipientIds, n.resolvedById]), ...reviews.flatMap((x) => [x.requestedById, x.decidedById]), r.createdById].filter(Boolean) as string[];
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    const nm = (x: string | null) => (x ? names.get(x) ?? null : null);
    const mayWork = await this.own.mayWrite(u, { rfqId: id, ownerId: r.assigneeId });
    return {
      stageLabel: stageLabel(r.stage, s.stages), nextStages: mayWork && can(u, "rfqs", "edit") ? manualStages(r.stage as RfqStage, !!r.assigneeId, s.stages).map((k) => ({ key: k, label: stageLabel(k, s.stages) })) : [],
      stageHistory: stages.map((h) => ({ id: h.id, from: h.from ? stageLabel(h.from, s.stages) : null, to: stageLabel(h.to, s.stages), by: nm(h.byId), note: h.note, at: h.at })),
      assignments: assignments.map((a) => ({ ...a, user: nm(a.userId), assignedBy: nm(a.assignedById) })),
      notes: notes.map((n) => ({ ...n, kindLabel: NOTE_KINDS[n.kind as keyof typeof NOTE_KINDS], by: nm(n.byId), recipients: n.recipientIds.map((x) => nm(x)).filter(Boolean), resolvedBy: nm(n.resolvedById), mine: n.byId === u.id || n.recipientIds.includes(u.id) })),
      reviews: reviews.map((x) => ({ ...x, requestedBy: nm(x.requestedById), decidedBy: nm(x.decidedById) })),
      attachments: files, createdBy: nm(r.createdById), duplicateOf: r.duplicateOf ? await this.prisma.rfq.findFirst({ where: await rfqWhere(this.prisma, u, { id: r.duplicateOf }), select: { id: true, ref: true, title: true } }) : null,
      lock: lock ? { by: lock.userName, mine: lock.userId === u.id, until: lock.expiresAt } : null,
      rights: { edit: mayWork && can(u, "rfqs", "edit"), claim: !r.assigneeId && can(u, "rfqs", "edit") && u.level === "executive", assign: can(u, "rfq_assignment", "edit"), override: can(u, "rfq_override"), management: u.level !== "executive", priority: u.level !== "executive" && can(u, "rfqs", "edit"), comment: can(u, "rfqs", "view"), vendors: can(u, "vendor_coordination"), editVendors: mayWork && can(u, "vendor_coordination", "edit") },
    };
  }

  // Locks -----------------------------------------------------------
  private async lockTarget(u: AuthUser, kind: string, id: string) {
    const t = kind === "bids" ? await this.own.bidTarget(u.tenantId as string, id) : await this.own.rfqTarget(u.tenantId as string, id);
    if (!t || !(await this.own.visible(u, t))) throw new NotFoundException("Record not found");
    return t;
  }

  /** Starts or extends editing. One database statement decides who gets it, so two people can never hold it together. */
  private async takeLock(u: AuthUser, kind: string, id: string) {
    const t = await this.lockTarget(u, kind, id);
    if (!(await this.own.mayWrite(u, t))) throw new ForbiddenException("Only the team of this RFQ can edit it");
    if (!can(u, kind === "bids" ? "bids" : "rfqs", "edit")) throw new ForbiddenException("Your workspace has view access only");
    const key = this.own.keyFor(t);
    const until = new Date(Date.now() + LOCK_SECONDS * 1000);
    const got = await this.prisma.$queryRaw<{ key: string }[]>`
      INSERT INTO "WorkLock" ("key", "tenantId", "userId", "userName", "acquiredAt", "expiresAt") VALUES (${key}, ${u.tenantId}, ${u.id}, ${u.name}, now() at time zone 'utc', ${until})
      ON CONFLICT ("key") DO UPDATE SET "userId" = EXCLUDED."userId", "userName" = EXCLUDED."userName", "expiresAt" = EXCLUDED."expiresAt", "acquiredAt" = CASE WHEN "WorkLock"."userId" = EXCLUDED."userId" THEN "WorkLock"."acquiredAt" ELSE EXCLUDED."acquiredAt" END
      WHERE "WorkLock"."userId" = EXCLUDED."userId" OR "WorkLock"."expiresAt" < (now() at time zone 'utc')
      RETURNING "key"`;
    if (got.length) return { mine: true, by: u.name, until };
    const l = await this.own.activeLock(key);
    return { mine: false, by: l?.userName ?? "someone else", until: l?.expiresAt ?? null };
  }
  private async lockState(u: AuthUser, kind: string, id: string) {
    const l = await this.own.activeLock(this.own.keyFor(await this.lockTarget(u, kind, id)));
    return l ? { mine: l.userId === u.id, by: l.userName, until: l.expiresAt } : { mine: false, by: null, until: null };
  }
  private async dropLock(u: AuthUser, kind: string, id: string) {
    const key = this.own.keyFor(await this.lockTarget(u, kind, id));
    await this.prisma.workLock.deleteMany({ where: { key, userId: u.id } });
    return { ok: true };
  }
  private async overrideLock(u: AuthUser, kind: string, id: string, body: unknown) {
    const b = parse(z.object({ reason: z.string().trim().min(3, "Give a reason for taking over").max(500) }), body);
    const t = await this.lockTarget(u, kind, id);
    const key = this.own.keyFor(t);
    const held = await this.own.activeLock(key);
    const until = new Date(Date.now() + LOCK_SECONDS * 1000);
    await this.prisma.workLock.upsert({ where: { key }, create: { key, tenantId: u.tenantId as string, userId: u.id, userName: u.name, expiresAt: until }, update: { userId: u.id, userName: u.name, acquiredAt: new Date(), expiresAt: until } });
    await this.audit.log(u, "rfq.lock_taken_over", { entityType: t.rfqId ? "rfq" : "bid", entityId: t.rfqId ?? (t.bidId as string), rfqId: t.rfqId, before: { editor: held?.userName ?? null }, after: { editor: u.name }, details: { reason: b.reason } });
    if (held && held.userId !== u.id) {
      const ref = t.rfqId ? (await this.prisma.rfq.findUnique({ where: { id: t.rfqId }, select: { ref: true } }))?.ref : (await this.prisma.bid.findUnique({ where: { id: t.bidId as string }, select: { ref: true } }))?.ref;
      await this.notify.send([held.userId], { category: "rfq_assigned", type: "rfq.lock_taken", params: { ref, from: u.name, reason: b.reason }, link: t.rfqId ? `/rfqs/${t.rfqId}` : `/bids/${t.bidId}`, tenantId: u.tenantId });
    }
    return { mine: true, by: u.name, until };
  }
  @RequireFeature("rfqs", "view") @Get("rfqs/:id/lock") rfqLock(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.lockState(u, "rfqs", id); }
  @RequireFeature("rfqs", "edit") @WriteRule("open") @Post("rfqs/:id/lock") rfqTake(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.takeLock(u, "rfqs", id); }
  @RequireFeature("rfqs", "view") @WriteRule("open") @Delete("rfqs/:id/lock") rfqDrop(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.dropLock(u, "rfqs", id); }
  @RequireFeature("rfq_override", "full") @WriteRule("open") @Post("rfqs/:id/lock/override") rfqOver(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.overrideLock(u, "rfqs", id, b); }
  @RequireFeature("bids", "view") @Get("bids/:id/lock") bidLock(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.lockState(u, "bids", id); }
  @RequireFeature("bids", "edit") @WriteRule("open") @Post("bids/:id/lock") bidTake(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.takeLock(u, "bids", id); }
  @RequireFeature("bids", "view") @WriteRule("open") @Delete("bids/:id/lock") bidDrop(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.dropLock(u, "bids", id); }
  @RequireFeature("rfq_override", "full") @WriteRule("open") @Post("bids/:id/lock/override") bidOver(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.overrideLock(u, "bids", id, b); }

  // Assignment ------------------------------------------------------
  /** An executive takes an unassigned RFQ of their workspace. The first one to press the button gets it. */
  @RequireFeature("rfqs", "edit")
  @WriteRule("open")
  @Post("rfqs/:id/claim")
  async claim(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const r = await this.rfqs.load(u, id);
    if (u.level !== "executive") throw new BadRequestException("Use Assign to give this RFQ to someone");
    await this.prisma.$transaction(async (tx) => {
      const got = await tx.rfq.updateMany({ where: { id, assigneeId: null }, data: { assigneeId: u.id } });
      if (!got.count) throw new ConflictException("Someone else just took this RFQ");
      await assignOwner(tx, id, { id: u.id, workspaceId: u.workspaceId }, u.id, { reason: "Taken from the unassigned list" });
    });
    await this.audit.log(u, "rfq.claimed", { entityType: "rfq", entityId: id, before: { assigneeId: null }, after: { assigneeId: u.id } });
    await this.notify.send((await this.rfqs.managers(r.tenantId, r.workspaceId ?? u.workspaceId)).filter((x) => x !== u.id), { category: "rfq_assigned", type: "rfq.claimed", params: { ref: r.ref, name: u.name }, link: `/rfqs/${id}`, tenantId: r.tenantId });
    return { ok: true };
  }

  /** Adds, changes or removes colleagues: collaborators can work on it, backups step in, viewers only read. */
  @RequireFeature("rfq_assignment", "edit")
  @WriteRule("open")
  @Put("rfqs/:id/team")
  async team(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ members: z.array(z.object({ userId: z.string().uuid(), role: z.enum(["COLLABORATOR", "BACKUP", "VIEWER"]) })).max(50) }), body);
    const r = await this.rfqs.load(u, id);
    const want = new Map(b.members.filter((m) => m.userId !== r.assigneeId).map((m) => [m.userId, m.role]));
    for (const x of want.keys()) await this.rfqs.target(u, x);
    const added: string[] = [];
    const before = await this.prisma.rfqAssignment.findMany({ where: { rfqId: id, endedAt: null, role: { not: "OWNER" } }, select: { userId: true, role: true } });
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Rfq" WHERE id = ${id} FOR UPDATE`;
      const cur = await tx.rfqAssignment.findMany({ where: { rfqId: id, endedAt: null, role: { not: "OWNER" } } });
      for (const c of cur) if (want.get(c.userId) !== c.role) await tx.rfqAssignment.update({ where: { id: c.id }, data: { endedAt: new Date(), endReason: want.has(c.userId) ? "Role changed" : "Removed" } });
      for (const [userId, role] of want) if (!cur.some((c) => c.userId === userId && c.role === role)) { await tx.rfqAssignment.create({ data: { tenantId: r.tenantId, rfqId: id, userId, role, assignedById: u.id, priority: r.priority, deadline: r.internalDeadline } }); added.push(userId); }
      const gone = cur.filter((c) => !["COLLABORATOR", "BACKUP"].includes(want.get(c.userId) ?? "")).map((c) => c.userId);
      await tx.workLock.deleteMany({ where: { key: `rfq:${id}`, userId: { in: gone } } });
    });
    await this.audit.log(u, "rfq.team_changed", { entityType: "rfq", entityId: id, before, after: b.members });
    await this.notify.send(added.filter((x) => x !== u.id), { category: "rfq_assigned", type: "rfq.shared", params: { ref: r.ref, title: r.title, from: u.name }, link: `/rfqs/${id}`, tenantId: r.tenantId });
    return { ok: true };
  }

  // Stage, review, notes --------------------------------------------
  private async changeStage(u: AuthUser, id: string, to: RfqStage, note?: string) {
    const r = await this.rfqs.load(u, id);
    const s = await opsSettings(this.prisma, r.tenantId);
    if (!canMoveStage(r.stage as RfqStage, to) || !manualStages(r.stage as RfqStage, !!r.assigneeId, s.stages).includes(to)) throw new ConflictException(`An RFQ cannot move from "${stageLabel(r.stage, s.stages)}" to "${stageLabel(to, s.stages)}" here`);
    if (["CANCELLED", "NO_BID", "ON_HOLD"].includes(to) && !note) throw new BadRequestException({ message: "Give a reason", fields: [{ path: "note", message: "Required" }] });
    if (["CANCELLED", "NO_BID"].includes(to)) {
      const open = await this.prisma.bid.findFirst({ where: { rfqId: id, archivedAt: null, status: { notIn: ["lost", "cancelled", "no_bid"] } }, select: { ref: true } });
      if (open) throw new ConflictException(`${open.ref} is still open. Close the bid first; the RFQ follows it.`);
    }
    return this.rfqs.moveStage(u, id, to, note);
  }
  @RequireFeature("rfqs", "edit")
  @Post("rfqs/:id/stage")
  async stage(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ to: z.enum(RFQ_STAGES), note: z.string().trim().max(1000).optional() }), body);
    const r = await this.changeStage(u, id, b.to, b.note);
    return { stage: r.stage };
  }

  @RequireFeature("rfqs", "edit")
  @Put("rfqs/:id/review")
  async review(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const t = z.string().trim().max(5000).nullable().optional();
    const b = parse(z.object({
      understood: z.enum(["YES", "PARTLY", "NO"]).nullable().optional(), missingInfo: t, clarification: t, technicalFeasibility: z.enum(["FEASIBLE", "WITH_CHANGES", "NOT_FEASIBLE", "UNKNOWN"]).nullable().optional(), countryFeasibility: t,
      sampleAvailability: t, complexity: z.enum(["LOW", "MEDIUM", "HIGH"]).nullable().optional(), remarks: t,
    }), body);
    const r = await this.rfqs.load(u, id);
    const review = { ...(r.review as object), ...b, updatedAt: new Date().toISOString(), updatedBy: u.name };
    await this.prisma.rfq.update({ where: { id }, data: { review, version: { increment: 1 } } });
    await this.audit.log(u, "rfq.reviewed", { entityType: "rfq", entityId: id, before: r.review, after: b });
    return review;
  }

  @RequireFeature("rfqs", "view")
  @WriteRule("open")
  @Post("rfqs/:id/notes")
  async note(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ kind: z.enum(["COMMENT", "CLARIFICATION", "INSTRUCTION", "MANAGEMENT"]).default("COMMENT"), text: z.string().trim().min(1, "Write something first").max(10_000), recipientIds: z.array(z.string().uuid()).max(30).default([]), parentId: z.string().uuid().optional() }), body);
    if (u.level === "executive" && ["INSTRUCTION", "MANAGEMENT"].includes(b.kind)) throw new ForbiddenException("Only Bid Managers can write this kind of note");
    const r = await this.rfqs.load(u, id);
    if (b.parentId && !(await this.prisma.rfqNote.findFirst({ where: { id: b.parentId, rfqId: id, ...(u.level === "executive" ? { kind: { not: "MANAGEMENT" } } : {}) } }))) throw new NotFoundException("The note you are answering was not found");
    // A note reaches only people who may open this RFQ; a confidential one only managers and administrators.
    const allowed = new Set([...(await this.rfqs.managers(r.tenantId, r.workspaceId)), ...(b.kind === "MANAGEMENT" ? [] : [r.assigneeId, ...(await this.prisma.rfqAssignment.findMany({ where: { rfqId: id, endedAt: null }, select: { userId: true } })).map((x) => x.userId)])].filter(Boolean) as string[]);
    if (b.recipientIds.some((x) => !allowed.has(x))) throw new BadRequestException("One of the recipients cannot open this RFQ. Add them to its team first.");
    let to = b.recipientIds;
    if (!to.length && b.kind === "CLARIFICATION") to = u.level === "executive" ? await this.rfqs.managers(r.tenantId, r.workspaceId) : r.assigneeId ? [r.assigneeId] : [];
    if (!to.length && b.kind === "INSTRUCTION" && r.assigneeId) to = [r.assigneeId];
    const n = await this.prisma.rfqNote.create({ data: { tenantId: r.tenantId, rfqId: id, kind: b.kind, text: b.text, byId: u.id, recipientIds: to, parentId: b.parentId } });
    await this.audit.log(u, b.kind === "MANAGEMENT" ? "rfq.management_note" : "rfq.note_added", { entityType: "rfq", entityId: id, details: { kind: b.kind, noteId: n.id, recipients: to.length } });
    const tell = to.length ? to : [r.assigneeId ?? "", ...(b.parentId ? [(await this.prisma.rfqNote.findUnique({ where: { id: b.parentId } }))?.byId ?? ""] : [])];
    await this.notify.send(tell.filter((x) => x && x !== u.id && allowed.has(x)), { category: "rfq_assigned", type: b.kind === "CLARIFICATION" ? "rfq.clarification" : b.kind === "INSTRUCTION" ? "rfq.instruction" : "rfq.comment", params: { ref: r.ref, from: u.name }, link: `/rfqs/${id}?tab=discussion`, tenantId: r.tenantId });
    return n;
  }

  @RequireFeature("rfqs", "view")
  @WriteRule("open")
  @Post("rfqs/:id/notes/:noteId/resolve")
  async resolveNote(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("noteId") noteId: string) {
    await this.rfqs.load(u, id);
    const n = await this.prisma.rfqNote.findFirst({ where: { id: noteId, rfqId: id, kind: "CLARIFICATION" } });
    if (!n) throw new NotFoundException("Clarification not found");
    if (u.level === "executive" && n.byId !== u.id && !n.recipientIds.includes(u.id)) throw new ForbiddenException("Only the people in this question can close it");
    await this.prisma.rfqNote.update({ where: { id: noteId }, data: { resolvedAt: new Date(), resolvedById: u.id } });
    await this.audit.log(u, "rfq.clarification_resolved", { entityType: "rfq", entityId: id, details: { noteId } });
    return { ok: true };
  }

  // Attachments -----------------------------------------------------
  @RequireFeature("rfqs", "edit")
  @Post("rfqs/:id/attachments")
  async attach(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ ids: z.array(z.string().uuid()).min(1).max(20) }), body);
    const r = await this.rfqs.load(u, id);
    const ids = await this.files.ownIds(u, "rfq", b.ids);
    if (r.attachmentIds.length + ids.length > 100) throw new BadRequestException("An RFQ can hold at most 100 files");
    await this.prisma.rfq.update({ where: { id }, data: { attachmentIds: { push: ids.filter((x) => !r.attachmentIds.includes(x)) } } });
    await this.audit.log(u, "rfq.files_added", { entityType: "rfq", entityId: id, details: { files: (await this.files.meta(ids)).map((f) => f.name) } });
    return this.files.meta([...r.attachmentIds, ...ids]);
  }
  @RequireFeature("rfqs", "edit")
  @Delete("rfqs/:id/attachments/:fileId")
  async detach(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("fileId") fileId: string) {
    const r = await this.rfqs.load(u, id);
    if (!r.attachmentIds.includes(fileId)) throw new NotFoundException("File not found");
    const [f] = await this.files.meta([fileId]);
    // The file itself stays stored, so the audit trail can always be followed.
    await this.prisma.rfq.update({ where: { id }, data: { attachmentIds: r.attachmentIds.filter((x) => x !== fileId) } });
    await this.audit.log(u, "rfq.file_removed", { entityType: "rfq", entityId: id, before: { file: f?.name, fileId } });
    return { ok: true };
  }
}
