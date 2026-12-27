import { Body, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { BI_SECTIONS, biFormat, checkOutcome, outcomeKind, type Outcome } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { rateLimit } from "../common/ratelimit";
import { bidWhere } from "../common/scope";
import { sendTable } from "../common/table";
import { BiService } from "./bi.service";

/** Analytics & Business Intelligence. Read-only, except for the reason of a lost or won bid. */
@RequireFeature("bi", "view")
@Controller("bi")
export class BiController {
  constructor(private prisma: PrismaService, private audit: AuditService, private svc: BiService) {}

  @Get("sections")
  sections(@CurrentUser() u: AuthUser) { const ok = new Set(this.svc.allowed(u).map((s) => s.key)); return BI_SECTIONS.filter((s) => ok.has(s.key)); }
  @Get("options")
  options(@CurrentUser() u: AuthUser) { return this.svc.options(u); }

  private export(u: AuthUser) { if (!can(u, "dashboard_export")) throw new ForbiddenException("You cannot download analytics"); rateLimit(`bi-export:${u.id}`, 20, 10 * 60_000, "Too many downloads. Please wait a few minutes."); }
  private async company(u: AuthUser) { const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId as string } }); return (t.branding as { displayName?: string } | null)?.displayName || t.name; }
  @Get("records")
  async records(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) { this.section(u, query); const { section: _s, ...rest } = query; return this.svc.records(u, rest); }
  /** A list belongs to a page, and only people who may open that page can open its lists. */
  private section(u: AuthUser, query: Record<string, string>) { this.svc.check(u, query.section ?? ""); }
  @Get("records/export")
  async recordsExport(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>, @Res() res: Response) {
    this.section(u, query); this.export(u); const { section, format = "xlsx", rp: _p, ...rest } = query; const r = await this.svc.records(u, rest, true);
    await this.audit.log(u, "analytics.exported", { entityType: "analytics", entityId: section, details: { list: r.title, format, rows: r.total, filters: rest } });
    return sendTable(res, format, r.title.replace(/[^\w\- ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80), r.columns.map((c) => c.label), r.rows.map((x) => x.cells.map((c, i) => (r.columns[i].unit === "minutes" && typeof c === "number" ? biFormat(c, "minutes") : c))), [], { company: await this.company(u), by: u.name });
  }
  /** Reasons can be recorded later and corrected. The change is kept in the activity log with the reason before. */
  @RequireFeature("bids", "edit")
  @Patch("bids/:id/reason")
  async reason(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const text = (n: number) => z.string().trim().max(n).nullish(); const b = parse(z.object({ primary: z.string().max(60).nullish(), secondary: z.array(z.string().max(60)).max(20).default([]), custom: text(300), notDisclosed: z.boolean().default(false), clientCommunication: text(5000), internalAnalysis: text(5000), competitor: text(200) }), body);
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id, archivedAt: null }), select: { id: true, ref: true, status: true, outcome: true, outcomeReason: true, rfqId: true } }); if (!bid) throw new NotFoundException("Bid not found");
    const kind = outcomeKind(bid.status); if (kind !== "lost" && kind !== "won") throw new ForbiddenException("A reason belongs to a won or lost bid"); const before = (bid.outcome ?? {}) as Partial<Outcome>;
    const r = checkOutcome(kind, { ...before, ...b }); if (!r.ok) throw new ForbiddenException(r.errors[0].message);
    await this.prisma.bid.update({ where: { id }, data: { outcome: r.outcome as object, outcomeReason: r.label } }); await this.audit.log(u, "bid.reason_changed", { entityType: "bid", entityId: id, rfqId: bid.rfqId, before: { reason: bid.outcomeReason }, after: { reason: r.label } }); return { id, reason: r.label, outcome: r.outcome };
  }
  @RequireFeature("bids", "view")
  @Get("bids/:id/reason")
  async reasonOf(@CurrentUser() u: AuthUser, @Param("id") id: string) { const b = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id, archivedAt: null }), select: { id: true, ref: true, title: true, status: true, outcome: true, outcomeReason: true } }); if (!b) throw new NotFoundException("Bid not found"); return { ...b, kind: outcomeKind(b.status) }; }

  @Get("pages/:key")
  async page(@CurrentUser() u: AuthUser, @Param("key") key: string, @Query() query: Record<string, string>) { const p = await this.svc.page(u, key, query); await this.svc.seen(u, key); return p; }
  @Get("pages/:key/export")
  async download(@CurrentUser() u: AuthUser, @Param("key") key: string, @Query() query: Record<string, string>, @Res() res: Response) {
    this.svc.check(u, key); this.export(u); const { format = "xlsx", ...rest } = query; const f = await this.svc.file(u, key, rest, format, await this.company(u)); await this.audit.log(u, "analytics.exported", { entityType: "analytics", entityId: key, details: { format, filters: rest } });
    res.setHeader("Content-Type", f.mime); res.setHeader("Content-Disposition", `attachment; filename="${f.name}"`); return res.send(f.data);
  }
}
