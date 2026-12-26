import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Query } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { LOGO_STATES, logoSite, type LogoState } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { rateLimit } from "../common/ratelimit";
import { CompaniesService } from "../directory/companies.service";
import { isAutomatic, LogosService, stateOf } from "./logos.service";

const CLIENTS = { not: "VENDOR" } as const, VENDORS = { in: ["VENDOR", "BOTH"] } satisfies Prisma.EnumCompanyTypeFilter;
type Side = "clients" | "vendors";
const PAGE = 50;

/** Logos beside names, and what is still missing on one side. */
@Controller("logos")
export class LogosController {
  constructor(private prisma: PrismaService, private audit: AuditService, private logos: LogosService) {}
  private tid(u: AuthUser) { if (!u.tenantId || u.isPlatform) throw new ForbiddenException("Console accounts cannot open client business data"); return u.tenantId; }
  private side(u: AuthUser, s: string, level: "view" | "edit" = "view") { this.tid(u); if (s !== "clients" && s !== "vendors") throw new NotFoundException("Not found"); if (!can(u, s, level)) throw new ForbiddenException(`You do not have permission to ${level === "view" ? "open" : "change"} ${s}`); return s as Side; }

  /**
   * Address of the logo of every company, for people who read these names anyway. The names are only given to people who may
   * open that list; others get the ids, which say nothing by themselves.
   */
  @Get("map")
  async map(@CurrentUser() u: AuthUser): Promise<{ of: Record<string, string>; names: Record<string, string> }> {
    const tenantId = this.tid(u); const c = can(u, "clients") || can(u, "bids") || can(u, "rfqs"), v = can(u, "vendors") || can(u, "procurement"); if (!c && !v) return { of: {}, names: {} };
    const rows = await this.prisma.company.findMany({ where: { tenantId, logoUrl: { startsWith: "/api/public/assets/" }, ...(c && v ? {} : { type: c ? CLIENTS : VENDORS }) }, select: { id: true, name: true, type: true, logoUrl: true } });
    const names = new Map<string, string | null>();
    // Two companies of the same name: neither gets a logo by its name alone
    for (const r of rows) if ((r.type !== "VENDOR" && can(u, "clients")) || (["VENDOR", "BOTH"].includes(r.type) && can(u, "vendors"))) { const k = r.name.trim().toLowerCase(); names.set(k, names.has(k) ? null : r.logoUrl); }
    return { of: Object.fromEntries(rows.map((r) => [r.id, r.logoUrl!])), names: Object.fromEntries([...names].filter((x): x is [string, string] => !!x[1])) };
  }

  @Get(":side")
  async overview(@CurrentUser() u: AuthUser, @Param("side") side: string, @Query("state") state?: string, @Query("page") page?: string) {
    const s = this.side(u, side); const rows = await this.prisma.company.findMany({ where: { tenantId: this.tid(u), archivedAt: null, type: s === "clients" ? CLIENTS : VENDORS }, select: { id: true, code: true, name: true, logoUrl: true, website: true, logo: true }, orderBy: { name: "asc" } });
    const all = rows.map((c) => ({ c, state: stateOf(c.logoUrl, c.logo) })); const counts = Object.fromEntries(Object.keys(LOGO_STATES).map((k) => [k, 0])) as Record<LogoState, number>; for (const x of all) counts[x.state]++;
    const l = all.filter((x) => (state ? x.state === state : !x.c.logoUrl)); const n = Math.max(1, Math.trunc(Number(page)) || 1);
    return { total: all.length, withLogo: counts.FOUND + counts.UPLOADED, counts, canEdit: can(u, s, "edit"), page: n, pageSize: PAGE, matches: l.length, items: l.slice((n - 1) * PAGE, n * PAGE).map(({ c, state: st }) => ({ id: c.id, code: c.code, name: c.name, logoUrl: c.logoUrl, website: c.website, state: st, site: c.logo?.site ?? null, note: c.logo?.note ?? null, checkedAt: c.logo?.checkedAt ?? null })) };
  }

