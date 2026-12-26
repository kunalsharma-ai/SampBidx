import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { Contact, Prisma } from "@prisma/client";
import { CONTACT_CATEGORY_KEYS, CONTACT_FIELD_LABELS, contactCategory, contactMarks, contactWithMail, mailKey, MAX_CONTACTS, type ContactCategory } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { can, mayDo, type AuthUser } from "../common/context";
import { bidWhere, rfqWhere } from "../common/scope";
import { parse, parseChanges, z } from "../common/zod";
import { lockCompanies, type contactSchema } from "./companies.service";

type Tx = Prisma.TransactionClient;
type Action = "create" | "edit" | "manage" | "delete";
type ContactInput = z.infer<typeof contactSchema>;
export interface Change { field: string; from: unknown; to: unknown }

const line = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
const mail = z.string().trim().toLowerCase().email("Enter a valid e-mail").nullish().or(z.literal("")).transform((v) => v || null);
/** A person at a client, as entered in the directory and on the bid form. */
export const personSchema = z.object({
  name: z.string().trim().min(1, "Enter the contact person").max(120), designation: line(200), department: line(200), email: mail, altEmail: mail, phone: line(40), altPhone: line(40), whatsapp: line(40), location: line(200), notes: line(2000),
  category: z.enum(CONTACT_CATEGORY_KEYS).default("CONTACT"),
});
const FIELDS = ["name", "designation", "department", "email", "altEmail", "phone", "altPhone", "whatsapp", "location", "notes"] as const;
const REFUSED: Record<Action, string> = { create: "You do not have permission to add client contacts", edit: "You do not have permission to change client contacts", manage: "You do not have permission to choose primary and CC contacts", delete: "You do not have permission to deactivate or remove client contacts" };
const plain = (v: unknown) => (v === undefined || v === "" ? null : v);

