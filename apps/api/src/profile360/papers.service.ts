import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { ClientDocument, Contract } from "@prisma/client";
import { cleanTerms, contractState, CONTRACT_TYPES, MAIN_TERMS, PAPER_KINDS, paperState, SIGNING, termsOn, type PartnerSide, type Signing } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { FilesService } from "../files/files.service";
import { sideTypes } from "../partners/partners.service";
import { Profile360Facts, rights360, type Facts360 } from "./facts";

const FILE = /\.(pdf|docx?|xlsx?|txt|png|jpe?g)$/i; const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a day").refine((v) => !isNaN(+new Date(`${v}T00:00:00Z`)), "Choose a day").nullish(); const words = (n: number) => z.string().trim().max(n).nullish();
const file = z.object({ name: z.string().trim().min(1).max(200).regex(FILE, "Use a PDF, Word, Excel, text or picture file"), mime: z.string().max(120).default("application/octet-stream"), dataBase64: z.string().min(1) });
const DETAILS = z.object({ title: z.string().trim().min(1, "Enter a title").max(200).optional(), effectiveAt: day, expiresAt: day, renewalAt: day, signing: z.enum(Object.keys(SIGNING) as [Signing, ...Signing[]]).nullish(), signedBy: words(200), counterparty: words(200), note: words(2000) });
const NEW = DETAILS.extend({ kind: z.string().refine((k) => k !== "TERMS" && Object.hasOwn(PAPER_KINDS, k), "Choose the kind of document"), file: file.nullish() });
const date = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(`${v}T00:00:00Z`) : null); const iso = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;
export interface Paper360 { id: string; source: "document" | "contract"; kind: string; label: string; title: string; ref: string | null; text: string | null; files: { id: string; name: string; mime: string; size: number }[]; effectiveAt: string | null; expiresAt: string | null; renewalAt: string | null; signing: string | null; signedBy: string | null; counterparty: string | null; note: string | null; version: number; by: string | null; at: Date; state: string; stateLabel?: string; versions: { id: string; version: number; at: Date; by: string | null; signing: string | null; expiresAt: string | null; files: { id: string; name: string }[] }[]; href: string | null; canChange: boolean }

/** Agreements, compliance documents and commercial terms of one company, with every earlier version. */
@Injectable()
export class PapersService {
  constructor(private prisma: PrismaService, private audit: AuditService, private files: FilesService, private facts: Profile360Facts) {}

  private async open(u: AuthUser, side: string, id: string, edit = false) {
    const s = this.facts.side(side), c = await this.facts.firm(u, s, id), r = rights360(u, s); if (!r.papers) throw new ForbiddenException("You do not have permission to open agreements and documents"); if (edit && !r.editPapers) throw new ForbiddenException("You do not have permission to change agreements and documents"); if (edit && c.archivedAt) throw new ConflictException("This company is archived. Restore it first."); return { s, c, r };
  }

