import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Put, Req } from "@nestjs/common";
import type { Request } from "express";
import { escapeHtml, mailCode, mailSmall } from "@sampbidx/core";
import { captcha, checkHuman } from "../auth/human-check";
import { SystemMailer } from "../auth/mailer";
import { clientIp } from "../common/context";
import { keyedHash, newToken, numericCode } from "../common/crypto";
import { Public } from "../common/decorators";
import { assertOrganisationOpen } from "../common/organisation";
import { PrismaService } from "../common/prisma.service";
import { rateLimit } from "../common/ratelimit";
import { parse, z } from "../common/zod";
import { lockCompanies, nextCompanyCode } from "../directory/companies.service";
import { hashToken, ProcurementService } from "../procurement/procurement.service";
import { QuotesService } from "./quotes.service";
import { email, person, phone, VendorSideService } from "./vendor-side.service";

const MIN = 60_000, CODE_MINUTES = 10, SESSION_HOURS = 24;
const registerBody = z.object({ ...person, phone, country: z.string().length(2, "Choose the country").toUpperCase(), city: z.string().trim().min(1, "Enter the city").max(120), services: z.array(z.string().trim().min(1).max(120)).max(30).default([]), countriesCovered: z.array(z.string().length(2).toUpperCase()).max(250).default([]), about: z.string().trim().max(2000).default(""), /** People do not see this field; programs fill it in */ fax: z.string().max(200).default(""), took: z.number().default(0), captcha: z.string().max(5000).optional() });
const CLOSED = "This link is not available any more. Ask the company that sent it to you for a new one.";

/** The pages a vendor uses without an account: the shared link with its check of the e-mail address, and the new quotation form. */
@Controller("public")
export class QuotePortalController {
  constructor(private prisma: PrismaService, private quotes: QuotesService, private mailer: SystemMailer, private side: VendorSideService, private links: ProcurementService) {}

  private slow(req: Request, what: string, max: number, minutes = 10) { rateLimit(`quote-${what}:${clientIp(req) ?? "?"}`, max, minutes * MIN, "Too many attempts. Please wait a few minutes and try again."); }

  // ---------------------------------------------------------------- The shared link
  private async link(token: string) {
    const l = await this.prisma.quoteLink.findUnique({ where: { tokenHash: hashToken(String(token)) }, include: { vendorRfq: true } }); const r = l?.vendorRfq;
    if (!l || !r || l.revokedAt || (l.expiresAt && l.expiresAt < new Date()) || r.archivedAt || ["DRAFT", "CANCELLED"].includes(r.status) || (await this.prisma.bid.count({ where: { id: r.bidId, archivedAt: { not: null } } }))) throw new NotFoundException(CLOSED);
    await assertOrganisationOpen(this.prisma, l.tenantId, "vendor_links"); return l;
  }
  /** Before somebody proved an e-mail address the page says who asks and until when. The request itself comes afterwards. */
  @Public()
  @Get("quote/:token")
  async landing(@Req() req: Request, @Param("token") token: string) {
    this.slow(req, "open", 120); const l = await this.link(token); const r = l.vendorRfq;
    const [t] = await Promise.all([this.prisma.tenant.findUniqueOrThrow({ where: { id: l.tenantId }, select: { name: true, branding: true } }), this.prisma.quoteLink.update({ where: { id: l.id }, data: { opens: { increment: 1 }, lastOpenedAt: new Date() } })]); const b = t.branding as { displayName?: string; logoUrl?: string };
    return { organisation: b.displayName || t.name, logoUrl: b.logoUrl ?? null, ref: r.ref, title: r.title, deadline: r.deadline, open: r.status === "SENT" && r.deadline > new Date(), newVendors: l.kind === "PUBLIC", captcha: captcha() };
  }

