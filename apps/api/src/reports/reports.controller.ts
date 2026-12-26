import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { BASIS_LABEL, CATEGORY_LABEL, EXPORT_FORMATS, PERIOD_LABEL, PERIODS, REPORTS, SOURCE_COLUMNS, type Source } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, Public, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { workspaceScope } from "../common/scope";
import { FINANCIAL } from "../bi/bi.facts";
import { BiService } from "../bi/bi.service";
import { ReportsService, type ReportParams } from "./reports.service";

const calc = z.object({ key: z.string().regex(/^[a-zA-Z]\w{0,30}$/), label: z.string().max(60), formula: z.string().min(1).max(300) });
const params = z.object({
  period: z.enum(PERIODS).optional(), from: z.string().max(30).nullish(), to: z.string().max(30).nullish(), basis: z.enum(["received", "created", "sent", "decided"]).optional(), compare: z.boolean().optional(),
  status: z.array(z.string().max(40)).max(40).optional(), category: z.array(z.string().max(20)).max(10).optional(), clientIds: z.array(z.string().uuid()).max(200).optional(), clientGroup: z.string().max(80).optional(),
  ownerIds: z.array(z.string().uuid()).max(200).optional(), workspaceIds: z.array(z.string().uuid()).max(200).optional(), industry: z.string().max(80).optional(), country: z.string().max(3).optional(), search: z.string().max(100).optional(),
  sentBefore: z.string().max(4).optional(), minRevision: z.string().max(3).optional(), hasDiscount: z.string().max(1).optional(),
  vendorIds: z.array(z.string().uuid()).max(200).optional(), bidRef: z.string().trim().max(60).optional(), methodology: z.string().max(200).optional(), projectState: z.array(z.string().max(30)).max(20).optional(), financial: z.enum(FINANCIAL).optional(), tat: z.string().max(60).optional(), bi: z.record(z.string().max(30), z.string().max(4000)).optional(),
  columns: z.array(z.string().max(40)).max(60).optional(), groupBy: z.string().max(40).nullish(), sort: z.array(z.object({ key: z.string().max(40), dir: z.enum(["asc", "desc"]) })).max(5).optional(),
  calculated: z.array(calc).max(10).optional(), source: z.string().max(30).optional(),
}).partial();
const runBody = z.object({ key: z.string().min(1).max(80), params: params.default({}), limit: z.number().int().min(1).max(1000).optional() });
const exportBody = z.object({ key: z.string().min(1).max(80), params: params.default({}), format: z.enum(EXPORT_FORMATS), structure: z.enum(["SHEETS", "COMBINED", "FILES"]).default("SHEETS") });
const savedBody = z.object({ name: z.string().min(2).max(120), description: z.string().max(500).nullish(), baseKey: z.string().max(80).nullish(), source: z.string().max(30), config: params, shared: z.boolean().default(false) });
const scheduleBody = z.object({
  name: z.string().min(2).max(120), reportKey: z.string().min(1).max(80), params: params.default({}), format: z.enum(EXPORT_FORMATS).default("xlsx"), structure: z.enum(["SHEETS", "COMBINED", "FILES"]).default("SHEETS"),
  frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY", "QUARTERLY"]), weekday: z.number().int().min(0).max(6).nullish(), monthDay: z.number().int().min(1).max(28).nullish(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), timezone: z.string().min(1).max(60), recipientIds: z.array(z.string().uuid()).max(50).default([]), delivery: z.enum(["EMAIL", "LINK"]).default("LINK"),
});

@Controller("reports")
export class ReportsController {
  constructor(private prisma: PrismaService, private svc: ReportsService, private audit: AuditService, private bi: BiService) {}
  private tid(u: AuthUser) { return u.tenantId as string; }

  @RequireFeature("reports", "view")
  @Get("library")
  async library(@CurrentUser() u: AuthUser) {
    const a = this.svc.allowed(u);
    const reports = REPORTS.map((r) => {
      const missing = (r.needs ?? []).filter((n) => !a[n]);
      const sourceOk = this.svc.sourceAllowed(u, r.source);
      return { ...r, available: sourceOk && !missing.length, reason: !sourceOk ? "Needs access to this data" : missing.length ? "Needs commercial access" : null };
    });
    const sources = (Object.keys(SOURCE_COLUMNS) as Source[]).filter((s) => this.svc.sourceAllowed(u, s)).map((s) => ({ key: s, columns: this.svc.visibleColumns(u, s) }));
    const saved = await this.prisma.savedReport.findMany({ where: { tenantId: this.tid(u), archivedAt: null, OR: [{ ownerId: u.id }, { shared: true }] }, orderBy: [{ favorite: "desc" }, { updatedAt: "desc" }] });
    const pages = this.bi.allowed(u).filter((s) => s.key !== "reports");
    return { reports, sources, pages, canExportPages: can(u, "dashboard_export"), saved: saved.map((s) => ({ ...s, mine: s.ownerId === u.id })), periods: PERIODS.map((p) => ({ key: p, label: PERIOD_LABEL[p] })), basis: BASIS_LABEL, categories: CATEGORY_LABEL, access: a, canEdit: can(u, "reports", "edit"), canFull: can(u, "reports", "full") };
  }