  async list(u: AuthUser, s: PartnerSide, companyId: string, days = 30): Promise<Paper360[]> {
    const tenantId = this.facts.tenant(u), r = rights360(u, s); if (!r.papers) return []; const now = new Date();
    const [docs, contracts] = await Promise.all([
      this.prisma.clientDocument.findMany({ where: { tenantId, companyId }, orderBy: { createdAt: "desc" } }), r.contracts ? this.prisma.contract.findMany({ where: { tenantId, companyId, archivedAt: null, ...(can(u, "contracts", "full") ? {} : { OR: [{ confidential: false }, { ownerId: u.id }] }) }, orderBy: { createdAt: "desc" } }) : [],
    ]);
    const [files, people] = await Promise.all([this.files.meta([...docs.flatMap((d) => d.attachmentId ?? []), ...contracts.flatMap((c) => c.attachmentIds)]), this.prisma.user.findMany({ where: { tenantId }, select: { id: true, name: true } })]); const name = (x: string) => people.find((p) => p.id === x)?.name ?? null, of = (ids: (string | null)[]) => files.filter((f) => ids.includes(f.id));
    const before = (d: ClientDocument) => { const out: ClientDocument[] = []; if (d.kind === "TERMS") return docs.filter((x) => x.kind === "TERMS" && x.id !== d.id && x.archivedAt); let at: ClientDocument | undefined = d; for (let i = 0; at && i < 200; i++) { const old: ClientDocument | undefined = docs.find((x) => x.replacedById === at!.id); if (old) out.push(old); at = old; } return out; };
    const one = (d: ClientDocument): Paper360 => { const old = before(d); return { id: d.id, source: "document", kind: d.kind, label: PAPER_KINDS[d.kind]?.label ?? d.kind, title: d.title, ref: null, text: d.kind === "TERMS" ? d.text : null, files: of([d.attachmentId]), effectiveAt: iso(d.effectiveAt), expiresAt: iso(d.expiresAt), renewalAt: iso(d.renewalAt), signing: d.signing, signedBy: d.signedBy, counterparty: d.counterparty, note: d.note, version: d.kind === "TERMS" ? old.length + 1 : d.version, by: name(d.createdById), at: d.createdAt, state: paperState(d, now, days), versions: old.map((x, i) => ({ id: x.id, version: x.kind === "TERMS" ? old.length - i : x.version, at: x.createdAt, by: name(x.createdById), signing: x.signing, expiresAt: iso(x.expiresAt), files: of([x.attachmentId]) })), href: null, canChange: r.editPapers && d.kind !== "TERMS" }; };
    const agreed = (c: Contract): Paper360 => { const st = contractState(c, now, days); const signing = c.acceptedAt ? "SIGNED" : c.status === "ACTIVE" ? null : c.status === "TERMINATED" ? null : "UNDER_REVIEW"; return { id: c.id, source: "contract", kind: c.type, label: CONTRACT_TYPES[c.type as keyof typeof CONTRACT_TYPES] ?? c.type, title: c.title, ref: c.ref, text: null, files: of(c.attachmentIds), effectiveAt: iso(c.startDate), expiresAt: iso(c.endDate), renewalAt: iso(c.renewalDate), signing, signedBy: c.acceptedName, counterparty: null, note: null, version: c.version, by: name(c.ownerId), at: c.createdAt, state: st === "EXPIRED" ? "expired" : st === "EXPIRING" ? "expiring" : st === "ACTIVE" ? "ok" : st === "TERMINATED" ? "ended" : "review", versions: ((c.versions as { version: number; at: string; acceptedAt?: string | null; endDate?: string | null }[]) ?? []).map((v) => ({ id: `${c.id}-${v.version}`, version: v.version, at: new Date(v.at), by: null, signing: v.acceptedAt ? "SIGNED" : null, expiresAt: v.endDate ? String(v.endDate).slice(0, 10) : null, files: [] })).reverse(), href: "/contracts", canChange: false }; };
    const rank: Record<string, number> = { expired: 0, unsigned: 1, pending: 2, expiring: 3, review: 4, unknown: 5 }; return [...docs.filter((d) => !d.archivedAt && !d.replacedById).map(one), ...contracts.map(agreed)].sort((a, b) => (rank[a.state] ?? 6) - (rank[b.state] ?? 6) || +b.at - +a.at);
  }

  /** Current agreements of every company of one side. */
  async everywhere(u: AuthUser, s: PartnerSide, days = 30) {
    const tenantId = this.facts.tenant(u), now = new Date(); const company = { archivedAt: null, type: sideTypes(s) }; const pick = { select: { id: true, name: true, code: true, logoUrl: true } } as const;
    const [docs, contracts] = await Promise.all([this.prisma.clientDocument.findMany({ where: { tenantId, archivedAt: null, replacedById: null, kind: { not: "TERMS" }, company }, include: { company: pick }, orderBy: { createdAt: "desc" }, take: 5000 }), rights360(u, s).contracts ? this.prisma.contract.findMany({ where: { tenantId, companyId: { not: null }, archivedAt: null, ...(can(u, "contracts", "full") ? {} : { OR: [{ confidential: false }, { ownerId: u.id }] }) }, orderBy: { createdAt: "desc" }, take: 5000 }) : []]);
    const firms = new Map((await this.prisma.company.findMany({ where: { tenantId, ...company, id: { in: contracts.map((c) => c.companyId!) } }, ...pick })).map((c) => [c.id, c])); const rank = ["expired", "unsigned", "pending", "expiring", "review", "unknown", "ok"]; const state = (c: Contract) => ({ EXPIRED: "expired", EXPIRING: "expiring", ACTIVE: "ok" } as Record<string, string>)[contractState(c, now, days)] ?? "review";
    return [...docs.map((d) => ({ id: d.id, company: d.company, kind: d.kind, label: PAPER_KINDS[d.kind]?.label ?? d.kind, title: d.title, state: paperState(d, now, days) as string, signing: d.signing, expiresAt: iso(d.expiresAt), version: d.version })), ...contracts.flatMap((c) => { const firm = firms.get(c.companyId!); return firm && c.status !== "TERMINATED" ? [{ id: c.id, company: firm, kind: c.type as string, label: CONTRACT_TYPES[c.type as keyof typeof CONTRACT_TYPES] ?? c.type, title: c.title, state: state(c), signing: c.acceptedAt ? "SIGNED" : null, expiresAt: iso(c.endDate), version: c.version }] : []; })].sort((a, b) => rank.indexOf(a.state) - rank.indexOf(b.state) || (a.expiresAt ?? "9").localeCompare(b.expiresAt ?? "9") || a.company.name.localeCompare(b.company.name));
  }