  /** The answer is the same for every address, so nobody learns who is a vendor. */
  @Public() @HttpCode(200)
  @Post("quote/:token/code")
  async code(@Req() req: Request, @Param("token") token: string, @Body() body: unknown) {
    const b = parse(z.object({ email }), body); this.slow(req, "code", 12); const l = await this.link(token); rateLimit(`quote-code:${l.id}:${b.email}`, 5, 60 * MIN, "Several codes were sent to this address already. Please wait an hour."); rateLimit(`quote-code:${l.id}`, 400, 60 * MIN);
    if (l.vendorRfq.status !== "SENT" && !(await this.prisma.vendorInvite.count({ where: { vendorRfqId: l.vendorRfqId, email: b.email } }))) throw new BadRequestException("This request is closed. New quotations are not possible any more.");
    if (!(await this.mailer.canDeliver(l.tenantId))) throw new BadRequestException("No code can be sent at the moment. Ask the company that sent you this link for a personal link.");
    const code = numericCode(6); const s = await this.prisma.quoteSession.create({ data: { tenantId: l.tenantId, linkId: l.id, email: b.email, codeHash: keyedHash(`quote:${l.id}:${b.email}:${code}`), codeExpires: new Date(Date.now() + CODE_MINUTES * MIN) } });
    await this.prisma.quoteSession.updateMany({ where: { linkId: l.id, email: b.email, verifiedAt: null, id: { not: s.id } }, data: { codeHash: null } }); const org = await this.quotes.org(l.tenantId); const line = `Your code for quotation request ${l.vendorRfq.ref} of ${org}:`;
    const r = await this.mailer.send({ to: b.email, subject: `${code} is your code for ${l.vendorRfq.ref}`, text: `${line} ${code}\n\nIt works for ${CODE_MINUTES} minutes. If you did not ask for it, you can ignore this e-mail.`, html: `<p>${escapeHtml(line)}</p>${mailCode(code)}${mailSmall(`It works for ${CODE_MINUTES} minutes. If you did not ask for it, you can ignore this e-mail.`)}` }, { tenantId: l.tenantId });
    if (!r.ok) throw new BadRequestException("The code could not be sent. Check the address and try again."); return { ok: true, minutes: CODE_MINUTES };
  }

  @Public() @HttpCode(200)
  @Post("quote/:token/verify")
  async verify(@Req() req: Request, @Param("token") token: string, @Body() body: unknown) {
    const b = parse(z.object({ email, code: z.string().trim().regex(/^\d{6}$/, "Enter the 6 digits") }), body); this.slow(req, "verify", 30); const l = await this.link(token); const wrong = () => new BadRequestException({ message: "This code is not right or has expired", fields: [{ path: "code", message: "Not right or expired" }] });
    const s = await this.prisma.quoteSession.findFirst({ where: { linkId: l.id, email: b.email, verifiedAt: null, codeHash: { not: null }, codeExpires: { gt: new Date() } }, orderBy: { createdAt: "desc" } }); if (!s) throw wrong();
    // Counted before the comparison and in one statement, so that parallel guesses share the same five attempts.
    if (!(await this.prisma.quoteSession.updateMany({ where: { id: s.id, attempts: { lt: 5 } }, data: { attempts: { increment: 1 } } })).count || s.codeHash !== keyedHash(`quote:${l.id}:${b.email}:${b.code}`)) throw wrong();
    const session = `vs_${newToken()}`; const done = await this.prisma.quoteSession.updateMany({ where: { id: s.id, verifiedAt: null }, data: { verifiedAt: new Date(), codeHash: null, tokenHash: hashToken(session), expiresAt: new Date(Date.now() + SESSION_HOURS * 60 * MIN) } }); if (!done.count) throw wrong();
    const got = await this.whose(l, b.email); if (got) await this.prisma.quoteSession.update({ where: { id: s.id }, data: { inviteId: got } });
    if (!got && (l.kind !== "PUBLIC" || l.vendorRfq.status !== "SENT" || l.vendorRfq.deadline < new Date())) throw new ForbiddenException("This e-mail address is not on the list for this request. Use the address the invitation was sent to, or contact the company that sent it.");
    return { session, known: !!got, hours: SESSION_HOURS };
  }

