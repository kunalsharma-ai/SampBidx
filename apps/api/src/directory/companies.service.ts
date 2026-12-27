import { changeCredit } from "../performance/credit";
import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { CONTACT_CATEGORY_KEYS, contactCategory, contactMarks, contactWithMail, identityKeys, MATCH_REASON, type ClientSource } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { can, mayDo, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { logoAddress } from "../documents/logo";
import { LogosService } from "../logos/logos.service";
import { nextRef } from "../common/counters";

export const contactSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(120),
  designation: z.string().trim().max(200).optional().nullable(),
  department: z.string().trim().max(200).optional().nullable(),
  email: z.string().trim().toLowerCase().email().optional().nullable().or(z.literal("")),
  phone: z.string().trim().max(40).optional().nullable(),
  altEmail: z.string().trim().toLowerCase().email().optional().nullable().or(z.literal("")),
  altPhone: z.string().trim().max(40).optional().nullable(),
  whatsapp: z.string().trim().max(40).optional().nullable(),
  location: z.string().trim().max(200).optional().nullable(),
  notes: z.string().trim().max(2000).optional().nullable(),
  category: z.enum(CONTACT_CATEGORY_KEYS).optional(),
  kind: z.enum(["GENERAL", "SALES", "OPERATIONS", "FINANCE"]).default("GENERAL"),
  isPrimary: z.boolean().default(false),
  defaultTo: z.boolean().default(false),
  defaultCc: z.boolean().default(false),
});

export const companySchema = z.object({
  type: z.enum(["CLIENT", "VENDOR", "BOTH", "PROSPECT", "PARTNER"]),
  name: z.string().trim().min(2, "Enter the company name").max(200),
  website: z.string().trim().max(300).optional().nullable(),
  logoUrl: logoAddress.optional().nullable(),
  industry: z.string().trim().max(200).optional().nullable(),
  country: z.string().trim().length(2).toUpperCase().optional().nullable(),
  region: z.string().trim().max(80).optional().nullable(),
  registeredAddress: z.string().trim().max(1000).optional().nullable(),
  billingAddress: z.string().trim().max(1000).optional().nullable(),
  registrationNo: z.string().trim().max(80).optional().nullable(),
  taxId: z.string().trim().max(80).optional().nullable(),
  currency: z.string().trim().length(3).toUpperCase().default("USD"),
  entityType: z.string().trim().max(200).optional().nullable(),
  state: z.string().trim().max(200).optional().nullable(),
  city: z.string().trim().max(200).optional().nullable(),
  timeZone: z.string().trim().max(200).optional().nullable(),
  companySize: z.string().trim().max(200).optional().nullable(),
  clientCategory: z.string().trim().max(200).optional().nullable(),
  clientGroup: z.string().trim().max(80).optional().nullable(),
  paymentTerms: z.string().trim().max(200).optional().nullable(),
  creditTerms: z.string().trim().max(200).optional().nullable(),
  notes: z.string().trim().max(5000).optional().nullable(),
  countriesCovered: z.array(z.string().length(2).toUpperCase()).default([]),
  methodologies: z.array(z.string().trim().max(80)).default([]),
  services: z.array(z.string().trim().max(80)).default([]),
  qualityScore: z.number().int().min(0).max(100).optional().nullable(),
  deliveryScore: z.number().int().min(0).max(100).optional().nullable(),
  riskLevel: z.enum(["LOW", "MEDIUM", "HIGH"]).optional().nullable(),
  audiences: z.array(z.enum(["B2B", "B2C", "HCP"])).optional(),
  specializations: z.array(z.string().trim().min(1).max(120)).max(100).optional(),
  panelSize: z.number().int().min(0).max(1_000_000_000).optional().nullable(),
  sampleCapabilities: z.string().trim().max(2000).optional().nullable(),
  preferredChannel: z.enum(["EMAIL", "PHONE", "WHATSAPP", "PORTAL", "OTHER"]).optional().nullable(),
  availability: z.enum(["AVAILABLE", "LIMITED", "UNAVAILABLE"]).optional(),
  contacts: z.array(contactSchema).max(100).default([]),
  confirmDuplicate: z.boolean().default(false),
});

export const isVendorType = (t: string) => t === "VENDOR" || t === "BOTH";
export const isClientType = (t: string) => t !== "VENDOR";
type Db = PrismaService | Prisma.TransactionClient;

/** The people a new client starts with: every address once, and one default primary contact. Vendors keep what was entered. */
function firstContacts(type: string, list: z.infer<typeof contactSchema>[]) {
  const people = list.map(({ id: _id, ...c }) => ({ ...c, email: c.email || null, altEmail: c.altEmail || null }));
  if (!isClientType(type)) return people;
  people.forEach((c, n) => { const twin = contactWithMail(people.slice(0, n), [c.email, c.altEmail]); if (twin) throw new BadRequestException(`${c.name} and ${twin.name} have the same e-mail address. Every address can be used once per client.`); });
  const marked = people.findIndex((c) => c.isPrimary), main = marked >= 0 ? marked : Math.max(0, people.findIndex((c) => c.category === "PRIMARY"));
  return people.map((c, n) => ({ ...c, ...contactMarks(contactCategory({ ...c, isPrimary: false }), n === main) }));
}

