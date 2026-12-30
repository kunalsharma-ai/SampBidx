import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, Put } from "@nestjs/common";
import type { BidRecipient, Prisma } from "@prisma/client";
import { addressesOf, CONTACT_CATEGORY_KEYS, contactCategory, contactWithMail, mailKey, MAX_ON_LINE, RECIPIENT_LINES, suggestRecipients, type BidRecipientEntry, type BidRecipients, type ContactCategory, type RecipientLists, type RecipientSource, type RecipientWarning } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, mayDo, type AuthUser } from "../common/context";
import { bidWhere } from "../common/scope";
import { parse, z } from "../common/zod";
import { OwnershipService } from "../ops/ownership.guard";

type Db = Prisma.TransactionClient | PrismaService;
const text = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
const entry = z.object({ email: z.string().trim().toLowerCase().email("Enter valid e-mail addresses").max(200), name: text(120), designation: text(200), department: text(200), phone: text(40), notes: text(2000), category: z.enum(CONTACT_CATEGORY_KEYS).nullish(), contactId: z.string().uuid().nullish() });
const line = z.array(entry).max(MAX_ON_LINE, `At most ${MAX_ON_LINE} addresses on one line`).default([]);
/** What the bid form and PUT /bids/:id/recipients send. `to[0]` is the main recipient. */
export const RECIPIENTS = z.object({ to: line, cc: line, bcc: line });
export type RecipientsInput = z.infer<typeof RECIPIENTS>;

const toEntry = (r: BidRecipient): BidRecipientEntry => ({ email: r.email, name: r.name, designation: r.designation, department: r.department, phone: r.phone, notes: r.notes, category: r.category as ContactCategory | null, source: r.source as RecipientSource, contactId: r.contactId });
const lists = (rows: BidRecipient[]): RecipientLists => Object.fromEntries(RECIPIENT_LINES.map((l) => [l, rows.filter((r) => r.line === l.toUpperCase()).sort((a, b) => a.position - b.position).map(toEntry)])) as unknown as RecipientLists;

/** The recipients somebody chose for a bid, or null while nobody has. For everything that sends mail about a bid. */
export async function savedRecipients(db: Db, bidId: string): Promise<RecipientLists | null> {
  const rows = await db.bidRecipient.findMany({ where: { bidId } });
  return rows.length ? lists(rows) : null;
}

/** Addresses that must not get a mail about a client by itself: the person is inactive there, opted out, or the address bounced. */
export async function unreachable(db: Db, tenantId: string, clientId: string, emails: string[]): Promise<Map<string, RecipientWarning>> {
  const all = [...new Set(emails.map(mailKey).filter(Boolean))], out = new Map<string, RecipientWarning>(); if (!all.length) return out;
  const [contacts, stopped] = await Promise.all([db.contact.findMany({ where: { tenantId, companyId: clientId } }), db.suppression.findMany({ where: { tenantId, email: { in: all } }, select: { email: true } })]);
  for (const email of all) {
    const c = contactWithMail(contacts, [email]);
    if (stopped.some((x) => x.email === email)) out.set(email, { email, code: "DO_NOT_EMAIL", message: `${email} must not be e-mailed: the person opted out or the address bounced.` });
    else if (c?.status === "INACTIVE") out.set(email, { email, code: "INACTIVE", message: `${c.name} is marked as inactive. Check whether this person still works there.` });
  }
  return out;
}

/** The request says who the contact person of the bid is. When that person changes, the main recipient follows; everybody else stays. */
export async function followContact(db: Db, bidId: string, tenantId: string, clientId: string, person: { contactName: string | null; contactEmail: string | null; contactPhone: string | null }) {
  const saved = await savedRecipients(db, bidId); if (!saved || saved.to[0]?.email === mailKey(person.contactEmail)) return;
  const contacts = await db.contact.findMany({ where: { tenantId, companyId: clientId } }), email = mailKey(person.contactEmail);
  await db.bidRecipient.deleteMany({ where: { bidId, OR: [{ line: "TO", position: 0 }, { email }] } });
  if (email) await db.bidRecipient.create({ data: { tenantId, bidId, line: "TO", position: 0, ...strip(suggestRecipients(contacts, { email, name: person.contactName, phone: person.contactPhone }).to[0]) } });
}
const strip = ({ notes, ...e }: BidRecipientEntry) => ({ ...e, notes: notes ?? null });