/** Every change to the people of a client goes through here: rights, one address once per client, one default primary contact, and the history. */
@Injectable()
export class ContactsService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  /** People at vendors follow the access to Vendors, as before. */
  private free(u: AuthUser, type: string) { return type === "VENDOR" || (type === "BOTH" && can(u, "vendors", "edit")); }
  need(u: AuthUser, type: string, a: Action) { if (!this.free(u, type) && !mayDo(u, "client_contacts", a)) throw new ForbiddenException(REFUSED[a]); }
  mayRead(u: AuthUser, type: string) { return can(u, "client_contacts") || (type === "VENDOR" ? true : type === "BOTH" && can(u, "vendors")); }

  async client(u: AuthUser, id: string, db: Tx | PrismaService = this.prisma) {
    const c = await db.company.findFirst({ where: { id, tenantId: u.tenantId as string, type: { not: "VENDOR" } }, include: { contacts: { orderBy: [{ isPrimary: "desc" }, { name: "asc" }] } } });
    if (!c) throw new NotFoundException("Client not found");
    return c;
  }
  private person(list: Contact[], id: string) { const c = list.find((x) => x.id === id); if (!c) throw new NotFoundException("This contact is no longer there"); return c; }

  /** Refuses a second entry for the same address and names the one that is there, so that the screen can offer it. */
  private assertNew(list: Contact[], p: { email?: string | null; altEmail?: string | null }, company: string, exceptId?: string) {
    if (p.altEmail && mailKey(p.altEmail) === mailKey(p.email)) throw new BadRequestException({ message: "The alternative e-mail is the same as the official one", fields: [{ path: "altEmail", message: "The same address" }] });
    const twin = contactWithMail(list, [p.email, p.altEmail], exceptId);
    if (twin) throw new BadRequestException({ message: `${twin.email && [p.email, p.altEmail].some((m) => mailKey(m) === mailKey(twin.email)) ? twin.email : twin.altEmail} is already a contact of ${company}: ${twin.name}${twin.status === "INACTIVE" ? " (inactive)" : ""}`, existing: { id: twin.id, name: twin.name, email: twin.email, status: twin.status } });
  }

  private note(tx: Tx, u: { id: string } | null, c: Pick<Contact, "id" | "tenantId" | "companyId" | "name">, action: string, changes: Change[] = [], reason?: string | null) {
    return tx.contactChange.create({ data: { tenantId: c.tenantId, companyId: c.companyId, contactId: c.id, name: c.name, action, changes: changes as unknown as Prisma.InputJsonValue, reason: reason || null, byId: u?.id ?? null } });
  }
  private diff(old: Contact, next: Partial<Contact>): Change[] {
    return Object.keys(CONTACT_FIELD_LABELS).filter((k) => k in next && plain(old[k as keyof Contact]) !== plain(next[k as keyof Contact])).map((k) => ({ field: k, from: plain(old[k as keyof Contact]), to: plain(next[k as keyof Contact]) }));
  }

  /** Makes one person the default primary contact. The former one stays a primary contact, but is no longer written to by default. */
  private async lead(tx: Tx, u: AuthUser, list: Contact[], id: string) {
    const c = this.person(list, id); if (c.isPrimary) return;
    for (const old of list.filter((x) => x.isPrimary && x.id !== id)) {
      await tx.contact.update({ where: { id: old.id }, data: { category: "PRIMARY", isPrimary: false, defaultTo: false } });
      await this.note(tx, u, old, "PRIMARY", [{ field: "isPrimary", from: true, to: false }]);
    }
    await tx.contact.update({ where: { id }, data: contactMarks("PRIMARY", true) });
    await this.note(tx, u, c, "PRIMARY", [{ field: "isPrimary", from: false, to: true }]);
  }

  async add(u: AuthUser, companyId: string, body: unknown): Promise<Contact> {
    const b = parse(personSchema, body);
    const made = await this.prisma.$transaction(async (tx) => {
      await lockCompanies(tx, u.tenantId as string);
      const c = await this.client(u, companyId, tx); this.need(u, c.type, "create");
      if (c.archivedAt) throw new ConflictException("This client is in the archive. Restore it first.");
      this.assertNew(c.contacts, b, c.name);
      const active = c.contacts.filter((x) => x.status === "ACTIVE");
      if (active.length >= MAX_CONTACTS) throw new BadRequestException(`A client can have at most ${MAX_CONTACTS} active contacts`);
      // The first person is the primary contact. After that, choosing primary and CC contacts is a right of its own.
      const first = !active.some((x) => x.isPrimary);
      if (!first && ["PRIMARY", "CC"].includes(b.category)) this.need(u, c.type, "manage");
      const x = await tx.contact.create({ data: { ...b, ...contactMarks(b.category, first && b.category !== "CC"), companyId, tenantId: c.tenantId, createdById: u.id } });
      await this.note(tx, u, x, "ADDED");
      return x;
    });
    await this.audit.log(u, "company.contact_added", { entityType: "company", entityId: companyId, details: { name: made.name } });
    return made;
  }

  async change(u: AuthUser, companyId: string, id: string, body: unknown): Promise<Contact> {
    const b = parseChanges(personSchema.partial(), body);
    const done = await this.prisma.$transaction(async (tx) => {
      await lockCompanies(tx, u.tenantId as string);
      const c = await this.client(u, companyId, tx), old = this.person(c.contacts, id);
      const { category, ...fields } = b; const now = contactCategory(old), moved = category && category !== now ? category : null;
      const changes = this.diff(old, fields as Partial<Contact>);
      if (changes.length) this.need(u, c.type, "edit");
      if (moved) { this.need(u, c.type, "manage"); if (old.isPrimary) throw new BadRequestException("Choose another default primary contact first"); if (old.status === "INACTIVE") throw new BadRequestException("Reactivate this person first"); changes.push({ field: "category", from: now, to: moved }); }
      if (!changes.length) return old;
      if (changes.some((x) => ["email", "altEmail"].includes(x.field))) this.assertNew(c.contacts, { email: b.email !== undefined ? b.email : old.email, altEmail: b.altEmail !== undefined ? b.altEmail : old.altEmail }, c.name, id);
      const x = await tx.contact.update({ where: { id }, data: { ...(fields as Prisma.ContactUpdateInput), ...(moved ? contactMarks(moved, false) : {}) } });
      await this.note(tx, u, x, "UPDATED", changes);
      return x;
    });
    await this.audit.log(u, "company.contact_changed", { entityType: "company", entityId: companyId, details: { name: done.name, fields: Object.keys(b) } });
    return done;
  }

  async makePrimary(u: AuthUser, companyId: string, id: string) {
    const name = await this.prisma.$transaction(async (tx) => {
      await lockCompanies(tx, u.tenantId as string);
      const c = await this.client(u, companyId, tx); this.need(u, c.type, "manage"); const p = this.person(c.contacts, id);
      if (p.status === "INACTIVE") throw new BadRequestException("Reactivate this person first");
      await this.lead(tx, u, c.contacts, id); return p.name;
    });
    await this.audit.log(u, "company.contact_primary", { entityType: "company", entityId: companyId, details: { name } });
  }

  /** Inactive people keep their place in every history. Nothing chooses them by itself any more. */
  async setActive(u: AuthUser, companyId: string, id: string, b: { active: boolean; reason?: string | null; newPrimaryId?: string | null }) {
    const name = await this.prisma.$transaction(async (tx) => {
      await lockCompanies(tx, u.tenantId as string);
      const c = await this.client(u, companyId, tx); this.need(u, c.type, "delete"); const p = this.person(c.contacts, id);
      if ((p.status === "ACTIVE") === b.active) return p.name;
      const others = c.contacts.filter((x) => x.status === "ACTIVE" && x.id !== id);
      if (b.active) {
        if (others.length >= MAX_CONTACTS) throw new BadRequestException(`A client can have at most ${MAX_CONTACTS} active contacts`);
        const kind = contactCategory(p);
        await tx.contact.update({ where: { id }, data: { status: "ACTIVE", inactiveAt: null, inactiveReason: null, ...contactMarks(kind, !others.some((x) => x.isPrimary)) } });
        await this.note(tx, u, p, "REACTIVATED", [{ field: "status", from: "INACTIVE", to: "ACTIVE" }]);
        return p.name;
      }
      if (p.isPrimary && others.length) {
        const next = b.newPrimaryId ? others.find((x) => x.id === b.newPrimaryId) : undefined;
        if (!next) throw new BadRequestException({ message: "Choose who becomes the default primary contact", fields: [{ path: "newPrimaryId", message: "Choose a person" }], choosePrimary: true });
        await this.lead(tx, u, c.contacts, next.id);
      }
      await tx.contact.update({ where: { id }, data: { status: "INACTIVE", inactiveAt: new Date(), inactiveReason: b.reason || null, category: contactCategory(p), isPrimary: false, defaultTo: false, defaultCc: false } });
      await this.note(tx, u, p, "DEACTIVATED", [{ field: "status", from: "ACTIVE", to: "INACTIVE" }], b.reason);
      return p.name;
    });
    await this.audit.log(u, b.active ? "company.contact_reactivated" : "company.contact_deactivated", { entityType: "company", entityId: companyId, details: { name, reason: b.reason ?? undefined } });
  }

  /** Bids or e-mails that name this person. */
  private async used(tx: Tx, tenantId: string, companyId: string, c: Contact) {
    const mails = [c.email, c.altEmail].map(mailKey).filter(Boolean);
    if (await tx.bidRecipient.findFirst({ where: { tenantId, OR: [{ contactId: c.id }, ...(mails.length ? [{ email: { in: mails }, bid: { clientId: companyId } }] : [])] }, select: { id: true } })) return true;
    if (!mails.length) return false;
    return !!(await tx.rfq.findFirst({ where: { tenantId, clientId: companyId, contactEmail: { in: mails, mode: "insensitive" } }, select: { id: true } })) || !!(await tx.emailLog.findFirst({ where: { tenantId, OR: [{ to: { hasSome: mails } }, { cc: { hasSome: mails } }, { bcc: { hasSome: mails } }] }, select: { id: true } }));
  }

  /** Only somebody who was entered by mistake can be removed. Everybody else is deactivated. */
  async remove(u: AuthUser, companyId: string, id: string) {
    const name = await this.prisma.$transaction(async (tx) => {
      await lockCompanies(tx, u.tenantId as string);
      const c = await this.client(u, companyId, tx); this.need(u, c.type, "delete"); const p = this.person(c.contacts, id);
      if (await this.used(tx, c.tenantId, companyId, p)) throw new ConflictException(`${p.name} is part of bids or e-mails. Deactivate this contact instead, so that the history stays complete.`);
      if (p.isPrimary && c.contacts.some((x) => x.id !== id && x.status === "ACTIVE")) throw new BadRequestException("Choose another default primary contact first");
      await tx.contact.delete({ where: { id } }); await tx.customValue.deleteMany({ where: { tenantId: c.tenantId, recordId: id } }); await this.note(tx, u, p, "REMOVED"); return p.name;
    });
    await this.audit.log(u, "company.contact_removed", { entityType: "company", entityId: companyId, details: { name } });
  }

  /**
   * The contact list of the client and vendor forms. Works out what was added, changed and taken off, and checks the right for each.
   * Somebody taken off who is part of bids or e-mails becomes inactive instead of being deleted.
   */
  async sync(tx: Tx, u: AuthUser, company: { id: string; type: string; name: string; tenantId: string }, list: ContactInput[], removedIds?: string[]) {
    await lockCompanies(tx, company.tenantId);
    if (list.filter((c) => c.isPrimary).length > 1) throw new BadRequestException("Only one contact can be primary");
    const before = await tx.contact.findMany({ where: { companyId: company.id } }), byId = new Map(before.map((c) => [c.id, c])), vendor = company.type === "VENDOR";
    const keep = new Set(list.map((c) => c.id).filter(Boolean)), gone = before.filter((c) => !keep.has(c.id) && (removedIds ? removedIds.includes(c.id) : true));
    if (gone.length) this.need(u, company.type, "delete");
    for (const c of gone) {
      if (!vendor && (await this.used(tx, company.tenantId, company.id, c))) {
        if (c.status !== "INACTIVE") { await tx.contact.update({ where: { id: c.id }, data: { status: "INACTIVE", inactiveAt: new Date(), category: contactCategory(c), isPrimary: false, defaultTo: false, defaultCc: false } }); await this.note(tx, u, c, "DEACTIVATED", [{ field: "status", from: "ACTIVE", to: "INACTIVE" }], "Taken off in the client form"); }
      } else { await tx.contact.delete({ where: { id: c.id } }); await tx.customValue.deleteMany({ where: { tenantId: company.tenantId, recordId: c.id } }); if (!vendor) await this.note(tx, u, c, "REMOVED"); }
    }
    for (const { id, ...x } of list) {
      const old = id ? byId.get(id) : undefined; if (id && !old) continue;
      const sent = Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) as Partial<ContactInput>;
      const data = { ...sent, email: x.email || null, ...(sent.altEmail !== undefined ? { altEmail: x.altEmail || null } : {}) } as Partial<Contact>;
      if (vendor) { if (old) await tx.contact.update({ where: { id: old.id }, data }); else await tx.contact.create({ data: { ...data, name: x.name, companyId: company.id, tenantId: company.tenantId, createdById: u.id } }); continue; }
      const now = await tx.contact.findMany({ where: { companyId: company.id } });
      // Older screens send the marks, newer ones the category. The marks are written from the category in both cases.
      const inactive = old?.status === "INACTIVE", main = x.isPrimary && !inactive, kind = main ? "PRIMARY" : x.category ?? (old && x.defaultCc === old.defaultCc ? contactCategory({ ...old, isPrimary: false }) : contactCategory({ defaultCc: x.defaultCc }));
      const marks = inactive ? {} : { ...contactMarks(kind as ContactCategory, main), ...(old && !old.isPrimary && !main && old.defaultTo ? { defaultTo: old.defaultTo } : {}) };
      const next = { ...data, ...marks }; if (inactive) for (const k of ["isPrimary", "defaultTo", "defaultCc", "category"] as const) delete next[k];
      if (!old) {
        this.need(u, company.type, "create"); this.assertNew(now, x, company.name);
        if (now.some((c) => c.isPrimary) && (main || kind === "CC" || kind === "PRIMARY")) this.need(u, company.type, "manage");
        if (now.filter((c) => c.status === "ACTIVE").length >= MAX_CONTACTS) throw new BadRequestException(`A client can have at most ${MAX_CONTACTS} active contacts`);
        await this.note(tx, u, await tx.contact.create({ data: { ...next, name: x.name, companyId: company.id, tenantId: company.tenantId, createdById: u.id } }), "ADDED"); continue;
      }
      const changes = this.diff({ ...old, category: contactCategory(old) }, next); if (!changes.length) continue;
      const kinds = changes.filter((c) => ["category", "isPrimary"].includes(c.field));
      if (kinds.length) this.need(u, company.type, "manage"); if (kinds.length < changes.length) this.need(u, company.type, "edit");
      if (changes.some((c) => ["email", "altEmail"].includes(c.field))) this.assertNew(now, { email: next.email, altEmail: next.altEmail === undefined ? old.altEmail : next.altEmail }, company.name, old.id);
      await tx.contact.update({ where: { id: old.id }, data: next }); await this.note(tx, u, { ...old, name: x.name }, "UPDATED", changes);
    }
    // A client with active people always has a default primary contact.
    if (!vendor) { const active = await tx.contact.findMany({ where: { companyId: company.id, status: "ACTIVE" }, orderBy: { createdAt: "asc" } }); const next = active.find((c) => c.category === "PRIMARY") ?? active[0]; if (next && !active.some((c) => c.isPrimary)) await this.lead(tx, u, active, next.id); }
  }

  // ------------------------------------------------------------------ reading

  /** E-mails to people of this client that the reader may know about: their own, and those of the bids they can open. */
  private async letters(u: AuthUser, companyId: string, mails: string[], take: number) {
    if (!mails.length) return [];
    const bids = await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u, { clientId: companyId }), select: { id: true, ref: true, title: true } }), ids = bids.map((b) => b.id), known = new Map(bids.map((b) => [b.id, b]));
    const rows = await this.prisma.emailLog.findMany({
      where: { tenantId: u.tenantId as string, kind: { not: "ACCOUNT" }, status: { notIn: ["DRAFT", "CANCELLED"] }, AND: [{ OR: [{ to: { hasSome: mails } }, { cc: { hasSome: mails } }, { bcc: { hasSome: mails } }] }, ...(u.level === "super" ? [] : [{ OR: [{ sentById: u.id }, { bidId: { in: ids } }] }])] },
      select: { id: true, subject: true, to: true, cc: true, bcc: true, status: true, sentAt: true, createdAt: true, sentById: true, bidId: true, fromEmail: true, kind: true }, orderBy: { createdAt: "desc" }, take,
    });
    // A blind copy is known only to the sender and to Super Admins.
    return rows.map((r) => ({ ...r, bcc: u.level === "super" || r.sentById === u.id ? r.bcc : [], bid: r.bidId ? known.get(r.bidId) ?? null : null })).filter((r) => [...r.to, ...r.cc, ...r.bcc].some((x) => mails.includes(mailKey(x))));
  }

  async directory(u: AuthUser, companyId: string) {
    const c = await this.client(u, companyId); if (!can(u, "clients")) throw new ForbiddenException("You do not have permission to open clients");
    const mails = c.contacts.flatMap((x) => [x.email, x.altEmail]).map(mailKey).filter(Boolean);
    const seen = await bidWhere(this.prisma, u, { clientId: companyId });
    const [letters, chosen, asked] = await Promise.all([
      this.letters(u, companyId, mails, 3000), this.prisma.bidRecipient.findMany({ where: { tenantId: c.tenantId, bid: seen }, select: { bidId: true, email: true, contactId: true } }),
      this.prisma.bid.findMany({ where: { AND: [seen, { rfq: { contactEmail: { in: mails, mode: "insensitive" } } }] }, select: { id: true, rfq: { select: { contactEmail: true } } } }),
    ]);
    return {
      client: { id: c.id, code: c.code, name: c.name, type: c.type, logoUrl: c.logoUrl, website: c.website, industry: c.industry, country: c.country, city: c.city, currency: c.currency, timeZone: c.timeZone, paymentTerms: c.paymentTerms, archivedAt: c.archivedAt },
      limit: MAX_CONTACTS,
      rights: Object.fromEntries((["create", "edit", "manage", "delete"] as const).map((a) => [a, !c.archivedAt && (this.free(u, c.type) || mayDo(u, "client_contacts", a))])) as Record<Action, boolean>,
      contacts: c.contacts.map((x) => {
        const own = [x.email, x.altEmail].map(mailKey).filter(Boolean), mine = letters.filter((l) => [...l.to, ...l.cc, ...l.bcc].some((m) => own.includes(mailKey(m))));
        const bids = new Set([...chosen.filter((r) => r.contactId === x.id || own.includes(r.email)).map((r) => r.bidId), ...asked.filter((b) => own.includes(mailKey(b.rfq?.contactEmail))).map((b) => b.id)]);
        return { ...this.view(x), bids: bids.size, emails: mine.length, lastEmailAt: mine[0]?.sentAt ?? mine[0]?.createdAt ?? null };
      }),
    };
  }
  /** A contact as every screen gets it. */
  view(x: Contact) {
    const { tenantId: _t, createdById: _c, kind: _k, ...rest } = x;
    return { ...rest, category: contactCategory(x) };
  }

  /** Everything about one person: bids and requests, e-mails, and what was changed. Records the reader cannot open are left out. */
  async history(u: AuthUser, companyId: string, id: string) {
    const c = await this.client(u, companyId), p = this.person(c.contacts, id), mails = [p.email, p.altEmail].map(mailKey).filter(Boolean);
    const [letters, bids, requests, changes] = await Promise.all([
      this.letters(u, companyId, mails, 200),
      this.prisma.bid.findMany({ where: { AND: [await bidWhere(this.prisma, u, { clientId: companyId }), { OR: [{ recipients: { some: { OR: [{ contactId: id }, { email: { in: mails } }] } } }, ...(mails.length ? [{ rfq: { contactEmail: { in: mails, mode: "insensitive" as const } } }] : [])] }] }, select: { id: true, ref: true, title: true, status: true, createdAt: true, archivedAt: true, recipients: { where: { OR: [{ contactId: id }, { email: { in: mails } }] }, select: { line: true, position: true } } }, orderBy: { createdAt: "desc" }, take: 100 }),
      mails.length ? this.prisma.rfq.findMany({ where: { AND: [await rfqWhere(this.prisma, u), { clientId: companyId, contactEmail: { in: mails, mode: "insensitive" }, bids: { none: {} } }] }, select: { id: true, ref: true, title: true, status: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 100 }) : [],
      this.prisma.contactChange.findMany({ where: { tenantId: c.tenantId, contactId: id }, orderBy: { at: "desc" }, take: 100 }),
    ]);
    const people = new Map((await this.prisma.user.findMany({ where: { tenantId: c.tenantId, id: { in: [...letters.map((l) => l.sentById), ...changes.map((x) => x.byId)].filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    const on = (l: string[]) => l.some((x) => mails.includes(mailKey(x)));
    return {
      contact: this.view(p),
      bids: bids.map(({ recipients, ...b }) => ({ ...b, line: recipients[0]?.line ?? "TO" })), requests,
      emails: letters.map((l) => ({ id: l.id, subject: l.subject, at: l.sentAt ?? l.createdAt, status: l.status, line: on(l.to) ? "TO" : on(l.cc) ? "CC" : "BCC", by: l.sentById ? people.get(l.sentById) ?? null : null, from: l.fromEmail, bid: l.bid })),
      changes: changes.map((x) => ({ id: x.id, action: x.action, reason: x.reason, at: x.at, by: x.byId ? people.get(x.byId) ?? null : null, changes: (x.changes as unknown as Change[]).map((d) => ({ ...d, label: CONTACT_FIELD_LABELS[d.field] ?? d.field })) })),
    };
  }
}