  @RequireFeature("reports", "view")
  @Post("run")
  async run(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(runBody, body);
    const cfg = await this.svc.resolve(u, b.key, b.params as ReportParams);
    return this.svc.run(u, cfg, { limit: b.limit ?? 500 });
  }

  @RequireFeature("reports", "view")
  @Post("exports")
  async createExport(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(exportBody, body);
    const ex = await this.svc.createExport(u, b.key, b.params as ReportParams, b.format, b.structure);
    void this.svc.process(ex.id);
    return ex;
  }

  @RequireFeature("reports", "view")
  @Get("exports")
  async exports(@CurrentUser() u: AuthUser) {
    return this.prisma.reportExport.findMany({ where: { tenantId: this.tid(u), userId: u.id }, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, name: true, reportKey: true, format: true, structure: true, status: true, progress: true, rows: true, error: true, expiresAt: true, downloads: true, createdAt: true, finishedAt: true, scheduleId: true } });
  }

  @RequireFeature("reports", "view")
  @Get("exports/:id")
  async exportOne(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const ex = await this.prisma.reportExport.findFirst({ where: { id, tenantId: this.tid(u), userId: u.id }, select: { id: true, name: true, format: true, status: true, progress: true, rows: true, error: true, expiresAt: true, createdAt: true, finishedAt: true } });
    if (!ex) throw new NotFoundException("Export not found");
    return ex;
  }

  @RequireFeature("reports", "view")
  @Get("exports/:id/download")
  async download(@CurrentUser() u: AuthUser, @Param("id") id: string, @Res() res: Response) {
    const ex = await this.prisma.reportExport.findFirst({ where: { id, tenantId: this.tid(u), userId: u.id } });
    if (!ex || ex.status !== "DONE" || !ex.attachmentId) throw new NotFoundException("Export not ready");
    if (ex.expiresAt && ex.expiresAt < new Date()) throw new NotFoundException("This export has expired. Generate it again.");
    const f = await this.prisma.attachment.findUniqueOrThrow({ where: { id: ex.attachmentId } });
    await this.prisma.reportExport.update({ where: { id }, data: { downloads: { increment: 1 } } });
    await this.audit.log(u, "report.download", { entityType: "report", entityId: id });
    res.setHeader("Content-Type", f.mime);
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(f.name)}"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(Buffer.from(f.data));
  }

  // ---------------------------------------------------------------- Saved and custom reports
  @RequireFeature("reports", "edit")
  @Post("saved")
  async save(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(savedBody, body);
    if (b.shared && !can(u, "reports", "full")) throw new ForbiddenException("Sharing reports needs full report access");
    if (b.source === "analytics") {
      const page = this.bi.check(u, (b.baseKey ?? "").replace(/^bi:/, "")); const s = await this.prisma.savedReport.create({ data: { tenantId: this.tid(u), ownerId: u.id, name: b.name, description: b.description, baseKey: `bi:${page.key}`, source: "analytics", config: { bi: b.config.bi ?? {} }, shared: b.shared } });
      await this.audit.log(u, "report.saved", { entityType: "saved_report", entityId: s.id }); return s;
    }
    if (!SOURCE_COLUMNS[b.source as Source]) throw new BadRequestException("Unknown data source");
    if (!this.svc.sourceAllowed(u, b.source as Source)) throw new ForbiddenException("You cannot build reports on this data");
    await this.svc.run(u, { key: "custom", name: b.name, source: b.source as Source, params: b.config as ReportParams }, { limit: 1 });
    const s = await this.prisma.savedReport.create({ data: { tenantId: this.tid(u), ownerId: u.id, name: b.name, description: b.description, baseKey: b.baseKey, source: b.source, config: b.config as object, shared: b.shared } });
    await this.audit.log(u, "report.saved", { entityType: "saved_report", entityId: s.id });
    return s;
  }

  @RequireFeature("reports", "edit")
  @Put("saved/:id")
  async update(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const s = await this.prisma.savedReport.findFirst({ where: { id, tenantId: this.tid(u), ownerId: u.id, archivedAt: null } });
    if (!s) throw new NotFoundException("Saved report not found");
    const b = parse(savedBody, body);
    if (b.shared && !can(u, "reports", "full")) throw new ForbiddenException("Sharing reports needs full report access");
    return this.prisma.savedReport.update({ where: { id }, data: { name: b.name, description: b.description, config: b.config as object, shared: b.shared } });
  }

  @RequireFeature("reports", "view")
  @Patch("saved/:id/favorite")
  async fav(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const s = await this.prisma.savedReport.findFirst({ where: { id, tenantId: this.tid(u), ownerId: u.id } });
    if (!s) throw new NotFoundException("Saved report not found");
    return this.prisma.savedReport.update({ where: { id }, data: { favorite: !s.favorite } });
  }

  @RequireFeature("reports", "edit")
  @Delete("saved/:id")
  async remove(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const s = await this.prisma.savedReport.findFirst({ where: { id, tenantId: this.tid(u), ...(can(u, "reports", "full") && u.level === "super" ? {} : { ownerId: u.id }) } });
    if (!s) throw new NotFoundException("Saved report not found");
    await this.prisma.savedReport.update({ where: { id }, data: { archivedAt: new Date() } });
    return { ok: true };
  }

  // ---------------------------------------------------------------- Schedules
  @RequireFeature("reports", "edit")
  @Get("recipients")
  async recipients(@CurrentUser() u: AuthUser) {
    const ws = await workspaceScope(this.prisma, u);
    return this.prisma.user.findMany({ where: { tenantId: this.tid(u), status: "ACTIVE", ...(ws ? { workspaceId: { in: ws } } : {}) }, select: { id: true, name: true, email: true, title: true }, orderBy: { name: "asc" } });
  }

  @RequireFeature("reports", "edit")
  @Get("schedules")
  async schedules(@CurrentUser() u: AuthUser) {
    return this.prisma.reportSchedule.findMany({ where: { tenantId: this.tid(u), ...(u.level === "super" ? {} : { ownerId: u.id }) }, orderBy: { createdAt: "desc" } });
  }

  @RequireFeature("reports", "edit")
  @Post("schedules")
  async createSchedule(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(scheduleBody, body);
    try { new Intl.DateTimeFormat("en", { timeZone: b.timezone }); } catch { throw new BadRequestException("Unknown time zone"); }
    await this.svc.resolve(u, b.reportKey, b.params as ReportParams);
    const allowedIds = new Set((await this.recipients(u)).map((r) => r.id));
    const bad = b.recipientIds.filter((r) => !allowedIds.has(r));
    if (bad.length) throw new ForbiddenException("Recipients must be people in your organisation and your scope");
    // Sending to others needs approval unless the creator has full report access.
    const needsApproval = b.recipientIds.some((r) => r !== u.id) && !can(u, "reports", "full");
    const data = { ...b, params: b.params as object, weekday: b.weekday ?? null, monthDay: b.monthDay ?? null };
    const s = await this.prisma.reportSchedule.create({ data: { ...data, tenantId: this.tid(u), ownerId: u.id, status: needsApproval ? "PENDING_APPROVAL" : "ACTIVE", nextRunAt: needsApproval ? null : this.svc.nextRun(data), approvedById: needsApproval ? null : u.id } });
    await this.audit.log(u, "report.schedule.create", { entityType: "report_schedule", entityId: s.id, details: { recipients: b.recipientIds.length, delivery: b.delivery } });
    return s;
  }

  @RequireFeature("reports", "edit")
  @Patch("schedules/:id")
  async patchSchedule(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ action: z.enum(["pause", "resume", "approve", "run_now"]) }), body);
    const s = await this.prisma.reportSchedule.findFirst({ where: { id, tenantId: this.tid(u), ...(u.level === "super" ? {} : { ownerId: u.id }) } });
    if (!s) throw new NotFoundException("Schedule not found");
    if (b.action === "approve") {
      if (!can(u, "reports", "full") || s.ownerId === u.id && u.level !== "super") throw new ForbiddenException("Approval needs full report access by another person");
      if (s.status !== "PENDING_APPROVAL") throw new BadRequestException("Nothing to approve");
    }
    if (b.action === "resume" && s.status === "PENDING_APPROVAL") throw new BadRequestException("This schedule is waiting for approval");
    if (b.action === "run_now") {
      if (s.status === "PENDING_APPROVAL") throw new BadRequestException("This schedule is waiting for approval");
      await this.svc.runSchedule(id);
      return this.prisma.reportSchedule.findUniqueOrThrow({ where: { id } });
    }
    const active = b.action !== "pause";
    const r = await this.prisma.reportSchedule.update({ where: { id }, data: { status: active ? "ACTIVE" : "PAUSED", nextRunAt: active ? this.svc.nextRun(s) : null, ...(b.action === "approve" ? { approvedById: u.id } : {}) } });
    await this.audit.log(u, `report.schedule.${b.action}`, { entityType: "report_schedule", entityId: id });
    return r;
  }

  @RequireFeature("reports", "edit")
  @Delete("schedules/:id")
  async deleteSchedule(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const s = await this.prisma.reportSchedule.findFirst({ where: { id, tenantId: this.tid(u), ...(u.level === "super" ? {} : { ownerId: u.id }) } });
    if (!s) throw new NotFoundException("Schedule not found");
    await this.prisma.reportSchedule.delete({ where: { id } });
    await this.audit.log(u, "report.schedule.delete", { entityType: "report_schedule", entityId: id });
    return { ok: true };
  }
}

@Controller("public/reports")
export class PublicReportsController {
  constructor(private svc: ReportsService) {}
  @Public()
  @Get(":token")
  async get(@Param("token") token: string, @Res() res: Response) {
    if (!/^[\w-]{20,64}$/.test(token)) throw new NotFoundException("This link is not valid");
    const f = await this.svc.downloadByToken(token);
    res.setHeader("Content-Type", f.mime);
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(f.name)}"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    res.send(Buffer.from(f.data));
  }
}