/** Who the e-mails of a bid go to. Kept with the bid: the client's directory is only read. */
@Injectable()
export class RecipientsService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  /** Fills in saved contacts from the directory and checks who may write to an address outside it. `before` is what the bid had. */
  async check(u: AuthUser, clientId: string, b: RecipientsInput, before: RecipientLists | null = null, db: Db = this.prisma): Promise<RecipientLists> {
    const contacts = await db.contact.findMany({ where: { tenantId: u.tenantId as string, companyId: clientId } });
    const had = new Set(before ? RECIPIENT_LINES.flatMap((l) => before[l].map((x) => x.email)) : []), seen = new Set<string>(), outside: string[] = [];
    const out = Object.fromEntries(RECIPIENT_LINES.map((l) => [l, b[l].map((x): BidRecipientEntry => {
      if (seen.has(x.email)) throw new BadRequestException(`${x.email} is there twice. Every address can be on one line only.`); seen.add(x.email);
      const c = contactWithMail(contacts, [x.email]);
      if (c) return { email: x.email, name: c.name, designation: c.designation, department: c.department, phone: c.phone, notes: null, category: contactCategory(c), source: "DIRECTORY", contactId: c.id };
      if (!had.has(x.email)) outside.push(x.email);
      return { email: x.email, name: x.name, designation: x.designation, department: x.department, phone: x.phone, notes: x.notes, category: x.category ?? null, source: x.name ? "BID_ONLY" : "TYPED", contactId: null };
    })])) as unknown as RecipientLists;
    if (outside.length && !mayDo(u, "client_contacts", "create") && !can(u, "mailer", "full")) throw new ForbiddenException(`${outside.join(", ")} ${outside.length > 1 ? "are not saved contacts" : "is not a saved contact"} of this client. Choose a saved contact, or ask an administrator for the right to add client contacts.`);
    return out;
  }

  async store(db: Db, u: AuthUser, bidId: string, r: RecipientLists) {
    await db.bidRecipient.deleteMany({ where: { bidId } });
    await db.bidRecipient.createMany({ data: RECIPIENT_LINES.flatMap((l) => r[l].map((x, position) => ({ ...strip(x), tenantId: u.tenantId as string, bidId, line: l.toUpperCase(), position, createdById: u.id }))) });
  }

  async read(u: AuthUser, bidId: string, editable: boolean): Promise<BidRecipients> {
    const b = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: bidId }), include: { client: { include: { contacts: true } }, rfq: { select: { contactName: true, contactEmail: true, contactPhone: true } }, recipients: true } });
    if (!b) throw new NotFoundException("Bid not found");
    const saved = b.recipients.length > 0, r = saved ? lists(b.recipients) : suggestRecipients([...b.client.contacts].sort((x, y) => x.name.localeCompare(y.name)), b.rfq?.contactEmail ? { email: b.rfq.contactEmail, name: b.rfq.contactName, phone: b.rfq.contactPhone } : null);
    const all = RECIPIENT_LINES.flatMap((l) => r[l]), stopped = new Set((await this.prisma.suppression.findMany({ where: { tenantId: b.tenantId, email: { in: all.map((x) => x.email) } }, select: { email: true } })).map((x) => x.email));
    const open = editable || u.level === "super", warnings: RecipientWarning[] = [];
    for (const l of RECIPIENT_LINES) for (const x of l === "bcc" && !open ? [] : r[l]) {
      const c = contactWithMail(b.client.contacts, [x.email]), who = x.name ?? x.email;
      if (c?.status === "INACTIVE") warnings.push({ email: x.email, code: "INACTIVE", message: `${who} is marked as inactive. Check whether this person still works there.` });
      if (stopped.has(x.email)) warnings.push({ email: x.email, code: "DO_NOT_EMAIL", message: `${x.email} must not be e-mailed: the person opted out or the address bounced.` });
      if (!c && x.source === "DIRECTORY") warnings.push({ email: x.email, code: "NOT_IN_DIRECTORY", message: `${x.email} is no longer in the contact directory of this client.` });
    }
    return { bidId, client: { id: b.client.id, name: b.client.name }, saved, editable, to: r.to, cc: r.cc, bcc: open ? r.bcc : [], hiddenBcc: open ? 0 : r.bcc.length, warnings };
  }

  async save(u: AuthUser, bidId: string, body: unknown) {
    const b = parse(RECIPIENTS, body);
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: bidId }), select: { id: true, clientId: true, rfqId: true } });
    if (!bid) throw new NotFoundException("Bid not found");
    const { before, after } = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Bid" WHERE id = ${bidId} FOR UPDATE`;
      const before = await savedRecipients(tx, bidId), after = await this.check(u, bid.clientId, b, before, tx);
      await this.store(tx, u, bidId, after);
      // The main recipient is the person the quotation is addressed to.
      const main = after.to[0];
      if (bid.rfqId && main && (await tx.bid.count({ where: { rfqId: bid.rfqId, archivedAt: null } })) === 1) await tx.rfq.updateMany({ where: { id: bid.rfqId, OR: [{ contactEmail: null }, { contactEmail: { not: main.email } }] }, data: { contactEmail: main.email, contactName: main.name, contactPhone: main.phone } });
      return { before, after };
    });
    // Blind copies are counted, not named: the log is read by more people than the bid.
    const plain = (r: RecipientLists | null) => { if (!r) return null; const a = addressesOf(r); return { to: a.to, cc: a.cc, bcc: a.bcc.length }; };
    await this.audit.log(u, "bid.recipients_changed", { entityType: "bid", entityId: bidId, before: plain(before) ?? undefined, after: plain(after) ?? undefined });
  }
}

/** Writing is also checked by OwnershipGuard, like every change to a bid. */
@Controller("bids")
export class RecipientsController {
  constructor(private recipients: RecipientsService, private own: OwnershipService, private prisma: PrismaService) {}

  private async editable(u: AuthUser, id: string) {
    if (!mayDo(u, "bids", "edit")) return false;
    const b = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id }), select: { rfqId: true, ownerId: true, archivedAt: true } });
    return !!b && !b.archivedAt && this.own.mayWrite(u, b);
  }
  @RequireFeature("bids", "view")
  @Get(":id/recipients")
  async read(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.recipients.read(u, id, await this.editable(u, id)); }

  @RequireFeature("bids", "edit")
  @Put(":id/recipients")
  async save(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { await this.recipients.save(u, id, body); return this.recipients.read(u, id, true); }
}
