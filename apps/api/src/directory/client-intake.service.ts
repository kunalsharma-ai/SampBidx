import { Injectable } from "@nestjs/common";
import type { Company, Prisma } from "@prisma/client";
import { countryOf, identityKeys, MATCH_REASON, mergeFromSource, sameContact, type CompanyIdentity, type ContactInput, type Answer, type MatchReason } from "@sampbidx/core";
import { wasDeleted } from "../records/deleted";
import { PrismaService } from "../common/prisma.service";
import { lockCompanies, nextCompanyCode } from "./companies.service";

type Tx = Prisma.TransactionClient;
type Item = Record<string, unknown>;
export interface Known extends CompanyIdentity { id: string; code: string; type: string }
const SELECT = { id: true, code: true, name: true, type: true, website: true, taxId: true, registrationNo: true, archivedAt: true } as const;

/** All companies of an organisation by what identifies them, for recognising thousands of rows without asking the database for each. */
export class CompanyIndex {
  private rows = new Map<string, Known>();
  private keys = new Map<string, Set<string>>();
  at = new Date(0);
  put(c: Known, gone = false) {
    const old = this.rows.get(c.id);
    if (old) for (const k of identityKeys(old)) this.keys.get(k.key)?.delete(c.id);
    this.rows.delete(c.id);
    if (gone) return;
    this.rows.set(c.id, c);
    for (const k of identityKeys(c)) { const s = this.keys.get(k.key) ?? new Set<string>(); s.add(c.id); this.keys.set(k.key, s); }
  }
  /** The company with the strongest common key. */
  find(c: CompanyIdentity): { company: Known; reason: MatchReason } | null {
    for (const k of identityKeys(c)) { const id = [...(this.keys.get(k.key) ?? [])][0]; if (id) return { company: this.rows.get(id) as Known, reason: k.reason }; }
    return null;
  }
}

/** The database returns the keys of stored JSON in another order. */
const plain = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as Item).sort(([a], [b]) => (a < b ? -1 : 1))) : x)) ?? "";

/** Company fields SampForce may send, by the names of its API. */
const text = (v: unknown, max = 200) => (typeof v === "string" || typeof v === "number" ? String(v).trim().slice(0, max) || null : null);
function sampforceValues(i: Item) {
  const country = text(i.country), currency = text(i.currency)?.toUpperCase() ?? null;
  return {
    name: text(i.name), website: text(i.website, 300), industry: text(i.industry), country: country ? countryOf(country) : null, state: text(i.state), city: text(i.city), timeZone: text(i.time_zone),
    clientCategory: text(i.business_category), entityType: text(i.company_type), companySize: text(i.company_size), registeredAddress: text(i.address, 1000), billingAddress: text(i.billing_address, 1000),
    registrationNo: text(i.registration_number, 80), taxId: text(i.tax_id, 80), currency: currency && /^[A-Z]{3}$/.test(currency) ? currency : null, paymentTerms: text(i.payment_terms),
  };
}
function sampforceContacts(i: Item): ContactInput[] {
  const one = (c: Item): ContactInput[] => { const email = text(c.email)?.toLowerCase() ?? null, name = text(c.name, 120) ?? email; return name ? [{ name, email: email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null, phone: text(c.phone, 40), designation: text(c.designation), department: text(c.department) }] : []; };
  const list = Array.isArray(i.contacts) ? (i.contacts as Item[]).filter((c) => c && typeof c === "object").slice(0, 100).flatMap(one) : [];
  return [...list, ...one({ name: i.contact_person, email: i.email, phone: i.phone, designation: i.designation, department: i.department })].filter((c, n, all) => all.findIndex((x) => sameContact(x, c)) === n);
}
interface FromSampforce { values?: Record<string, unknown>; people?: string[]; archived?: boolean; owner?: { name: string | null; email: string | null } | null; /** Fields without a place on a client, as sent */ extra?: Answer[] }
const LABELS: Record<string, string> = { name: "Company name", website: "Website", industry: "Industry", country: "Country", state: "State or province", city: "City", timeZone: "Time zone", clientCategory: "Business category", entityType: "Company type", companySize: "Company size", registeredAddress: "Registered address", billingAddress: "Billing address", registrationNo: "Registration number", taxId: "Tax ID", currency: "Currency", paymentTerms: "Payment terms" };
/** What SampForce holds about this company where it differs from SampBidX, for the client page. */
export function sampforceView(c: object, sourceData: unknown) {
  const s = (sourceData as { sampforce?: FromSampforce } | null)?.sampforce;
  if (!s) return null;
  const now = c as Record<string, unknown>;
  const differs = Object.entries(s.values ?? {}).filter(([k, v]) => LABELS[k] && v && String(now[k] ?? "").trim().toLowerCase() !== String(v).trim().toLowerCase());
  return { archived: !!s.archived, owner: s.owner ?? null, extra: (s.extra ?? []).map((a) => ({ label: a.label, value: Array.isArray(a.value) ? a.value.join(", ") : a.value })), differences: differs.map(([field, value]) => ({ field, label: LABELS[field], value: String(value) })) };
}

