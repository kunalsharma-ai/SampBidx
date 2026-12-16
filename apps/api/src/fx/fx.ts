import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Injectable, Logger, NotFoundException, Param, Post, Put } from "@nestjs/common";
import { rebaseEcb, type FxTable } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, SuperOnly } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";

/** Public daily reference rates of the European Central Bank (no key needed). Overridable for tests only. */
const ECB_URL = () => process.env.ECB_RATES_URL || "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";

/**
 * Exchange rates per organisation. Rates are entered by a Super Workspace administrator or imported from the
 * ECB daily file on request. Nothing is converted without a stored rate: missing currencies are reported, not guessed.
 */
@Injectable()
export class FxService {
  private log = new Logger("FX");
  constructor(private prisma: PrismaService) {}

  async base(tenantId: string) {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
    return ((t.settings as { defaultCurrency?: string } | null)?.defaultCurrency ?? "USD").toUpperCase();
  }

  /** Latest rate per currency on or before `at` (default today), in the organisation's reporting currency. */
  async table(tenantId: string, at = new Date()): Promise<FxTable> {
    const base = await this.base(tenantId);
    const rows = await this.prisma.exchangeRate.findMany({ where: { tenantId, base, effectiveDate: { lte: at } }, orderBy: [{ currency: "asc" }, { effectiveDate: "desc" }, { createdAt: "desc" }] });
    const rates: FxTable["rates"] = {};
    for (const r of rows) if (!rates[r.currency]) rates[r.currency] = { currency: r.currency, rate: r.rate.toString(), effectiveDate: r.effectiveDate.toISOString().slice(0, 10), source: r.source };
    return { base, rates };
  }

  async importEcb(tenantId: string, userId: string | null) {
    const base = await this.base(tenantId);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15_000);
    let xml: string;
    try {
      const res = await fetch(ECB_URL(), { signal: ctrl.signal, headers: { Accept: "application/xml" } });
      if (!res.ok) throw new Error(`The ECB answered HTTP ${res.status}`);
      xml = (await res.text()).slice(0, 200_000);
    } catch (e) {
      throw new BadRequestException(`Could not read the ECB rates: ${(e as Error).name === "AbortError" ? "no answer in 15 seconds" : (e as Error).message}`);
    } finally { clearTimeout(timer); }
    let parsed: ReturnType<typeof rebaseEcb>;
    try { parsed = rebaseEcb(xml, base); } catch (e) { throw new BadRequestException((e as Error).message); }
    const effectiveDate = new Date(`${parsed.date}T00:00:00Z`);
    let saved = 0;
    for (const [currency, rate] of Object.entries(parsed.rates)) {
      await this.prisma.exchangeRate.upsert({
        where: { tenantId_base_currency_effectiveDate: { tenantId, base, currency, effectiveDate } },
        create: { tenantId, base, currency, rate, effectiveDate, source: "ECB", createdById: userId },
        update: { rate, source: "ECB", createdById: userId },
      });
      saved++;
    }
    this.log.log(`Imported ${saved} ECB rates for ${tenantId} (${parsed.date})`);
    return { date: parsed.date, base, saved };
  }
}

const CUR = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Use a three-letter currency code");

@Controller("fx")
export class FxController {
  constructor(private prisma: PrismaService, private fx: FxService, private audit: AuditService) {}

  private tid(u: AuthUser) { if (!u.tenantId) throw new ForbiddenException("Exchange rates belong to a client organisation"); return u.tenantId; }

  /** Current table plus recent history. Rates are not sensitive, so every signed-in person of the organisation can read them. */
  @Get("rates")
  async list(@CurrentUser() u: AuthUser) {
    const tenantId = this.tid(u);
    const table = await this.fx.table(tenantId);
    const history = await this.prisma.exchangeRate.findMany({ where: { tenantId, base: table.base }, orderBy: [{ effectiveDate: "desc" }, { currency: "asc" }], take: 300 });
    return { ...table, history: history.map((h) => ({ id: h.id, currency: h.currency, rate: h.rate.toString(), effectiveDate: h.effectiveDate.toISOString().slice(0, 10), source: h.source })), canEdit: u.level === "super", ecbUrl: ECB_URL() };
  }

  @SuperOnly()
  @Put("rates")
  async set(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const tenantId = this.tid(u);
    const b = parse(z.object({ currency: CUR, rate: z.string().trim().regex(/^\d{1,12}(\.\d{1,10})?$/, "Enter a positive number"), effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD") }), body);
    const base = await this.fx.base(tenantId);
    if (b.currency === base) throw new BadRequestException(`${base} is your reporting currency; its rate is always 1`);
    if (Number(b.rate) <= 0) throw new BadRequestException("The rate must be more than zero");
    const effectiveDate = new Date(`${b.effectiveDate}T00:00:00Z`);
    if (isNaN(+effectiveDate)) throw new BadRequestException("Enter a valid date");
    const r = await this.prisma.exchangeRate.upsert({
      where: { tenantId_base_currency_effectiveDate: { tenantId, base, currency: b.currency, effectiveDate } },
      create: { tenantId, base, currency: b.currency, rate: b.rate, effectiveDate, source: "MANUAL", createdById: u.id },
      update: { rate: b.rate, source: "MANUAL", createdById: u.id },
    });
    await this.audit.log(u, "fx.rate_set", { entityType: "ExchangeRate", entityId: r.id, details: { base, currency: b.currency, rate: b.rate, effectiveDate: b.effectiveDate } });
    return { id: r.id };
  }

  @SuperOnly()
  @Delete("rates/:id")
  async remove(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const tenantId = this.tid(u);
    const r = await this.prisma.exchangeRate.findFirst({ where: { id, tenantId } });
    if (!r) throw new NotFoundException("Rate not found");
    await this.prisma.exchangeRate.delete({ where: { id } });
    await this.audit.log(u, "fx.rate_deleted", { entityType: "ExchangeRate", entityId: id, details: { currency: r.currency, effectiveDate: r.effectiveDate.toISOString().slice(0, 10) } });
    return { ok: true };
  }

  @SuperOnly()
  @Post("import-ecb")
  async ecb(@CurrentUser() u: AuthUser) {
    const r = await this.fx.importEcb(this.tid(u), u.id);
    await this.audit.log(u, "fx.ecb_imported", { entityType: "ExchangeRate", details: r });
    return r;
  }
}