  /** Looks again for every company of one side that has no logo. Removed logos stay removed. */
  @Post(":side/fetch")
  @HttpCode(200)
  async again(@CurrentUser() u: AuthUser, @Param("side") side: string) {
    const s = this.side(u, side, "edit"), tenantId = this.tid(u); rateLimit(`logos:${tenantId}`, 6, 3600_000, "The logos were asked for several times already. Please wait an hour.");
    const r = await this.prisma.companyLogo.updateMany({ where: { tenantId, state: { in: ["NOT_FOUND", "FAILED", "NO_SITE"] }, company: { archivedAt: null, type: s === "clients" ? CLIENTS : VENDORS, OR: [{ logoUrl: null }, { logoUrl: "" }] } }, data: { state: "WAITING", basis: null, attempts: 0, note: null, nextAt: new Date() } });
    await this.audit.log(u, "company.logos_requested", { details: { side: s, companies: r.count } }); return { asked: r.count };
  }
}

@Controller("companies/:id/logo")
export class CompanyLogoController {
  constructor(private prisma: PrismaService, private audit: AuditService, private logos: LogosService, private companies: CompaniesService) {}
  private async find(u: AuthUser, id: string, action: "view" | "edit") {
    const c = await this.prisma.company.findFirst({ where: { id, tenantId: u.tenantId as string }, include: { logo: true } }); if (!c) throw new NotFoundException("Not found");
    this.companies.assertAccess(u, c.type, action); return c;
  }
  private view(c: Awaited<ReturnType<CompanyLogoController["find"]>>) {
    const l = c.logo, state = stateOf(c.logoUrl, l); return { logoUrl: c.logoUrl, state, automatic: isAutomatic(c.logoUrl, l), website: c.website, site: l?.site ?? null, siteFrom: l?.siteFrom ?? null, note: l?.note ?? null, checkedAt: l?.checkedAt ?? null, nextAt: state === "FAILED" ? l?.nextAt ?? null : null, looking: l?.state === "WAITING" || (!l && !c.logoUrl && !c.archivedAt) };
  }

  @Get()
  async one(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.view(await this.find(u, id, "view")); }

  /** "Fetch again". A logo that a person uploaded has to be removed first, so it is never lost by a click. */
  @Post("fetch")
  @HttpCode(200)
  async fetch(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const c = await this.find(u, id, "edit"); if (c.archivedAt) throw new BadRequestException("Restore this company first");
    if (c.logoUrl && !isAutomatic(c.logoUrl, c.logo)) throw new BadRequestException("This logo was uploaded by your team. Remove it first to use the one from the website.");
    rateLimit(`logo:${u.tenantId}`, 60, 600_000, "Many logos were asked for. Please wait a few minutes."); await this.logos.ask(id);
    return this.one(u, id);
  }

  /** The answer to a proposed website: it is this company, or it is not. */
  @Post("site")
  @HttpCode(200)
  async site(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const c = await this.find(u, id, "edit"); const { website } = parse(z.object({ website: z.string().trim().min(4).max(300).nullable() }), body);
    if (website === null) { await this.prisma.companyLogo.updateMany({ where: { companyId: id, state: "SUGGESTED" }, data: { state: "NO_SITE", site: null, siteFrom: null } }); return this.one(u, id); }
    if (logoSite({ name: c.name, website })?.from !== "WEBSITE") throw new BadRequestException("Enter the company's own website");
    await this.prisma.company.update({ where: { id }, data: { website } });
    await this.audit.log(u, "company.updated", { entityType: "company", entityId: id, details: { fields: ["website"] } });
    if (!c.logoUrl || isAutomatic(c.logoUrl, c.logo)) await this.logos.ask(id);
    return this.one(u, id);
  }
}