export type SampforceResult = "created" | "updated" | "unchanged" | "duplicates" | "conflicts" | "deleted";

/** The one way into the client list for clients that arrive without a person typing them in. */
@Injectable()
export class ClientIntakeService {
  constructor(private prisma: PrismaService) {}

  async index(tenantId: string) { const i = new CompanyIndex(); await this.refresh(this.prisma, tenantId, i); return i; }
  /** Adds what changed since the index was built. Inside the lock this makes it complete. */
  async refresh(db: PrismaService | Tx, tenantId: string, i: CompanyIndex) {
    const from = new Date(+i.at - 500), at = new Date();
    for (const { archivedAt, ...c } of await db.company.findMany({ where: { tenantId, ...(+i.at ? { updatedAt: { gte: from } } : {}) }, select: SELECT, orderBy: { createdAt: "asc" } })) i.put(c, !!archivedAt);
    i.at = at;
  }

  private log(tx: Tx, tenantId: string, externalId: string, companyId: string, action: string, status: string, message: string, payload?: object) {
    return tx.integrationLog.create({ data: { tenantId, provider: "sampforce", direction: "INBOUND", action, status, entityType: "Company", entityId: companyId, externalId, message, ...(payload ? { payload } : {}) } });
  }

  /**
   * One client or company profile from SampForce. Found by its SampForce id, then by website, tax ID, registration number or name.
   * Empty fields are filled, values SampForce sent earlier are updated, values people wrote here stay. Nothing is ever emptied.
   */
  async fromSampforce(tenantId: string, actorId: string | null, item: Item, isProfile: boolean, index?: CompanyIndex, o: { wanted?: boolean; extra?: Answer[] } = {}): Promise<{ result: SampforceResult; companyId: string | null }> {
    const extra = o.extra;
    const externalId = text(item.id), values = sampforceValues(item), name = values.name;
    if (!externalId || !name) throw new Error("Record needs id and name");
    const idx = index ?? (await this.index(tenantId));
    return this.prisma.$transaction(async (tx) => {
      await lockCompanies(tx, tenantId);
      await this.refresh(tx, tenantId, idx);
      const byId = (id: string) => tx.company.findFirst({ where: { tenantId, externalSource: "SAMPFORCE", externalId: id } });
      let old: Company | null = await byId(externalId), linked = false;
      // Two SampForce clients became one: the client here follows to the record that stays.
      const merged = (Array.isArray(item.merged_ids) ? item.merged_ids : []).map((x) => text(x)).filter((x): x is string => !!x && x !== externalId);
      if (!old) for (const id of merged) { old = await byId(id); if (old) { await this.log(tx, tenantId, externalId, old.id, "merged", "SUCCESS", `SampForce merged ${id} into ${externalId}. The client follows.`); break; } }
      else for (const id of merged) { const other = await byId(id); if (other) await this.log(tx, tenantId, externalId, other.id, "duplicate", "DUPLICATE", `SampForce merged "${other.name}" into "${old.name}". Both are in the client list; archive the one you do not need.`); }
      if (!old) {
        const hit = idx.find({ name, website: values.website, taxId: values.taxId, registrationNo: values.registrationNo });
        if (hit) {
          const found = await tx.company.findUniqueOrThrow({ where: { id: hit.company.id } });
          if (found.externalSource === "SAMPFORCE" && found.externalId) {
            await this.log(tx, tenantId, externalId, found.id, "duplicate", "DUPLICATE", `"${name}" looks like ${found.code} ${found.name} (${MATCH_REASON[hit.reason].toLowerCase()}), which already belongs to another SampForce record. No copy was made.`);
            return { result: "duplicates", companyId: found.id };
          }
          old = found; linked = true;
        }
      }
      const people = sampforceContacts(item), profile = isProfile ? profileOf(item) : {};
      const custom = Object.fromEntries(Object.entries({ gstin: text(item.gstin, 80), pan: text(item.pan, 80), sampforceCode: text(item.code), sampforceRelationship: text(item.relationship) }).filter(([, v]) => v));
      const owner = item.owner && typeof item.owner === "object" ? { name: text((item.owner as Item).name), email: text((item.owner as Item).email) } : undefined;
      const personKey = (c: ContactInput) => (c.email ?? c.name).toLowerCase();
      if (!old) {
        // Deleted here for good: the list of clients does not bring it back. A new request from the same client does.
        if (!o.wanted && (await wasDeleted(tx, tenantId, "SAMPFORCE", externalId, "client"))) return { result: "deleted", companyId: null };
        const code = await nextCompanyCode(tx, tenantId, "CLIENT"), given = Object.fromEntries(Object.entries(values).filter(([, v]) => v));
        const sampforce: FromSampforce = { values: given, people: people.map(personKey), archived: item.archived === true, ...(owner ? { owner } : {}), ...(extra?.length ? { extra } : {}) };
        const made = await tx.company.create({ data: { ...given, name, tenantId, code, type: "CLIENT", profile: profile as object, customFields: { gstin: null, pan: null, ...custom }, sources: ["SAMPFORCE"], sourceData: { sampforce } as object, externalSource: "SAMPFORCE", externalId, createdById: actorId, contacts: { create: people.map((c, n) => ({ ...c, tenantId, isPrimary: !n, defaultTo: !n })) } } });
        idx.put(made);
        return { result: "created", companyId: made.id };
      }
      const data = (old.sourceData as { sampforce?: FromSampforce }) ?? {}, last = data.sampforce ?? {};
      const m = mergeFromSource(old as unknown as Item, values, last.values ?? {});
      const known = await tx.contact.findMany({ where: { companyId: old.id }, select: { name: true, email: true } });
      // Somebody SampForce sent before and a person removed here stays removed.
      const fresh = people.filter((c) => !(last.people ?? []).includes(personKey(c)) && !known.some((k) => sameContact(k, c)));
      const sampforce: FromSampforce = { ...last, values: m.values, people: [...new Set([...(last.people ?? []), ...people.map(personKey)])], ...(item.archived !== undefined ? { archived: item.archived === true } : {}), ...(owner ? { owner } : {}), ...(extra && (extra.length || last.extra) ? { extra } : {}) };
      const oldCustom = old.customFields as Item, oldProfile = old.profile as Item;
      const next = {
        ...m.set, ...(old.type === "VENDOR" ? { type: "BOTH" as const } : {}), ...(old.externalId === externalId ? {} : { externalSource: "SAMPFORCE", externalId }), ...(old.sources.includes("SAMPFORCE") ? {} : { sources: [...old.sources, "SAMPFORCE"] }),
        ...(Object.entries(custom).some(([k, v]) => oldCustom[k] !== v) ? { customFields: { ...oldCustom, ...custom } as object } : {}), ...(Object.entries(profile).some(([k, v]) => plain(oldProfile[k]) !== plain(v)) ? { profile: { ...oldProfile, ...profile } as object } : {}),
      };
      const learned = plain(last) !== plain(sampforce);
      if (Object.keys(next).length || learned) { const c = await tx.company.update({ where: { id: old.id }, data: { ...next, sourceData: { ...data, sampforce } as object } }); idx.put(c, !!c.archivedAt); }
      if (fresh.length) await tx.contact.createMany({ data: fresh.map((c, n) => ({ ...c, tenantId, companyId: old.id, isPrimary: !known.length && !n, defaultTo: !known.length && !n })) });
      if (m.kept.length) await this.log(tx, tenantId, externalId, old.id, "conflict", "CONFLICT", `SampBidX kept its own value for ${m.kept.map((k) => LABELS[k] ?? k).join(", ")}. The value from SampForce is shown on the client.`, item);
      if (linked) { await this.log(tx, tenantId, externalId, old.id, "duplicate", "DUPLICATE", `Linked to the existing company "${old.name}" instead of creating a copy`); return { result: "duplicates", companyId: old.id }; }
      return { result: m.kept.length ? "conflicts" : Object.keys(next).length || fresh.length ? "updated" : "unchanged", companyId: old.id };
    }, { timeout: 20_000, maxWait: 20_000 });
  }
}

function profileOf(i: Item) {
  const has = (v: unknown) => (Array.isArray(v) ? v.length > 0 : v !== null && v !== undefined && v !== "");
  return Object.fromEntries(Object.entries({ overview: i.overview, services: i.services, certifications: i.certifications, documents: i.documents, portfolio: i.portfolio, experience: i.experience, sampforce_profile_id: i.id }).filter(([, v]) => has(v)));
}
