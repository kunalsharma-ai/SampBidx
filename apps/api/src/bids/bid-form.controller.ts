import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Put, Query } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { bidWhere } from "../common/scope";
import { contactCategory, countryByCode, readRateKey, specParts } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { peekRef } from "../common/counters";
import { parse, z } from "../common/zod";
import { CompaniesService } from "../directory/companies.service";
import { ContactsService } from "../directory/contacts.service";
import { logoBody, storeLogo } from "../documents/logo";
import { LogosService } from "../logos/logos.service";
import { READ_TEXT, RfqService } from "../ops/rfq.service";
import { CatalogueService } from "../catalogue/catalogue.service";
import { SegmentRatesService } from "../ratecards/segment-rates.service";

const person = z.object({ name: z.string().trim().min(1, "Enter the contact person").max(120), designation: z.string().trim().max(200).nullish(), department: z.string().trim().max(200).nullish(), email: z.string().trim().toLowerCase().email("Enter a valid e-mail").nullish().or(z.literal("")), phone: z.string().trim().max(40).nullish() });
const currency = z.string().length(3).toUpperCase();

const MAX_DRAFTS = 50, MAX_DRAFT = 600_000;
/** What the bid form needs beside the bid itself: the next number, clients, segments and live prices. */
@Controller("bid-form")
export class BidFormController {
  constructor(private prisma: PrismaService, private audit: AuditService, private companies: CompaniesService, private seg: SegmentRatesService, private rfqs: RfqService, private contacts: ContactsService, private logos: LogosService, private cat: CatalogueService) {}

  private async client(u: AuthUser, id: string) {
    const c = await this.prisma.company.findFirst({ where: { id, tenantId: u.tenantId as string, type: { not: "VENDOR" }, archivedAt: null }, include: { contacts: { orderBy: [{ isPrimary: "desc" }, { name: "asc" }] } } });
    if (!c) throw new NotFoundException("Client not found");
    return c;
  }
  private brief(c: Awaited<ReturnType<BidFormController["client"]>>) {
    return { id: c.id, code: c.code, name: c.name, logoUrl: c.logoUrl, country: c.country, currency: c.currency, industry: c.industry, relationshipOwnerId: c.relationshipOwnerId, contacts: c.contacts.map((x) => ({ id: x.id, name: x.name, designation: x.designation, department: x.department, email: x.email, altEmail: x.altEmail, phone: x.phone, category: contactCategory(x), status: x.status, isPrimary: x.isPrimary, defaultTo: x.defaultTo, defaultCc: x.defaultCc })) };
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
    const b = parse(z.object({ name: z.string().trim().min(2, "Enter the company name").max(200), website: z.string().trim().max(300).nullish(), country: z.string().length(2).toUpperCase().nullish(), industry: z.string().trim().max(200).nullish(), entityType: z.string().trim().max(200).nullish(), companySize: z.string().trim().max(200).nullish(), state: z.string().trim().max(200).nullish(), city: z.string().trim().max(200).nullish(), timeZone: z.string().trim().max(200).nullish(), clientCategory: z.string().trim().max(200).nullish(), currency: currency.default("USD"), contact: person.nullish(), confirmDuplicate: z.boolean().default(false) }), body);
    const { contact, ...rest } = b;
    const c = await this.companies.create(u, { ...rest, type: "CLIENT", contacts: contact ? [{ ...contact, isPrimary: true, defaultTo: true }] : [] }, undefined, { fromBid: true });
    return this.brief(await this.client(u, c.id));
  }

  /** "+ Add New Client Contact", saved to the directory of the client. A person for one bid only is sent with the recipients of that bid. */
  @RequireFeature("bids", "edit")
  @Post("clients/:id/contacts")
  async addContact(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    await this.client(u, id);
    const made = await this.contacts.add(u, id, body);
    await this.logos.changed(id);
    return { contactId: made.id, client: this.brief(await this.client(u, id)) };
  }
  /** The client's logo from the bid form. Adding a missing one is part of adding a client; replacing one needs the right to change clients. */
  @RequireFeature("bids", "edit")
  @Put("clients/:id/logo")
  async clientLogo(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.mayAdd(u);
    const c = await this.client(u, id); const { dataBase64 } = parse(logoBody, body);
    if ((c.logoUrl || !dataBase64) && !can(u, "clients", "edit")) throw new ForbiddenException("You do not have permission to change this logo");
    const logoUrl = dataBase64 ? await storeLogo(this.prisma, c.tenantId, u.id, dataBase64) : null;
    await this.prisma.company.update({ where: { id }, data: { logoUrl } });
    await this.logos.byHand(c, logoUrl);
    await this.audit.log(u, logoUrl ? "company.logo_uploaded" : "company.logo_removed", { entityType: "company", entityId: id });
    return { logoUrl };
  }

