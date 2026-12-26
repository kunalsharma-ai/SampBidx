import { CatalogService } from "../common/catalog.service";
import { CompanyService } from "../company/company.service";
import { backgroundJobs } from "../common/jobs";
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Param, Post, Put, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { createHash } from "crypto";
import { gunzipSync, gzipSync } from "zlib";
import argon2 from "argon2";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { join } from "path";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { NotifyService } from "../notifications/notify.service";
import { CurrentUser, Platform, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { workspaceScope } from "../common/scope";
import { zip } from "../common/zip";

const FONTS = join(__dirname, "..", "..", "assets", "fonts");
const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
/** Audit records that keep their own, longer retention (security, contractual and financial). */
const PROTECTED = ["auth", "security", "contract", "procurement", "invoice", "po", "user", "console", "platform"];
export interface ArchiveSettings { retentionDays: number; autoArchive: boolean; autoDeleteDays: number | null; protectedRetentionDays: number; recycleDays: number }
const DEFAULTS: ArchiveSettings = { retentionDays: 7, autoArchive: true, autoDeleteDays: null, protectedRetentionDays: 365, recycleDays: 30 };
type LogRow = { id: string; tenantId: string | null; actorId: string | null; actorEmail: string | null; action: string; entityType: string | null; entityId: string | null; details: unknown; ip: string | null; at: string; actorName?: string | null; actorRole?: string | null; rfqId?: string | null; before?: unknown; after?: unknown };
const moduleOf = (action: string) => action.split(".")[0];

@Injectable()
export class ArchiveService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Archive");
  private timer: NodeJS.Timeout | null = null;
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotifyService) {}
  onModuleInit() { if (!backgroundJobs()) return; this.timer = setInterval(() => this.daily().catch((e) => this.log.warn(String(e))), 6 * 3600_000); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async settings(tenantId: string): Promise<ArchiveSettings> {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
    return { ...DEFAULTS, ...((t.settings as { archive?: Partial<ArchiveSettings> }).archive ?? {}) };
  }

  /** Copies eligible operational logs into a compressed archive, verifies it, and only then removes the active copies. Business records are never touched. */
  async archive(tenantId: string, byId: string | null, olderThanDays?: number) {
    const s = await this.settings(tenantId);
    const days = olderThanDays ?? s.retentionDays;
    const cutoff = new Date(Date.now() - days * 86400_000);
    const job = await this.prisma.archiveJob.create({ data: { tenantId, kind: byId ? "MANUAL" : "AUTOMATIC", status: "RUNNING", byId } });
    try {
      const rows = await this.prisma.auditLog.findMany({ where: { tenantId, at: { lt: cutoff } }, orderBy: { id: "asc" }, take: 50_000 });
      if (!rows.length) { await this.prisma.archiveJob.update({ where: { id: job.id }, data: { status: "NOTHING_TO_ARCHIVE", finishedAt: new Date() } }); return { job: job.id, rows: 0 }; }
      const ndjson = rows.map((r) => JSON.stringify({ ...r, id: r.id.toString(), at: r.at.toISOString() })).join("\n");
      const raw = Buffer.from(ndjson, "utf8");
      const gz = gzipSync(raw, { level: 9 });
      const digest = sha(raw);
      // Integrity check before anything is removed.
      const back = gunzipSync(gz);
      if (sha(back) !== digest || back.toString("utf8").split("\n").length !== rows.length) throw new Error("Integrity verification failed");
      const a = await this.prisma.logArchive.create({ data: { tenantId, fromAt: rows[0].at, toAt: rows[rows.length - 1].at, rows: rows.length, data: new Uint8Array(gz), rawSize: raw.length, size: gz.length, sha256: digest, modules: [...new Set(rows.map((r) => moduleOf(r.action)))], actorIds: [...new Set(rows.map((r) => r.actorId).filter(Boolean) as string[])], createdById: byId } });
      const stored = await this.prisma.logArchive.findUniqueOrThrow({ where: { id: a.id }, select: { data: true } });
      if (sha(gunzipSync(Buffer.from(stored.data))) !== digest) throw new Error("Stored archive failed verification; active logs were kept");
      await this.prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL sbx.archive = 'verified'");
        await tx.auditLog.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
      });
      await this.prisma.archiveJob.update({ where: { id: job.id }, data: { status: "DONE", rows: rows.length, archiveId: a.id, finishedAt: new Date() } });
      return { job: job.id, rows: rows.length, archiveId: a.id };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await this.prisma.archiveJob.update({ where: { id: job.id }, data: { status: "FAILED", error: msg.slice(0, 500), finishedAt: new Date() } });
      await this.notify.send(await this.notify.superAdmins(tenantId), { category: "integration_failure", type: "archive.failed", params: { error: msg }, link: "/system/archive", tenantId });
      return { job: job.id, rows: 0, error: msg };
    }
  }

  rows(a: { data: Uint8Array | Buffer }): LogRow[] {
    const text = gunzipSync(Buffer.from(a.data)).toString("utf8");
    return text ? text.split("\n").map((l) => JSON.parse(l) as LogRow) : [];
  }

  async daily() {
    const tenants = await this.prisma.tenant.findMany({ where: { status: { in: ["ACTIVE", "TRIAL"] } }, select: { id: true } });
    for (const t of tenants) {
      const s = await this.settings(t.id);
      if (s.autoArchive) await this.archive(t.id, null);
      if (s.autoDeleteDays) {
        const old = await this.prisma.logArchive.findMany({ where: { tenantId: t.id, status: "ACTIVE", legalHold: false, toAt: { lt: new Date(Date.now() - s.autoDeleteDays * 86400_000) } } });
        for (const a of old) if (!this.protectedUntil(a, s)) await this.prisma.logArchive.update({ where: { id: a.id }, data: { status: "RECYCLED", recycledAt: new Date() } });
      }
    }
  }

  /** Archives containing protected records keep them until their own retention ends. */
  protectedUntil(a: { modules: string[]; toAt: Date }, s: ArchiveSettings) {
    if (!a.modules.some((m) => PROTECTED.includes(m))) return null;
    const until = new Date(a.toAt.getTime() + s.protectedRetentionDays * 86400_000);
    return until > new Date() ? until : null;
  }

  async file(a: { id: string; fromAt: Date; toAt: Date; data: Uint8Array }, format: string, rows?: LogRow[]): Promise<{ name: string; mime: string; data: Buffer }> {
    const rs = rows ?? this.rows(a);
    const base = `audit-archive-${a.fromAt.toISOString().slice(0, 10)}_${a.toAt.toISOString().slice(0, 10)}`;
    const cols = ["at", "actorEmail", "action", "entityType", "entityId", "ip", "details"] as const;
    const val = (r: LogRow, c: (typeof cols)[number]) => (c === "details" ? JSON.stringify(r.details ?? {}) : String(r[c] ?? ""));
    if (format === "json") return { name: `${base}.json`, mime: "application/json", data: Buffer.from(JSON.stringify(rs, null, 1)) };
    if (format === "txt") return { name: `${base}.txt`, mime: "text/plain", data: Buffer.from(rs.map((r) => `${r.at}  ${r.actorEmail ?? "system"}  ${r.action}  ${[r.entityType, r.entityId].filter(Boolean).join(":")}`).join("\n")) };
    if (format === "csv") { const esc = (s: string) => (/[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : "") + s.replace(/"/g, '""')}"` : s); return { name: `${base}.csv`, mime: "text/csv", data: Buffer.from("﻿" + [cols.join(","), ...rs.map((r) => cols.map((c) => esc(val(r, c))).join(","))].join("\r\n")) }; }
    if (format === "xlsx") {
      const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("Archive");
      ws.columns = cols.map((c) => ({ header: c, key: c, width: c === "details" ? 60 : 22 }));
      for (const r of rs) ws.addRow(Object.fromEntries(cols.map((c) => [c, val(r, c)])));
      ws.getRow(1).font = { bold: true };
      return { name: `${base}.xlsx`, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", data: Buffer.from(await wb.xlsx.writeBuffer()) };
    }
    if (format === "pdf") {
      const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 30 }); doc.registerFont("b", join(FONTS, "DejaVuSans.ttf"));
      const ch: Buffer[] = []; doc.on("data", (c: Buffer) => ch.push(c)); const end = new Promise<void>((r) => doc.on("end", () => r()));
      doc.font("b").fontSize(12).text(`Audit log archive ${a.fromAt.toISOString().slice(0, 16)} to ${a.toAt.toISOString().slice(0, 16)} (${rs.length} records)`); doc.moveDown();
      doc.fontSize(7);
      for (const r of rs.slice(0, 5000)) doc.text(`${r.at.slice(0, 19).replace("T", " ")}   ${r.actorEmail ?? "system"}   ${r.action}   ${[r.entityType, r.entityId].filter(Boolean).join(":")}`);
      if (rs.length > 5000) doc.text(`${rs.length - 5000} more records are in the CSV, JSON and Excel downloads.`);
      doc.end(); await end;
      return { name: `${base}.pdf`, mime: "application/pdf", data: Buffer.concat(ch) };
    }
    if (format === "zip") return { name: `${base}.zip`, mime: "application/zip", data: zip([{ name: `${base}.ndjson.gz`, data: Buffer.from(a.data) }, { name: `${base}.csv`, data: (await this.file(a, "csv", rs)).data }, { name: "SHA256.txt", data: Buffer.from(`${sha(gunzipSync(Buffer.from(a.data)))}  ${base}.ndjson\n`) }]) };
    throw new BadRequestException("Choose Excel, CSV, PDF, JSON, ZIP or TXT");
  }
}

@Controller()
export class SystemController {
  constructor(private prisma: PrismaService, private audit: AuditService, private svc: ArchiveService, private catalog: CatalogService, private company: CompanyService) {}
  private tid(u: AuthUser) { return u.tenantId as string; }

  // ---------------------------------------------------------------- Activity monitoring
  @RequireFeature("audit", "view")
  @Get("activity/summary")
  async summary(@CurrentUser() u: AuthUser, @Query("days") daysQ = "7", @Query("userId") userId?: string, @Query("module") module?: string, @Query("workspaceId") workspaceId?: string, @Query("q") q?: string, @Query("page") pageQ = "1") {
    const days = Math.min(90, Math.max(1, Number(daysQ) || 7));
    const from = new Date(Date.now() - days * 86400_000);
    const ws = await workspaceScope(this.prisma, u);
    const users = await this.prisma.user.findMany({ where: { tenantId: this.tid(u), ...(ws ? { workspaceId: { in: ws } } : {}) }, select: { id: true, name: true, email: true, workspaceId: true } });
    const wsNames = new Map((await this.prisma.workspace.findMany({ where: { tenantId: this.tid(u) }, select: { id: true, name: true } })).map((w) => [w.id, w.name]));
    let actorIds = ws ? users.map((x) => x.id) : null;
    if (userId) actorIds = (actorIds ?? users.map((x) => x.id)).filter((x) => x === userId);
    if (workspaceId) actorIds = (actorIds ?? users.map((x) => x.id)).filter((x) => users.find((y) => y.id === x)?.workspaceId === workspaceId);
    const where = { tenantId: this.tid(u), at: { gte: from }, ...(actorIds ? { actorId: { in: actorIds } } : {}), ...(module ? { action: { startsWith: `${module}.` } } : {}), ...(q ? { OR: [{ action: { contains: q, mode: "insensitive" as const } }, { actorEmail: { contains: q, mode: "insensitive" as const } }, { entityId: { contains: q } }] } : {}) };
    const all = await this.prisma.auditLog.findMany({ where, select: { actorId: true, action: true, at: true }, take: 50_000 });
    const page = Math.max(1, Number(pageQ) || 1);
    const events = await this.prisma.auditLog.findMany({ where, orderBy: { at: "desc" }, skip: (page - 1) * 50, take: 50 });
    const byDay = new Map<string, number>(), byUser = new Map<string, number>(), byModule = new Map<string, number>(), byWs = new Map<string, number>();
    for (const r of all) {
      const d = r.at.toISOString().slice(0, 10); byDay.set(d, (byDay.get(d) ?? 0) + 1);
      if (r.actorId) byUser.set(r.actorId, (byUser.get(r.actorId) ?? 0) + 1);
      byModule.set(moduleOf(r.action), (byModule.get(moduleOf(r.action)) ?? 0) + 1);
      const w = users.find((x) => x.id === r.actorId)?.workspaceId; const wk = w ? wsNames.get(w) ?? "Team" : "No team"; byWs.set(wk, (byWs.get(wk) ?? 0) + 1);
    }
    const emails = users.map((x) => x.email);
    const logins = await this.prisma.loginEvent.findMany({ where: { email: { in: emails }, at: { gte: from }, console: false }, select: { success: true, email: true, at: true, ip: true, reason: true }, orderBy: { at: "desc" }, take: 2000 });
    const series = Array.from({ length: days }, (_, i) => { const d = new Date(Date.now() - (days - 1 - i) * 86400_000).toISOString().slice(0, 10); return { day: d, count: byDay.get(d) ?? 0 }; });
    const sort = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]);
    return {
      total: all.length, series, logins: { success: logins.filter((l) => l.success).length, failed: logins.filter((l) => !l.success).length, recentFailed: logins.filter((l) => !l.success).slice(0, 10) },
      byUser: sort(byUser).slice(0, 15).map(([id, n]) => ({ id, name: users.find((x) => x.id === id)?.name ?? "Former user", count: n })),
      byModule: sort(byModule).map(([k, n]) => ({ module: k, count: n })), byWorkspace: sort(byWs).map(([k, n]) => ({ workspace: k, count: n })),
      events: events.map((e) => ({ ...e, id: e.id.toString() })), page, pages: Math.ceil(all.length / 50), people: users.map((x) => ({ id: x.id, name: x.name })), workspaces: [...wsNames.entries()].filter(([id]) => !ws || ws.includes(id)).map(([id, name]) => ({ id, name })),
    };
  }

  // ---------------------------------------------------------------- Archive log management
  @RequireFeature("log_archive", "view")
  @Get("archive")
  async list(@CurrentUser() u: AuthUser, @Query("status") status = "ACTIVE", @Query("from") from?: string, @Query("to") to?: string, @Query("module") module?: string, @Query("userId") userId?: string) {
    const s = await this.svc.settings(this.tid(u));
    const rows = await this.prisma.logArchive.findMany({ where: { tenantId: this.tid(u), status, ...(from ? { toAt: { gte: new Date(from) } } : {}), ...(to ? { fromAt: { lte: new Date(to) } } : {}), ...(module ? { modules: { has: module } } : {}), ...(userId ? { actorIds: { has: userId } } : {}) }, select: { id: true, fromAt: true, toAt: true, rows: true, rawSize: true, size: true, sha256: true, modules: true, status: true, legalHold: true, createdAt: true, recycledAt: true, createdById: true }, orderBy: { fromAt: "desc" } });
    const eligible = await this.prisma.auditLog.count({ where: { tenantId: this.tid(u), at: { lt: new Date(Date.now() - s.retentionDays * 86400_000) } } });
    const active = await this.prisma.auditLog.count({ where: { tenantId: this.tid(u) } });
    const people = await this.prisma.user.findMany({ where: { tenantId: this.tid(u) }, select: { id: true, name: true } });
    return { rows: rows.map((r) => ({ ...r, protectedUntil: this.svc.protectedUntil(r, s) })), settings: s, eligible, active, people, totals: { archives: rows.length, size: rows.reduce((a, r) => a + r.size, 0), rawSize: rows.reduce((a, r) => a + r.rawSize, 0) }, canFull: can(u, "log_archive", "full") };
  }

  @RequireFeature("log_archive", "full")
  @Put("archive/settings")
  async saveSettings(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ retentionDays: z.number().int().min(1).max(365), autoArchive: z.boolean(), autoDeleteDays: z.number().int().min(30).max(3650).nullable(), protectedRetentionDays: z.number().int().min(365).max(3650), recycleDays: z.number().int().min(7).max(365) }), body);
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: this.tid(u) } });
    await this.prisma.tenant.update({ where: { id: t.id }, data: { settings: { ...(t.settings as object), archive: b } } });
    await this.audit.log(u, "security.archive_settings", { details: b });
    return b;
  }

  @RequireFeature("log_archive", "edit")
  @Post("archive/run")
  async run(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ olderThanDays: z.number().int().min(0).max(3650).optional() }), body ?? {});
    const r = await this.svc.archive(this.tid(u), u.id, b.olderThanDays);
    await this.audit.log(u, "security.archive_run", { details: r });
    return r;
  }

  @RequireFeature("log_archive", "view")
  @Get("archive/jobs")
  async jobs(@CurrentUser() u: AuthUser) { return this.prisma.archiveJob.findMany({ where: { tenantId: this.tid(u) }, orderBy: { startedAt: "desc" }, take: 100 }); }

  @RequireFeature("log_archive", "view")
  @Get("archive/search")
  async search(@CurrentUser() u: AuthUser, @Query("q") q = "", @Query("userId") userId?: string, @Query("module") module?: string) {
    const needle = q.toLowerCase();
    const archives = await this.prisma.logArchive.findMany({ where: { tenantId: this.tid(u), status: "ACTIVE", ...(module ? { modules: { has: module } } : {}), ...(userId ? { actorIds: { has: userId } } : {}) }, orderBy: { fromAt: "desc" }, take: 50 });
    const hits: (LogRow & { archiveId: string })[] = [];
    for (const a of archives) {
      for (const r of this.svc.rows(a)) {
        if (userId && r.actorId !== userId) continue;
        if (module && moduleOf(r.action) !== module) continue;
        if (needle && !`${r.action} ${r.actorEmail} ${r.entityType} ${r.entityId}`.toLowerCase().includes(needle)) continue;
        hits.push({ ...r, archiveId: a.id });
        if (hits.length >= 300) return { hits, truncated: true };
      }
    }
    return { hits, truncated: false };
  }

  @RequireFeature("log_archive", "view")
  @Get("archive/:id/preview")
  async preview(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const a = await this.prisma.logArchive.findFirst({ where: { id, tenantId: this.tid(u) } });
    if (!a) throw new NotFoundException("Archive not found");
    const rows = this.svc.rows(a);
    return { integrity: sha(gunzipSync(Buffer.from(a.data))) === a.sha256 ? "VERIFIED" : "MISMATCH", rows: rows.slice(0, 200), total: rows.length };
  }

  @RequireFeature("log_archive", "view")
  @Get("archive/:id/download")
  async download(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query("format") format = "csv", @Res() res: Response) {
    const a = await this.prisma.logArchive.findFirst({ where: { id, tenantId: this.tid(u) } });
    if (!a) throw new NotFoundException("Archive not found");
    const f = await this.svc.file(a, format);
    await this.audit.log(u, "security.archive_download", { entityType: "archive", entityId: id, details: { format } });
    res.setHeader("Content-Type", f.mime); res.setHeader("Content-Disposition", `attachment; filename="${f.name}"`); res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(f.data);
  }

  @RequireFeature("log_archive", "view")
  @Post("archive/bulk-download")
  async bulkDownload(@CurrentUser() u: AuthUser, @Body() body: unknown, @Res() res: Response) {
    const b = parse(z.object({ ids: z.array(z.string().uuid()).max(500).optional(), all: z.boolean().optional(), format: z.enum(["csv", "json", "txt", "xlsx", "pdf"]).default("csv") }), body);
    const archives = await this.prisma.logArchive.findMany({ where: { tenantId: this.tid(u), status: "ACTIVE", ...(b.all ? {} : { id: { in: b.ids ?? [] } }) } });
    if (!archives.length) throw new NotFoundException("No archives selected");
    const files = [];
    for (const a of archives) { const f = await this.svc.file(a, b.format); files.push({ name: f.name, data: f.data }); }
    await this.audit.log(u, "security.archive_download", { details: { count: archives.length, format: b.format } });
    res.setHeader("Content-Type", "application/zip"); res.setHeader("Content-Disposition", `attachment; filename="audit-archives.zip"`);
    res.send(zip(files));
  }

  @RequireFeature("log_archive", "full")
  @Post("archive/action")
  async action(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ ids: z.array(z.string().uuid()).min(1).max(500), action: z.enum(["recycle", "unrecycle", "restore", "hold", "release"]) }), body);
    const s = await this.svc.settings(this.tid(u));
    const archives = await this.prisma.logArchive.findMany({ where: { tenantId: this.tid(u), id: { in: b.ids } } });
    const done: string[] = [], skipped: { id: string; reason: string }[] = [];
    for (const a of archives) {
      if (b.action === "recycle") {
        if (a.legalHold) { skipped.push({ id: a.id, reason: "Legal hold" }); continue; }
        if (this.svc.protectedUntil(a, s)) { skipped.push({ id: a.id, reason: `Protected records until ${this.svc.protectedUntil(a, s)!.toISOString().slice(0, 10)}` }); continue; }
        await this.prisma.logArchive.update({ where: { id: a.id }, data: { status: "RECYCLED", recycledAt: new Date() } });
      } else if (b.action === "unrecycle") await this.prisma.logArchive.update({ where: { id: a.id }, data: { status: "ACTIVE", recycledAt: null } });
      else if (b.action === "hold" || b.action === "release") await this.prisma.logArchive.update({ where: { id: a.id }, data: { legalHold: b.action === "hold" } });
      else if (b.action === "restore") {
        const rows = this.svc.rows(a);
        await this.prisma.auditLog.createMany({ data: rows.map((r) => ({ id: BigInt(r.id), tenantId: r.tenantId, actorId: r.actorId, actorEmail: r.actorEmail, actorName: r.actorName, actorRole: r.actorRole, rfqId: r.rfqId, before: (r.before ?? undefined) as object | undefined, after: (r.after ?? undefined) as object | undefined, action: r.action, entityType: r.entityType, entityId: r.entityId, details: (r.details ?? {}) as object, ip: r.ip, at: new Date(r.at) })), skipDuplicates: true });
      }
      done.push(a.id);
    }
    await this.audit.log(u, `security.archive_${b.action}`, { details: { done: done.length, skipped: skipped.length } });
    return { done, skipped };
  }

  /** Permanent deletion: recycle bin only, never under legal hold or protected retention, and only after re-entering the password. */
  @RequireFeature("log_archive", "full")
  @Post("archive/purge")
  async purge(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ ids: z.array(z.string().uuid()).min(1).max(500), password: z.string().min(1).max(200), reason: z.string().max(500).optional() }), body);
    if (u.level !== "super") throw new ForbiddenException("Only Super Admins can delete archives");
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    if (!me.passwordHash || !(await argon2.verify(me.passwordHash, b.password))) throw new ForbiddenException("Your password is not correct");
    const s = await this.svc.settings(this.tid(u));
    const archives = await this.prisma.logArchive.findMany({ where: { tenantId: this.tid(u), id: { in: b.ids } } });
    const deleted: string[] = [], skipped: { id: string; reason: string }[] = [];
    for (const a of archives) {
      if (a.status !== "RECYCLED") { skipped.push({ id: a.id, reason: "Move it to the recycle bin first" }); continue; }
      if (a.legalHold) { skipped.push({ id: a.id, reason: "Legal hold" }); continue; }
      if (this.svc.protectedUntil(a, s)) { skipped.push({ id: a.id, reason: "Protected retention" }); continue; }
      await this.prisma.$transaction(async (tx) => {
        const prev = await tx.archiveDeletion.findFirst({ where: { tenantId: a.tenantId }, orderBy: { at: "desc" } });
        const prevHash = prev?.hash ?? "GENESIS";
        const at = new Date();
        const h = sha(`${prevHash}|${a.id}|${a.sha256}|${a.rows}|${u.id}|${at.toISOString()}`);
        await tx.archiveDeletion.create({ data: { tenantId: a.tenantId, archiveId: a.id, sha256: a.sha256, rows: a.rows, fromAt: a.fromAt, toAt: a.toAt, byId: u.id, byEmail: u.email, reason: b.reason, prevHash, hash: h, at } });
        await tx.logArchive.delete({ where: { id: a.id } });
      });
      deleted.push(a.id);
    }
    await this.audit.log(u, "security.archive_purge", { details: { deleted: deleted.length, skipped: skipped.length } });
    return { deleted, skipped };
  }

  @RequireFeature("log_archive", "view")
  @Get("archive/deletions")
  async deletions(@CurrentUser() u: AuthUser) {
    const rows = await this.prisma.archiveDeletion.findMany({ where: { tenantId: this.tid(u) }, orderBy: { at: "asc" } });
    let prev = "GENESIS", intact = true;
    for (const r of rows) { if (r.prevHash !== prev || sha(`${r.prevHash}|${r.archiveId}|${r.sha256}|${r.rows}|${r.byId}|${r.at.toISOString()}`) !== r.hash) intact = false; prev = r.hash; }
    return { rows: rows.reverse(), intact };
  }

  // ---------------------------------------------------------------- Storage
  @RequireFeature("storage", "view")
  @Get("storage")
  async storage(@CurrentUser() u: AuthUser) {
    const tid = this.tid(u);
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tid }, include: { plan: true } });
    const byScope = await this.prisma.attachment.groupBy({ by: ["scope"], where: { tenantId: tid }, _sum: { size: true }, _count: true });
    const [logBytes] = await this.prisma.$queryRaw<{ b: bigint | null; n: bigint }[]>`SELECT COALESCE(SUM(pg_column_size(a.*)),0)::bigint AS b, COUNT(*)::bigint AS n FROM "AuditLog" a WHERE "tenantId" = ${tid}`;
    const arch = await this.prisma.logArchive.aggregate({ where: { tenantId: tid }, _sum: { size: true }, _count: true });
    const recycled = await this.prisma.logArchive.aggregate({ where: { tenantId: tid, status: "RECYCLED" }, _sum: { size: true }, _count: true });
    const expired = await this.prisma.reportExport.findMany({ where: { tenantId: tid, expiresAt: { lt: new Date() }, attachmentId: { not: null } }, select: { attachmentId: true } });
    const expiredSize = expired.length ? (await this.prisma.attachment.aggregate({ where: { id: { in: expired.map((e) => e.attachmentId!) } }, _sum: { size: true } }))._sum.size ?? 0 : 0;
    const growth = await this.prisma.$queryRaw<{ m: string; b: bigint }[]>`SELECT to_char(date_trunc('month', "createdAt"), 'YYYY-MM') AS m, COALESCE(SUM(size),0)::bigint AS b FROM "Attachment" WHERE "tenantId" = ${tid} AND "createdAt" > now() - interval '12 months' GROUP BY 1 ORDER BY 1`;
    const label: Record<string, string> = { profile_photo: "Profile pictures", profile_banner: "Profile banners", profile_certificate: "Certificates in profiles", documents: "Quotation PDFs", report: "Report exports", email: "E-mail attachments", procurement: "Procurement files", chat: "Chat files", support: "Support files", onboarding: "Onboarding documents", asset: "Template images", remark: "Remark attachments", portal: "Client portal uploads", contract: "Contracts" };
    const areas = byScope.map((s) => ({ key: s.scope, label: label[s.scope] ?? s.scope, bytes: s._sum.size ?? 0, files: s._count }));
    areas.push({ key: "active_logs", label: "Active activity logs (not counted)", bytes: Number(logBytes?.b ?? 0), files: Number(logBytes?.n ?? 0) });
    areas.push({ key: "archives", label: "Log archives (compressed)", bytes: arch._sum.size ?? 0, files: arch._count });
    // The activity log is shown but takes no room of the plan: nobody can keep it small by deleting files.
    const used = await this.company.storageBytes(tid);
    const limitGb = this.catalog.limits(t).storageGb;
    const s = await this.svc.settings(tid);
    const eligible = await this.prisma.auditLog.count({ where: { tenantId: tid, at: { lt: new Date(Date.now() - s.retentionDays * 86400_000) } } });
    const recs = [
      ...(expired.length ? [{ key: "expired_exports", text: `${expired.length} expired report export file(s) can be removed`, bytes: expiredSize, action: true }] : []),
      ...(recycled._count ? [{ key: "recycled_archives", text: `${recycled._count} archive(s) are in the recycle bin`, bytes: recycled._sum.size ?? 0, action: false }] : []),
      ...(eligible ? [{ key: "archive_logs", text: `${eligible} activity log record(s) are older than ${s.retentionDays} days and can be archived`, bytes: 0, action: false }] : []),
    ];
    return { areas: areas.sort((a, b) => b.bytes - a.bytes), used, limitBytes: limitGb ? limitGb * 1024 ** 3 : null, percent: limitGb ? Math.round((used / (limitGb * 1024 ** 3)) * 1000) / 10 : null, growth: growth.map((g) => ({ month: g.m, bytes: Number(g.b) })), recommendations: recs, notTracked: ["Backups", "AI datasets and models (no external AI is used)"] };
  }

  @RequireFeature("storage", "view")
  @Post("storage/cleanup")
  async cleanup(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ kind: z.enum(["expired_exports"]) }), body);
    if (u.level !== "super") throw new ForbiddenException("Only Super Admins can clean up storage");
    const expired = await this.prisma.reportExport.findMany({ where: { tenantId: this.tid(u), expiresAt: { lt: new Date() }, attachmentId: { not: null } } });
    await this.prisma.attachment.deleteMany({ where: { id: { in: expired.map((e) => e.attachmentId!) }, scope: "report" } });
    await this.prisma.reportExport.updateMany({ where: { id: { in: expired.map((e) => e.id) } }, data: { attachmentId: null, status: "EXPIRED" } });
    await this.audit.log(u, "storage.cleanup", { details: { kind: b.kind, files: expired.length } });
    return { removed: expired.length };
  }
}

/** Platform storage overview: sizes per client only, never client business content. */
@Controller("console/storage")
@Platform()
export class ConsoleStorageController {
  constructor(private prisma: PrismaService) {}
  @Get()
  async get() {
    const [db] = await this.prisma.$queryRaw<{ b: bigint }[]>`SELECT pg_database_size(current_database())::bigint AS b`;
    const tenants = await this.prisma.tenant.findMany({ select: { id: true, name: true, plan: { select: { limits: true } } } });
    const files = await this.prisma.attachment.groupBy({ by: ["tenantId"], _sum: { size: true } });
    const arch = await this.prisma.logArchive.groupBy({ by: ["tenantId"], _sum: { size: true } });
    const logs = await this.prisma.auditLog.groupBy({ by: ["tenantId"], _count: true });
    return {
      databaseBytes: Number(db.b),
      tenants: tenants.map((t) => ({ id: t.id, name: t.name, fileBytes: files.find((f) => f.tenantId === t.id)?._sum.size ?? 0, archiveBytes: arch.find((a) => a.tenantId === t.id)?._sum.size ?? 0, activeLogs: logs.find((l) => l.tenantId === t.id)?._count ?? 0, limitGb: Number((t.plan?.limits as { storageGb?: number } | null)?.storageGb ?? 0) || null })).sort((a, b) => b.fileBytes + b.archiveBytes - (a.fileBytes + a.archiveBytes)),
    };
  }
}