/** Everything that adds companies waits for the others of the same organisation, so two sources never create the same one at the same moment. */
export const lockCompanies = (tx: Prisma.TransactionClient, tenantId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`companies:${tenantId}`}))`;
/** The next free company number. Vendors added through onboarding used their own counter earlier, so numbers that are taken are skipped. */
export async function nextCompanyCode(tx: Prisma.TransactionClient, tenantId: string, type: string) {
  let code: string;
  do code = await nextRef(tx, tenantId, "company", isClientType(type) ? "CL" : "VN");
  while (await tx.company.findFirst({ where: { tenantId, code }, select: { id: true } }));
  return code;
}

/** Creates clients and vendors. Used by the Clients and Vendors pages and by the Onboarding Hub, so both follow the same rules. */
@Injectable()
export class CompaniesService {
  constructor(private prisma: PrismaService, private audit: AuditService, private logos: LogosService) {}

  assertAccess(u: AuthUser, type: string, action: "view" | "create" | "edit" | "archive") {
    const need = action === "view" ? "view" : action === "archive" ? "full" : "edit";
    const ok = (isClientType(type) && can(u, "clients", need)) || (isVendorType(type) && can(u, "vendors", need));
    if (!ok) throw new ForbiddenException("You do not have permission to do this");
  }

  /** Companies that are probably the same, with the reason. The same rules hold for the form, files, SampForce and the Onboarding Hub. */
  async findDuplicates(tenantId: string, name: string, website?: string | null, excludeId?: string, more: { taxId?: string | null; registrationNo?: string | null } = {}, db: Db = this.prisma) {
    const keys = new Map(identityKeys({ name, website, ...more }).map((k) => [k.key, k.reason]));
    const rows = await db.company.findMany({ where: { tenantId, archivedAt: null, ...(excludeId ? { id: { not: excludeId } } : {}) }, select: { id: true, code: true, name: true, website: true, type: true, taxId: true, registrationNo: true } });
    return rows.flatMap(({ taxId, registrationNo, ...c }) => { const hit = identityKeys({ ...c, taxId, registrationNo }).find((k) => keys.has(k.key)); return hit ? [{ ...c, reason: MATCH_REASON[hit.reason] }] : []; });
  }

  /** Pass `tx` to create the company inside a larger transaction. */
  async create(u: AuthUser, body: unknown, tx?: Prisma.TransactionClient, o: { fromBid?: boolean; source?: ClientSource } = {}) {
    const b = parse(companySchema.extend({ relationshipOwnerId: z.string().uuid().nullish() }), body);
    if (!o.fromBid) this.assertAccess(u, b.type, "create");
    if (b.contacts.filter((c) => c.isPrimary).length > 1) throw new BadRequestException("Only one contact can be primary");
    const { contacts, confirmDuplicate: _confirm, relationshipOwnerId, ...data } = b;
    if (contacts.length && isClientType(b.type) && !isVendorType(b.type) && !mayDo(u, "client_contacts", "create")) throw new ForbiddenException("You do not have permission to add client contacts");
    const people = firstContacts(b.type, contacts);
    let dups: { id: string }[] = [];
    const make = async (t: Prisma.TransactionClient) => {
      await lockCompanies(t, u.tenantId as string);
      dups = await this.findDuplicates(u.tenantId as string, b.name, b.website, undefined, b, t);
      if (dups.length && !b.confirmDuplicate) throw new BadRequestException({ message: "This company may already exist", duplicates: dups });
      const code = await nextCompanyCode(t, u.tenantId as string, b.type);
      const made = await t.company.create({
        data: { ...data, logoUrl: data.logoUrl || null, tenantId: u.tenantId as string, code, sources: [o.source ?? (o.fromBid ? "BID" : "MANUAL")], createdById: u.id, contacts: { create: people.map((ct) => ({ ...ct, tenantId: u.tenantId as string, createdById: u.id })) } },
        include: { contacts: true },
      });
      if (relationshipOwnerId && b.type !== "VENDOR") await changeCredit(t, { tenantId: made.tenantId, type: "CLIENT", id: made.id, shares: [{ ownerId: relationshipOwnerId, share: 100 }], way: "CORRECTION", by: { id: u.id, name: u.name } });
      return made;
    };
    const c = tx ? await make(tx) : await this.prisma.$transaction(make);
    if (isVendorType(c.type)) await (tx ?? this.prisma).vendorActivity.create({ data: { tenantId: c.tenantId, vendorId: c.id, kind: "REGISTERED", text: o.fromBid ? "Added from a bid" : null, byId: u.id } });
    await this.audit.log(u, "company.created", { entityType: "company", entityId: c.id, details: { name: c.name, type: c.type, duplicateConfirmed: dups.length > 0 } });
    // Inside a larger transaction the company is not there yet for others; the background job finds it a moment later.
    if (!tx && !c.logoUrl) await this.logos.ask(c.id);
    return c;
  }
}