  /** Unfinished new bids of the person who is signed in, newest first. */
  @RequireFeature("bids", "edit")
  @Get("drafts")
  drafts(@CurrentUser() u: AuthUser) {
    return this.prisma.bidDraft.findMany({ where: this.mine(u), select: { id: true, title: true, client: true, createdAt: true, updatedAt: true }, orderBy: { updatedAt: "desc" }, take: MAX_DRAFTS });
  }
  @RequireFeature("bids", "edit")
  @Get("drafts/:id")
  async draft(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const d = await this.prisma.bidDraft.findFirst({ where: { id, ...this.mine(u) } });
    if (!d) throw new NotFoundException("This draft is no longer there");
    return { id: d.id, data: d.data, updatedAt: d.updatedAt };
  }
  /** Saves what is in the form. The form chooses the id, so that the first save can be repeated without making a second draft. */
  @RequireFeature("bids", "edit")
  @Put("drafts/:id")
  async saveDraft(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ id: z.string().uuid(), title: z.string().trim().max(200).nullish(), client: z.string().trim().max(200).nullish(), data: z.record(z.string(), z.unknown()) }), { ...(body as object), id });
    if (JSON.stringify(b.data).length > MAX_DRAFT) throw new BadRequestException("This draft is too large to be saved");
    const values = { title: b.title || null, client: b.client || null, data: b.data as Prisma.InputJsonObject };
    const own = { id, ...this.mine(u) };
    if (!(await this.prisma.bidDraft.updateMany({ where: own, data: values })).count) {
      if (await this.prisma.bidDraft.count({ where: this.mine(u) }) >= MAX_DRAFTS) throw new BadRequestException(`You can keep at most ${MAX_DRAFTS} drafts. Delete one you no longer need.`);
      // Two saves at the same moment: the second one finds the draft of the first. A draft of somebody else is never touched.
      await this.prisma.bidDraft.create({ data: { ...own, ...values } }).catch(async (e) => { if (e?.code !== "P2002" || !(await this.prisma.bidDraft.updateMany({ where: own, data: values })).count) throw new NotFoundException("This draft is no longer there"); });
    }
    return { savedAt: new Date() };
  }
  @RequireFeature("bids", "edit")
  @Delete("drafts/:id")
  async dropDraft(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    return { deleted: (await this.prisma.bidDraft.deleteMany({ where: { id, ...this.mine(u) } })).count };
  }
  private mine(u: AuthUser) { return { tenantId: u.tenantId as string, userId: u.id }; }
  private mayAdd(u: AuthUser) { if (!can(u, "clients", "view")) throw new ForbiddenException("You do not have permission to add clients"); }

  /** Audience segments with a price on the cards this client gets, and the ones people typed on their last bids. */
  @RequireFeature("bids", "view")
  @Get("segments")
  async segments(@CurrentUser() u: AuthUser, @Query("clientId") clientId?: string) {
    if (clientId) await this.client(u, clientId);
    const priced = await this.seg.choices(u.tenantId as string, clientId || null);
    const used = await this.prisma.bidCountry.findMany({ where: { bid: await bidWhere(this.prisma, u, {}) }, select: { country: true, values: true }, orderBy: { bid: { createdAt: "desc" } }, take: 500 });
    const known = new Set(priced.map((s) => s.label.toLowerCase())); const typed: { label: string; typed: true }[] = [];
    for (const label of used.flatMap((c) => specParts(c.country, c.values as Record<string, unknown>, "mixed").map((p) => String(p.values.segment ?? "").trim()))) if (label && !known.has(label.toLowerCase())) { known.add(label.toLowerCase()); typed.push({ label, typed: true }); }
    return [...priced, ...typed];
  }

  /** Price and feasibility of every country row while the bid is being written. Nothing is saved. */
  @RequireFeature("bids", "view")
  @HttpCode(200)
  @Post("rates")
  async rates(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const n = z.number().min(0).nullish();
    const b = parse(z.object({ clientId: z.string().uuid().nullish(), currency, component: z.enum(["quantitative", "qualitative"]).default("quantitative"), rows: z.array(z.object({ key: z.string().max(10).optional(), service: z.string().max(260).nullish(), unit: z.string().max(40).nullish(), subs: z.array(z.string().max(200)).max(300).optional(), band: n, general: z.boolean().optional(), component: z.enum(["quantitative", "qualitative"]).optional(), country: z.string().length(2).toUpperCase(), segment: z.string().max(220).nullish(), loi: n, ir: n, qty: n, audience: z.string().max(2000).nullish() })).max(500) }), body);
    if (b.clientId) await this.client(u, b.clientId);
    const bad = b.rows.find((r) => !countryByCode(r.country)); if (bad) throw new BadRequestException(`Unknown country code ${bad.country}`);
    if (b.rows.some((r) => readRateKey(r.service))) { const on = new Set((await this.cat.enabled(u.tenantId as string)).map((e) => e.key)); if (b.rows.some((r) => { const k = readRateKey(r.service); return k && !on.has(k.service); })) throw new BadRequestException("This service is not part of your catalogue any more. Choose again."); }
    const out = await this.seg.quote(u.tenantId as string, b.clientId ?? null, b.currency, b.rows.map((r) => ({ ...r, component: r.component ?? b.component })));
    return can(u, "view_selling") ? out : out.map((r) => ({ ...r, rate: null, problem: r.rate ? "hidden" : r.problem }));
  }
}