  /** The invitation of a known vendor. A vendor from the directory who was not invited by name joins when the request is open to others. */
  private async whose(l: { id: string; tenantId: string; kind: string; maxVendors: number | null; vendorRfqId: string; vendorRfq: { status: string; deadline: Date } }, mail: string): Promise<string | null> {
    const invites = await this.prisma.vendorInvite.findMany({ where: { vendorRfqId: l.vendorRfqId } }); const found = await this.prisma.company.findMany({ where: { tenantId: l.tenantId, type: { in: ["VENDOR", "BOTH"] }, archivedAt: null, contacts: { some: { status: "ACTIVE", email: { equals: mail, mode: "insensitive" } } } }, include: { contacts: { where: { email: { equals: mail, mode: "insensitive" } }, take: 1 } }, orderBy: { createdAt: "asc" } });
    const inv = invites.find((i) => i.email.toLowerCase() === mail) ?? invites.find((i) => found.some((c) => c.id === i.vendorId)); const refused = () => new ForbiddenException("You cannot take part in this request. Please contact the company that sent you the link.");
    if (inv) { if (inv.cancelledAt || (await this.prisma.company.count({ where: { id: inv.vendorId, vendorStatus: "INACTIVE" } }))) throw refused(); return inv.id; }
    if (!found.length) return null; const v = found.find((c) => c.vendorStatus !== "INACTIVE"); if (!v) throw refused(); if (l.kind !== "PUBLIC" || l.vendorRfq.status !== "SENT" || l.vendorRfq.deadline < new Date()) return null; await this.room(l);
    const tok = this.links.mintToken(); await this.prisma.vendorInvite.createMany({ data: [{ tenantId: l.tenantId, vendorRfqId: l.vendorRfqId, vendorId: v.id, email: mail, contactName: v.contacts[0]?.name ?? null, tokenHash: tok.tokenHash, tokenEnc: tok.tokenEnc, countries: [], channel: "PORTAL", origin: "LINK" }], skipDuplicates: true });
    const made = await this.prisma.vendorInvite.findUniqueOrThrow({ where: { vendorRfqId_vendorId: { vendorRfqId: l.vendorRfqId, vendorId: v.id } }, include: { vendorRfq: true } }); await this.quotes.event(made, "JOINED", { byVendor: true, key: `join:${made.id}` }); await this.quotes.tellBuyer(made, `${v.name} joined through the shared link`); return made.id;
  }

  /** A public link takes a limited number of companies, so that nobody can flood a request. */
  private async room(l: { vendorRfqId: string; maxVendors: number | null }, tx: Pick<PrismaService, "vendorInvite"> = this.prisma) { if (l.maxVendors !== null && (await tx.vendorInvite.count({ where: { vendorRfqId: l.vendorRfqId, origin: { in: ["LINK", "REGISTERED"] } } })) >= l.maxVendors) throw new BadRequestException("This request has as many vendors as it can take. Please contact the company that shared it."); }