  /** The kinds a vendor must have, and how many of them are there, signed and valid. */
  async required(tenantId: string, companyId: string, kinds: string[]): Promise<{ required: number; valid: number; missing: string[] }> {
    const [docs, contracts] = await Promise.all([this.prisma.clientDocument.findMany({ where: { tenantId, companyId, archivedAt: null, replacedById: null } }), this.prisma.contract.findMany({ where: { tenantId, companyId, archivedAt: null, status: "ACTIVE" } })]); const now = new Date();
    const ok = (k: string) => docs.some((d) => d.kind === k && !["expired", "unsigned", "pending", "review"].includes(paperState(d, now))) || contracts.some((c) => c.type === k && contractState(c, now) !== "EXPIRED"); const missing = kinds.filter((k) => !ok(k)); return { required: kinds.length, valid: kinds.length - missing.length, missing };
  }

  private checkDates(b: { effectiveAt?: string | null; expiresAt?: string | null }) { if (b.effectiveAt && b.expiresAt && b.expiresAt < b.effectiveAt) throw new BadRequestException({ message: "The end lies before the start", fields: [{ path: "expiresAt", message: "Choose a later day" }] }); }
  async add(u: AuthUser, side: string, id: string, body: unknown) {
    const { s, c } = await this.open(u, side, id, true); const b = parse(NEW, body); const k = PAPER_KINDS[b.kind]; if (k.side && k.side !== s) throw new BadRequestException("Choose the kind of document"); this.checkDates(b);
    if (!b.file && (!b.signing || ["SIGNED", "NOT_NEEDED"].includes(b.signing))) throw new BadRequestException({ message: "Add the file", fields: [{ path: "file", message: "Without a file only a paper that is not signed yet can be noted" }] });
    const f = b.file ? await this.files.store(u, "client_document", b.file) : null; const { file: _f, kind, effectiveAt, expiresAt, renewalAt, ...rest } = b;
    const d = await this.prisma.clientDocument.create({ data: { ...rest, title: rest.title ?? f?.name.replace(FILE, "") ?? k.label, tenantId: c.tenantId, companyId: id, kind, attachmentId: f?.id ?? null, effectiveAt: date(effectiveAt), expiresAt: date(expiresAt), renewalAt: date(renewalAt), createdById: u.id } });
    await this.audit.log(u, "company.document_added", { entityType: "company", entityId: id, details: { kind, title: d.title, file: f?.name ?? null, signing: d.signing } }); return { id: d.id };
  }
  private async doc(tenantId: string, companyId: string, id: string) { const d = await this.prisma.clientDocument.findFirst({ where: { id, tenantId, companyId, archivedAt: null, replacedById: null, kind: { not: "TERMS" } } }); if (!d) throw new NotFoundException("This document was replaced or removed in the meantime. Open the page again."); return d; }
  async change(u: AuthUser, side: string, id: string, pid: string, body: unknown) {
    const { c } = await this.open(u, side, id, true), old = await this.doc(c.tenantId, id, pid), b = parse(DETAILS, body); this.checkDates({ effectiveAt: b.effectiveAt === undefined ? iso(old.effectiveAt) : b.effectiveAt, expiresAt: b.expiresAt === undefined ? iso(old.expiresAt) : b.expiresAt });
    if (!old.attachmentId && b.signing && ["SIGNED", "NOT_NEEDED"].includes(b.signing)) throw new BadRequestException({ message: "Upload the signed file as a new version", fields: [{ path: "signing", message: "The signed file is missing" }] });
    const { effectiveAt, expiresAt, renewalAt, ...rest } = b; const data = { ...rest, effectiveAt: date(effectiveAt), expiresAt: date(expiresAt), renewalAt: date(renewalAt) }; const n = await this.prisma.clientDocument.update({ where: { id: pid }, data }); const keep = (d: ClientDocument) => ({ title: d.title, effectiveAt: iso(d.effectiveAt), expiresAt: iso(d.expiresAt), renewalAt: iso(d.renewalAt), signing: d.signing, signedBy: d.signedBy, counterparty: d.counterparty, note: d.note });
    await this.audit.log(u, "company.document_changed", { entityType: "company", entityId: id, details: { kind: old.kind, title: n.title }, before: keep(old), after: keep(n) }); return { id: pid };
  }
  /** A new file for the same paper. The version before stays readable in its history. */
  async replace(u: AuthUser, side: string, id: string, pid: string, body: unknown) {
    const { c } = await this.open(u, side, id, true), old = await this.doc(c.tenantId, id, pid), b = parse(DETAILS.extend({ file }), body); this.checkDates(b); const f = await this.files.store(u, "client_document", b.file); const { file: _f, effectiveAt, expiresAt, renewalAt, ...rest } = b; const or = (v: string | null | undefined, o: Date | null) => (v === undefined ? o : date(v));
    const n = await this.prisma.$transaction(async (tx) => { const d = await tx.clientDocument.create({ data: { tenantId: c.tenantId, companyId: id, kind: old.kind, title: rest.title ?? old.title, signing: rest.signing === undefined ? old.signing : rest.signing, signedBy: rest.signedBy === undefined ? old.signedBy : rest.signedBy, counterparty: rest.counterparty === undefined ? old.counterparty : rest.counterparty, note: rest.note === undefined ? old.note : rest.note, effectiveAt: or(effectiveAt, old.effectiveAt), expiresAt: or(expiresAt, old.expiresAt), renewalAt: or(renewalAt, old.renewalAt), version: old.version + 1, attachmentId: f.id, createdById: u.id } });
      const x = await tx.clientDocument.updateMany({ where: { id: pid, replacedById: null, archivedAt: null }, data: { replacedById: d.id, replacedAt: new Date() } }); if (!x.count) throw new ConflictException("Somebody else replaced this document at the same moment"); return d; });
    await this.audit.log(u, "company.document_replaced", { entityType: "company", entityId: id, details: { kind: n.kind, title: n.title, file: f.name, version: n.version } }); return { id: n.id };
  }
  async archive(u: AuthUser, side: string, id: string, pid: string) {
    const { c } = await this.open(u, side, id, true), d = await this.doc(c.tenantId, id, pid); await this.prisma.clientDocument.update({ where: { id: pid }, data: { archivedAt: new Date() } }); await this.audit.log(u, "company.document_removed", { entityType: "company", entityId: id, details: { documentId: pid, kind: d.kind, title: d.title } }); return { ok: true };
  }

