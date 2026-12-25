import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Query } from "@nestjs/common";
import { countryByCode } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { peekRef } from "../common/counters";
import { parse, z } from "../common/zod";
import { CompaniesService } from "../directory/companies.service";
import { READ_TEXT, RfqService } from "../ops/rfq.service";
import { SegmentRatesService } from "../ratecards/segment-rates.service";

const person = z.object({ name: z.string().trim().min(1, "Enter the contact person").max(120), designation: z.string().trim().max(120).nullish(), email: z.string().trim().toLowerCase().email("Enter a valid e-mail").nullish().or(z.literal("")), phone: z.string().trim().max(40).nullish() });
const currency = z.string().length(3).toUpperCase();

/** What the bid form needs beside the bid itself: the next number, clients, segments and live prices. */
@Controller("bid-form")
export class BidFormController {
  constructor(private prisma: PrismaService, private audit: AuditService, private companies: CompaniesService, private seg: SegmentRatesService, private rfqs: RfqService) {}

  private async client(u: AuthUser, id: string) {
    const c = await this.prisma.company.findFirst({ where: { id, tenantId: u.tenantId as string, type: { not: "VENDOR" }, archivedAt: null }, include: { contacts: { orderBy: [{ isPrimary: "desc" }, { name: "asc" }] } } });
    if (!c) throw new NotFoundException("Client not found");
    return c;
  }
  private brief(c: Awaited<ReturnType<BidFormController["client"]>>) {
    return { id: c.id, code: c.code, name: c.name, logoUrl: c.logoUrl, country: c.country, currency: c.currency, industry: c.industry, contacts: c.contacts.map((x) => ({ id: x.id, name: x.name, designation: x.designation, email: x.email, phone: x.phone, isPrimary: x.isPrimary })) };
  }

  /** The number the next bid gets. It is taken for good when the bid is saved, so two people never share one. */
  @RequireFeature("bids", "edit")
  @Get("next")
  async next(@CurrentUser() u: AuthUser) {
    return { ref: await peekRef(this.prisma, u.tenantId as string, "bid", "BID") };
  }

  /** Fills the form from a pasted request, a list of specifications or a saved .eml file. */
  @RequireFeature("bids", "edit")
  @HttpCode(200)
  @Post("read")
  read(@CurrentUser() u: AuthUser, @Body() body: unknown) { return this.rfqs.read(u, parse(READ_TEXT, body)); }

  @RequireFeature("clients", "view")
  @Get("clients/:id")
  async oneClient(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.brief(await this.client(u, id)); }

  /** "+" beside the company. Whoever writes bids may add a client here, also when the Clients page is read-only for them. */
  @RequireFeature("bids", "edit")
  @Post("clients")
  async addClient(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.mayAdd(u);
    const b = parse(z.object({ name: z.string().trim().min(2, "Enter the company name").max(200), website: z.string().trim().max(300).nullish(), country: z.string().length(2).toUpperCase().nullish(), industry: z.string().trim().max(120).nullish(), currency: currency.default("USD"), contact: person.nullish(), confirmDuplicate: z.boolean().default(false) }), body);
    const { contact, ...rest } = b;
    const c = await this.companies.create(u, { ...rest, type: "CLIENT", contacts: contact ? [{ ...contact, isPrimary: true, defaultTo: true }] : [] }, undefined, { fromBid: true });
    return this.brief(await this.client(u, c.id));
  }

  @RequireFeature("bids", "edit")
  @Post("clients/:id/contacts")
  async addContact(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.mayAdd(u);
    const b = parse(person, body);
    const c = await this.client(u, id);
    if (b.email && c.contacts.some((x) => x.email?.toLowerCase() === b.email)) throw new BadRequestException(`${b.email} is already a contact of ${c.name}`);
    if (c.contacts.length >= 100) throw new BadRequestException("A company can have at most 100 contacts");
    const made = await this.prisma.contact.create({ data: { ...b, email: b.email || null, companyId: id, tenantId: u.tenantId as string, isPrimary: !c.contacts.length, defaultTo: !c.contacts.length } });
    await this.audit.log(u, "company.contact_added", { entityType: "company", entityId: id, details: { name: b.name } });
    return { contactId: made.id, client: this.brief(await this.client(u, id)) };
  }
  private mayAdd(u: AuthUser) { if (!can(u, "clients", "view")) throw new ForbiddenException("You do not have permission to add clients"); }

  /** Audience segments with a price on the cards this client gets. */
  @RequireFeature("bids", "view")
  @Get("segments")
  async segments(@CurrentUser() u: AuthUser, @Query("clientId") clientId?: string) {
    if (clientId) await this.client(u, clientId);
    return this.seg.choices(u.tenantId as string, clientId || null);
  }

  /** Price and feasibility of every country row while the bid is being written. Nothing is saved. */
  @RequireFeature("bids", "view")
  @HttpCode(200)
  @Post("rates")
  async rates(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const n = z.number().min(0).nullish();
    const b = parse(z.object({ clientId: z.string().uuid().nullish(), currency, component: z.enum(["quantitative", "qualitative"]).default("quantitative"), rows: z.array(z.object({ key: z.string().max(10).optional(), service: z.string().max(110).nullish(), band: n, general: z.boolean().optional(), component: z.enum(["quantitative", "qualitative"]).optional(), country: z.string().length(2).toUpperCase(), segment: z.string().max(220).nullish(), loi: n, ir: n, qty: n, audience: z.string().max(2000).nullish() })).max(500) }), body);
    if (b.clientId) await this.client(u, b.clientId);
    const bad = b.rows.find((r) => !countryByCode(r.country)); if (bad) throw new BadRequestException(`Unknown country code ${bad.country}`);
    const out = await this.seg.quote(u.tenantId as string, b.clientId ?? null, b.currency, b.rows.map((r) => ({ ...r, component: r.component ?? b.component })));
    return can(u, "view_selling") ? out : out.map((r) => ({ ...r, rate: null, problem: r.rate ? "hidden" : r.problem }));
  }
}