  /** A company that is not in the directory. Its record waits for approval; it can already read the request and send a quotation. */
  @Public()
  @Post("quote-session/:session/register")
  async register(@Req() req: Request, @Param("session") session: string, @Body() body: unknown) {
    this.slow(req, "register", 10); const b = parse(registerBody, body); if (b.fax || b.took < 1500) throw new BadRequestException("That was very quick. Please check your details and send them again."); await checkHuman(b.captcha); const s = await this.prisma.quoteSession.findUnique({ where: { tokenHash: hashToken(String(session)) }, include: { link: { include: { vendorRfq: true } } } }); const r = s?.link.vendorRfq;
    if (!s || !r || !s.verifiedAt || !s.expiresAt || s.expiresAt < new Date() || s.link.revokedAt || (s.link.expiresAt && s.link.expiresAt < new Date())) throw new NotFoundException("Your session has ended. Open the link again and confirm your e-mail address."); await assertOrganisationOpen(this.prisma, s.tenantId, "vendor_links");
    if (s.link.kind !== "PUBLIC" || r.status !== "SENT" || r.archivedAt || r.deadline < new Date()) throw new BadRequestException("New companies cannot join this request any more");
    const made = await this.prisma.$transaction(async (tx) => {
      await lockCompanies(tx, s.tenantId); const now = await tx.quoteSession.findUniqueOrThrow({ where: { id: s.id } }); if (now.inviteId) return null; const twice = await tx.vendorInvite.findFirst({ where: { vendorRfqId: r.id, email: s.email }, select: { id: true } }); if (twice) { await tx.quoteSession.update({ where: { id: s.id }, data: { inviteId: twice.id } }); return null; }
      await this.room(s.link, tx as unknown as PrismaService);
      const v = await tx.company.create({ data: { tenantId: s.tenantId, code: await nextCompanyCode(tx, s.tenantId, "VENDOR"), type: "VENDOR", name: b.company, website: b.website || null, country: b.country, city: b.city, services: b.services, countriesCovered: b.countriesCovered, vendorStatus: "PENDING", sources: ["LINK"], notes: b.about || null, contacts: { create: [{ tenantId: s.tenantId, name: b.contact, email: s.email, phone: b.phone, designation: b.designation || null, isPrimary: true }] } } });
      const tok = this.links.mintToken(); const { about: _a, services: _s, countriesCovered: _c, fax: _f, took: _t, captcha: _h, ...info } = b; const i = await tx.vendorInvite.create({ data: { tenantId: s.tenantId, vendorRfqId: r.id, vendorId: v.id, email: s.email, contactName: b.contact, tokenHash: tok.tokenHash, tokenEnc: tok.tokenEnc, countries: [], channel: "PORTAL", origin: "REGISTERED", confirmedAt: new Date(), confirmedInfo: { ...info, email: s.email } } });
      await tx.quoteSession.update({ where: { id: s.id }, data: { inviteId: i.id } }); await tx.vendorActivity.create({ data: { tenantId: s.tenantId, vendorId: v.id, kind: "REGISTERED", text: `Registered through ${r.ref}`, bidId: r.bidId, inviteId: i.id } }); return { ...i, vendorRfq: r };
    }, { timeout: 15_000 });
    if (made) { await this.quotes.event(made, "REGISTERED", { byVendor: true, details: { company: b.company } }); await this.quotes.tellBuyer(made, `new vendor ${b.company} registered and waits for approval`); } return { ok: true };
  }

  // ---------------------------------------------------------------- The form, for personal links and sessions alike
  private async open(req: Request, token: string) { this.slow(req, "form", 600); return this.quotes.byToken(token); }
  @Public() @HttpCode(200)
  @Post("vendor/:token/seen")
  async seen(@Req() req: Request, @Param("token") token: string) { return this.side.seen(await this.open(req, token)); }
  @Public() @HttpCode(200)
  @Post("vendor/:token/confirm")
  async confirm(@Req() req: Request, @Param("token") token: string, @Body() body: unknown) { return this.side.confirm(await this.open(req, token), body); }
  @Public()
  @Put("vendor/:token/draft")
  async draft(@Req() req: Request, @Param("token") token: string, @Body() body: unknown) { return this.side.draft(await this.open(req, token), body); }
  @Public()
  @Post("vendor/:token/submit")
  async submit(@Req() req: Request, @Param("token") token: string, @Body() body: unknown) { this.slow(req, "submit", 40); return this.side.submit(await this.open(req, token), body); }
  @Public() @HttpCode(200)
  @Post("vendor/:token/ask-revision")
  async askRevision(@Req() req: Request, @Param("token") token: string, @Body() body: unknown) { return this.side.askRevision(await this.open(req, token), body); }
}