  // ---------------------------------------------------------------- Commercial terms
  async terms(u: AuthUser, f: Facts360) {
    if (!f.rights.terms) throw new ForbiddenException("You do not have permission to open commercial terms"); const c = f.firm; const rows = await this.prisma.companyTerms.findMany({ where: { tenantId: c.tenantId, companyId: c.id, side: f.side }, orderBy: [{ validFrom: "desc" }, { createdAt: "desc" }] });
    const people = new Map((await this.prisma.user.findMany({ where: { tenantId: c.tenantId }, select: { id: true, name: true } })).map((p) => [p.id, p.name])); const today = new Date(); const names = [...new Set([MAIN_TERMS, ...rows.map((r) => r.arrangement)])];
    const show = (r: (typeof rows)[number]) => ({ id: r.id, arrangement: r.arrangement, data: r.data, snapshot: r.snapshot, validFrom: iso(r.validFrom), dealIds: r.dealIds, note: r.note, endedAt: iso(r.endedAt), by: r.createdById ? people.get(r.createdById) ?? null : null, at: r.createdAt });
    const records = f.side === "CLIENT" ? f.deals.map((d) => ({ id: d.id, ref: d.ref, title: d.title, href: d.href, at: d.submittedAt ?? d.receivedAt })) : f.orders.map((o) => ({ id: o.id, ref: o.ref, title: o.title ?? o.ref, href: o.href, at: o.issuedAt })); const list = records.sort((a, b) => +b.at - +a.at);
    return {
      company: { registeredAddress: c.registeredAddress, billingAddress: c.billingAddress, taxId: c.taxId, registrationNo: c.registrationNo, currency: c.currency, paymentTerms: c.paymentTerms, creditTerms: c.creditTerms, country: c.country }, canEdit: f.rights.editTerms && !c.archivedAt,
      arrangements: names.map((n) => { const own = rows.filter((r) => r.arrangement === n); const now = own.filter((r) => +r.validFrom <= +today)[0] ?? null; return { name: n, main: n === MAIN_TERMS, ended: !!now?.endedAt && +now.endedAt <= +today, current: now ? show(now) : null, coming: own.filter((r) => +r.validFrom > +today).map(show), history: own.map(show) }; }),
      /** Which terms applied to each bid or order on its own day */ applied: list.slice(0, 100).map((r) => { const t = termsOn(rows, r.at, r.id); return { ...r, terms: t ? { id: t.id, arrangement: t.arrangement, validFrom: iso(t.validFrom) } : null }; }), records: list.slice(0, 500).map((r) => ({ id: r.id, ref: r.ref, title: r.title })),
    };
  }
  async addTerms(u: AuthUser, side: string, id: string, body: unknown) {
    const s = this.facts.side(side), c = await this.facts.firm(u, s, id), r = rights360(u, s); if (!r.terms || !r.editTerms) throw new ForbiddenException("You do not have permission to change commercial terms"); if (c.archivedAt) throw new ConflictException("This company is archived. Restore it first.");
    const b = parse(z.object({ arrangement: z.string().trim().min(2, "Enter a name").max(120).default(MAIN_TERMS), validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a day"), data: z.record(z.string(), z.unknown()), dealIds: z.array(z.string().uuid()).max(200).default([]), note: z.string().trim().max(1000).nullish(), end: z.boolean().default(false) }), body);
    const from = new Date(`${b.validFrom}T00:00:00Z`); if (isNaN(+from)) throw new BadRequestException({ message: "Choose a day", fields: [{ path: "validFrom", message: "Choose a day" }] }); if (b.end && b.arrangement === MAIN_TERMS) throw new BadRequestException("The standard terms cannot be ended. Add a new version instead.");
    const { data, problems } = cleanTerms(b.data); if (problems.length) throw new BadRequestException({ message: problems[0].message, fields: problems.map((p) => ({ path: p.key, message: p.message })) }); if (!b.end && !Object.keys(data).length) throw new BadRequestException("Fill in at least one term");
    const known = b.dealIds.length ? (s === "CLIENT" ? [...await this.prisma.rfq.findMany({ where: { tenantId: c.tenantId, clientId: id, id: { in: b.dealIds } }, select: { id: true } }), ...await this.prisma.bid.findMany({ where: { tenantId: c.tenantId, clientId: id, id: { in: b.dealIds } }, select: { id: true } })] : await this.prisma.purchaseOrder.findMany({ where: { tenantId: c.tenantId, vendorId: id, id: { in: b.dealIds } }, select: { id: true } })) : []; if (known.length < new Set(b.dealIds).size) throw new BadRequestException("One of the chosen records does not belong to this company");
    const main = b.arrangement === MAIN_TERMS, today = +from <= Date.now();
    const row = await this.prisma.$transaction(async (tx) => {
      // The payment terms of the company are printed in quotations. They follow the standard terms, so both always say the same.
      const now = main && today && !b.end ? await tx.company.update({ where: { id }, data: { ...(data.paymentTerms ? { paymentTerms: String(data.paymentTerms) } : {}), ...(data.creditDays !== undefined ? { creditTerms: `${data.creditDays} days` } : {}) } }) : c;
      return tx.companyTerms.create({ data: { tenantId: c.tenantId, companyId: id, side: s, arrangement: b.arrangement, data: data as object, validFrom: from, dealIds: main ? [] : b.dealIds, note: b.note || null, endedAt: b.end ? from : null, createdById: u.id, snapshot: { registeredAddress: now.registeredAddress, billingAddress: now.billingAddress, taxId: now.taxId, registrationNo: now.registrationNo, currency: now.currency } } });
    });
    await this.audit.log(u, b.end ? "company.terms_ended" : "company.commercial_terms_added", { entityType: "company", entityId: id, details: { arrangement: b.arrangement, validFrom: b.validFrom, version: row.id }, after: data }); return { id: row.id };
  }
}
