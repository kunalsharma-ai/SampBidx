import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, type TermsDoc, type TermsRule, type TermsTemplate } from "@prisma/client";
import { SENSITIVE_SECTIONS, TERMS_AUDIENCES, TERMS_CATEGORIES, TERMS_LIBRARY, TERMS_VARIABLES, VENDOR_VARIABLES, hasPlaceholder, termsVariablesIn, whenProblem, type TermsAudience, type TermsGroup, type TermsSettings } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { NotifyService } from "../notifications/notify.service";
import { mayDo, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { termsSettings } from "./areas";
import { ensureTerms, termsRef } from "./seed";

export const KINDS = ["CLAUSE", "TEMPLATE", "RULE"] as const;
export type TermsKind = (typeof KINDS)[number];
type Row = TermsDoc | TermsTemplate | TermsRule;
export interface TermsDraft { changes: Record<string, unknown>; reason: string; byId: string; at: string; asked: boolean }

const text = (max: number) => z.string().trim().max(max);
const COND: z.ZodType<TermsGroup> = z.lazy(() => z.object({ match: z.enum(["all", "any"]), items: z.array(z.union([z.object({ fact: text(40), op: z.enum(["is", "not", "below", "above", "known", "unknown"]), values: z.array(text(200)).max(300).optional() }).strict(), COND])).max(30) }));
const when = COND.nullable(), day = z.coerce.date().nullable(), audience = z.enum(Object.keys(TERMS_AUDIENCES) as [TermsAudience]), ids = z.array(z.string().uuid()).max(300), priority = z.number().int().min(0).max(1000);
const SCHEMA = {
  CLAUSE: z.object({ category: z.enum(["general", ...TERMS_CATEGORIES]).default("general"), title: text(200).min(2, "Give the clause a title"), body: text(20_000).min(3, "Write the text of the clause"), section: text(100).min(2).default("Other Commercial Conditions"), audience: audience.default("CLIENT"), mandatory: z.boolean().default(false), topics: z.record(text(60), text(100)).default({}), clientId: z.string().uuid().nullable().default(null), industry: text(80).nullable().optional(), apply: z.enum(["AUTO", "TEMPLATE"]).default("AUTO"), when: when.default(null), priority: priority.default(100), sortOrder: z.number().int().min(0).max(100_000).optional(), replaces: ids.default([]), effectiveFrom: day.default(null), effectiveTo: day.default(null), legalReviewed: z.boolean().default(false) }),
  TEMPLATE: z.object({ name: text(160).min(2, "Give the template a name"), description: text(2000).nullable().default(null), applicability: text(2000).nullable().default(null), audience: audience.default("CLIENT"), when: when.default(null), priority: priority.default(50), fallback: z.boolean().default(false), clauses: z.array(z.object({ id: z.string().uuid(), on: z.boolean().default(true) })).max(300).default([]), effectiveFrom: day.default(null), effectiveTo: day.default(null) }),
  RULE: z.object({ name: text(160).min(2, "Give the rule a name"), description: text(2000).nullable().default(null), audience: audience.default("CLIENT"), when: when.default(null), priority: priority.default(50), include: ids.default([]), exclude: ids.default([]), set: z.object({ advancePercent: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/, "Enter a percentage").refine((v) => Number(v) > 0 && Number(v) <= 100, "Enter a percentage up to 100").nullable().optional() }).default({}), needsApproval: z.boolean().default(false), effectiveFrom: day.default(null), effectiveTo: day.default(null) }),
};
const EXTRA = z.object({ reason: text(1000).default(""), ask: z.boolean().default(false) });
const LABEL = { CLAUSE: "clause", TEMPLATE: "template", RULE: "rule" } as const;
const ENTITY = { CLAUSE: "TermsDoc", TEMPLATE: "TermsTemplate", RULE: "TermsRule" } as const;
const plain = (v: unknown) => JSON.parse(JSON.stringify(v ?? null));

/** Clauses, templates and rules share one life: prepared, approved, in force, changed under approval, switched off, archived. Every step is kept. */
@Injectable()
export class TermsLibraryService {
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotifyService) {}
  private tid(u: AuthUser) { return u.tenantId as string; }
  nameOf = (kind: TermsKind, r: Row) => (kind === "CLAUSE" ? (r as TermsDoc).title : (r as TermsTemplate).name);
  // The three tables have the same columns for everything that is done here.
  private table(db: Prisma.TransactionClient, kind: TermsKind) { return (kind === "CLAUSE" ? db.termsDoc : kind === "TEMPLATE" ? db.termsTemplate : db.termsRule) as unknown as { findFirst(a: object): Promise<Row | null>; findMany(a: object): Promise<Row[]>; create(a: object): Promise<Row>; update(a: object): Promise<Row>; updateMany(a: object): Promise<{ count: number }> }; }
  async one(u: AuthUser, kind: TermsKind, id: string) { const r = await this.table(this.prisma, kind).findFirst({ where: { id, tenantId: this.tid(u) } }); if (!r) throw new NotFoundException(`${LABEL[kind][0].toUpperCase()}${LABEL[kind].slice(1)} not found`); return r; }

  private async record(db: Prisma.TransactionClient, u: AuthUser, kind: TermsKind | "SETTINGS", r: { id: string; ref?: string | null; name: string; version: number }, action: string, o: { before?: unknown; after?: unknown; reason?: string | null } = {}) {
    await db.termsChange.create({ data: { tenantId: this.tid(u), kind, itemId: r.id, ref: r.ref ?? null, name: r.name, action, version: r.version, before: o.before === undefined ? undefined : plain(o.before), after: o.after === undefined ? undefined : plain(o.after), reason: o.reason || null, byId: u.id } });
  }
  private info(kind: TermsKind, r: Row) { return { id: r.id, ref: r.ref, name: this.nameOf(kind, r), version: r.version }; }

  /** Only what this kind of document may say, and only entries of this organisation. */
  private async check(u: AuthUser, kind: TermsKind, b: Record<string, unknown>, id?: string) {
    const tenantId = this.tid(u), aud = (b.audience ?? "CLIENT") as TermsAudience; const wrong = whenProblem(b.when as TermsGroup | null); if (wrong) throw new BadRequestException(wrong);
    if (b.effectiveFrom && b.effectiveTo && new Date(b.effectiveTo as string) < new Date(b.effectiveFrom as string)) throw new BadRequestException("The expiry date is before the effective date");
    if (kind === "CLAUSE") {
      const words = `${b.title}\n${b.body}`, own = (await termsSettings(this.prisma, tenantId)).variables; const known = new Set([...(aud === "VENDOR" ? VENDOR_VARIABLES : TERMS_VARIABLES), ...own].map((v) => v.key));
      const strange = termsVariablesIn(words).filter((k) => !known.has(k));
      if (strange.length) throw new BadRequestException(aud === "VENDOR" && strange.some((k) => TERMS_VARIABLES.some((v) => v.key === k)) ? `Vendor clauses cannot use ${strange.map((k) => `{{${k}}}`).join(", ")}: vendors never see client details.` : `Unknown variable: ${strange.map((k) => `{{${k}}}`).join(", ")}`);
      if (hasPlaceholder(words.replace(/\{\{\s*[A-Za-z0-9_]+\s*\}\}/g, ""))) throw new BadRequestException("A variable is not complete. Write it as {{name}}.");
      if (b.clientId && !(await this.prisma.company.findFirst({ where: { id: b.clientId as string, tenantId }, select: { id: true } }))) throw new BadRequestException("Client not found");
    }
    const refs = [...new Set([...((b.replaces ?? []) as string[]), ...((b.include ?? []) as string[]), ...((b.exclude ?? []) as string[]), ...((b.clauses ?? []) as { id: string }[]).map((c) => c.id)])];
    if (id && refs.includes(id)) throw new BadRequestException("A clause cannot replace itself");
    if (refs.length && (await this.prisma.termsDoc.count({ where: { id: { in: refs }, tenantId, audience: aud } })) !== refs.length) throw new BadRequestException(`Choose only ${TERMS_AUDIENCES[aud].toLowerCase().slice(0, -1)} clauses of your library`);
    if (kind === "RULE") { const both = ((b.include ?? []) as string[]).find((x) => ((b.exclude ?? []) as string[]).includes(x)); if (both) throw new BadRequestException("The same clause cannot be included and left out"); }
  }

  /** Mandatory clauses, and everything that makes a clause mandatory or replaces one, belong to people with the right to publish. */
  private locked(u: AuthUser, kind: TermsKind, r: Row | null, b: Record<string, unknown>) {
    if (kind !== "CLAUSE" || mayDo(u, "terms", "approve")) return;
    if ((r as TermsDoc | null)?.mandatory) throw new ForbiddenException("This clause is mandatory and locked");
    if (b.mandatory) throw new ForbiddenException("Only full access can create mandatory clauses");
  }

  async create(u: AuthUser, kind: TermsKind, body: unknown) {
    const b = parse(SCHEMA[kind], body) as Record<string, unknown>, { ask, reason } = parse(EXTRA, body ?? {}); const tenantId = this.tid(u); await ensureTerms(this.prisma, tenantId);
    if (kind === "CLAUSE" && ["vendor", "procurement"].includes(b.category as string)) b.audience = "VENDOR";
    await this.check(u, kind, b); this.locked(u, kind, null, b);
    const r = await this.prisma.$transaction(async (tx) => {
      const [ref] = await termsRef(tx, tenantId, kind); const row = await this.table(tx, kind).create({ data: { ...this.data(b), tenantId, ref, createdById: u.id, updatedById: u.id, status: ask ? "PENDING" : "DRAFT" } });
      await this.record(tx, u, kind, this.info(kind, row), "CREATED", { after: b, reason }); return row;
    });
    await this.audit.log(u, "terms.created", { entityType: ENTITY[kind], entityId: r.id, details: { ref: r.ref, name: this.nameOf(kind, r) } }); if (ask) await this.tell(u, kind, r);
    return r;
  }
  /** JSON columns need an explicit null. */
  private data(b: Record<string, unknown>) { const { when: w, ...rest } = b; return { ...rest, ...(w === undefined ? {} : { when: w ?? { match: "all", items: [] } }) }; }

  /** A change of something published waits as a draft, and what is published stays in force until the change is approved. */
  async update(u: AuthUser, kind: TermsKind, id: string, body: unknown) {
    const r = await this.one(u, kind, id); if (r.archivedAt) throw new ConflictException("Restore it from the archive before you change it");
    const sent = new Set(Object.keys((body ?? {}) as object)), { ask, reason } = parse(EXTRA, body ?? {}); const partial = parse(SCHEMA[kind].partial() as z.ZodType, body) as Record<string, unknown>; const b = Object.fromEntries(Object.entries(partial).filter(([k]) => sent.has(k)));
    const draft = r.draft as unknown as TermsDraft | null, base = { ...(r as unknown as Record<string, unknown>), ...(draft?.changes ?? {}) };
    this.locked(u, kind, r, b); await this.check(u, kind, { ...base, ...b }, id);
    const now = r as unknown as Record<string, unknown>, same = (k: string, v: unknown) => JSON.stringify(plain(v)) === JSON.stringify(plain(now[k] ?? (k === "when" ? null : now[k]))) || (k === "when" && !(v as TermsGroup | null)?.items?.length && !(now.when as TermsGroup | null)?.items?.length);
    const changes = Object.fromEntries(Object.entries({ ...(draft?.changes ?? {}), ...b }).filter(([k, v]) => !same(k, v)));
    if (r.status !== "APPROVED") {
      const row = await this.prisma.$transaction(async (tx) => { const x = await this.table(tx, kind).update({ where: { id }, data: { ...this.data(b), updatedById: u.id, status: ask ? "PENDING" : "DRAFT" } }); if (Object.keys(changes).length) await this.record(tx, u, kind, this.info(kind, x), "CHANGED", { before: this.only(now, changes), after: changes, reason }); return x; });
      await this.audit.log(u, "terms.updated", { entityType: ENTITY[kind], entityId: id, details: { fields: Object.keys(changes) } }); if (ask) await this.tell(u, kind, row); return row;
    }
    if (!Object.keys(changes).length) { if (draft) await this.clear(this.prisma, kind, id); return this.one(u, kind, id); }
    if (reason.length < 3 && !draft) throw new BadRequestException({ message: "Say why the published text changes", fields: [{ path: "reason", message: "Required" }] });
    const next: TermsDraft = { changes: plain(changes), reason: reason || draft!.reason, byId: u.id, at: new Date().toISOString(), asked: ask };
    const row = await this.prisma.$transaction(async (tx) => { const x = await this.table(tx, kind).update({ where: { id }, data: { draft: next as object, updatedById: u.id } }); await this.record(tx, u, kind, { ...this.info(kind, x), version: r.version + 1 }, ask ? "SUBMITTED" : "CHANGED", { before: this.only(now, changes), after: changes, reason: next.reason }); return x; });
    await this.audit.log(u, "terms.updated", { entityType: ENTITY[kind], entityId: id, details: { fields: Object.keys(changes), newVersion: true, reason: next.reason } }); if (ask) await this.tell(u, kind, row);
    return row;
  }
  /** The waiting change is gone: approved, refused or typed back. */
  private clear(db: Pick<Prisma.TransactionClient, "termsDoc" | "termsTemplate" | "termsRule">, kind: TermsKind, id: string) { const a = { where: { id }, data: { draft: Prisma.DbNull } }; return kind === "CLAUSE" ? db.termsDoc.update(a) : kind === "TEMPLATE" ? db.termsTemplate.update(a) : db.termsRule.update(a); }
  private only(from: Record<string, unknown>, keys: object) { return Object.fromEntries(Object.keys(keys).map((k) => [k, from[k] ?? null])); }

  private async tell(u: AuthUser, kind: TermsKind, r: Row) {
    await this.notify.send((await this.notify.superAdmins(this.tid(u))).filter((x) => x !== u.id), { category: "approval", type: "terms.approval", params: { name: `${r.ref} ${this.nameOf(kind, r)}` }, link: "/terms?tab=approvals", tenantId: this.tid(u) }).catch(() => undefined);
  }
  async ask(u: AuthUser, kind: TermsKind, id: string) {
    const r = await this.one(u, kind, id), draft = r.draft as unknown as TermsDraft | null; if (r.status === "APPROVED" && !draft) throw new ConflictException("There is no change to approve"); this.locked(u, kind, r, {});
    await this.prisma.$transaction(async (tx) => { await this.table(tx, kind).update({ where: { id }, data: r.status === "APPROVED" ? { draft: { ...draft, asked: true } as object } : { status: "PENDING" } }); await this.record(tx, u, kind, this.info(kind, r), "SUBMITTED", { reason: draft?.reason }); });
    await this.tell(u, kind, r); return this.one(u, kind, id);
  }

  /** Publishes it. The person who wrote a sensitive text may be asked to leave this to somebody else. */
  async approve(u: AuthUser, kind: TermsKind, id: string, comment = "") {
    const r = await this.one(u, kind, id), draft = r.draft as unknown as TermsDraft | null; if (r.archivedAt) throw new ConflictException("Restore it from the archive first"); if (r.status === "APPROVED" && !draft) return r;
    const merged = { ...(r as unknown as Record<string, unknown>), ...(draft?.changes ?? {}) }; await this.check(u, kind, merged, id);
    const s = await termsSettings(this.prisma, this.tid(u)), author = draft?.byId ?? r.updatedById ?? r.createdById;
    if (s.secondPerson && author === u.id && this.sensitive(kind, merged, s)) throw new ForbiddenException("Your organisation asks for a second person here. Somebody else with the right to publish has to approve this change.");
    const version = draft ? r.version + 1 : r.version, clause = kind === "CLAUSE" ? (r as TermsDoc) : null;
    const row = await this.prisma.$transaction(async (tx) => {
      const n = await this.table(tx, kind).updateMany({ where: { id, updatedAt: r.updatedAt }, data: { ...(draft ? this.data(this.dates(draft.changes)) : {}), status: "APPROVED", version, approvedById: u.id, approvedAt: new Date(), ...(clause && draft ? { versions: [...(clause.versions as object[]), { version: r.version, title: clause.title, body: clause.body, at: new Date() }] as object } : {}) } });
      if (!n.count) throw new ConflictException("Somebody just changed it. Reload and read it again."); await this.clear(tx, kind, id);
      await this.record(tx, u, kind, { ...this.info(kind, r), name: this.nameOf(kind, merged as unknown as Row), version }, "APPROVED", { before: draft ? this.only(r as unknown as Record<string, unknown>, draft.changes) : undefined, after: draft?.changes, reason: [draft?.reason, comment].filter(Boolean).join(" / ") });
      return this.table(tx, kind).findFirst({ where: { id } });
    });
    await this.audit.log(u, "terms.approved", { entityType: ENTITY[kind], entityId: id, details: { ref: r.ref, version, author } }); return row as Row;
  }
  private dates(c: Record<string, unknown>) { return Object.fromEntries(Object.entries(c).map(([k, v]) => [k, ["effectiveFrom", "effectiveTo"].includes(k) && v ? new Date(v as string) : v])); }
  private sensitive(kind: TermsKind, r: Record<string, unknown>, s: TermsSettings) { return kind === "CLAUSE" ? !!r.mandatory || (s.sensitive ?? SENSITIVE_SECTIONS).includes(r.section as string) : true; }

  async reject(u: AuthUser, kind: TermsKind, id: string, comment: string) {
    const r = await this.one(u, kind, id), draft = r.draft as unknown as TermsDraft | null; if (r.status === "APPROVED" && !draft) throw new ConflictException("There is no change to decide");
    await this.prisma.$transaction(async (tx) => { if (draft) await this.clear(tx, kind, id); else await this.table(tx, kind).update({ where: { id }, data: { status: "DRAFT" } }); await this.record(tx, u, kind, this.info(kind, r), "REJECTED", { after: draft?.changes, reason: comment }); });
    await this.audit.log(u, "terms.rejected", { entityType: ENTITY[kind], entityId: id, details: { ref: r.ref, comment } });
    const to = draft?.byId ?? r.updatedById; if (to && to !== u.id && to !== "system") await this.notify.send([to], { category: "approval", type: "terms.rejected", params: { name: `${r.ref} ${this.nameOf(kind, r)}`, comment }, link: "/terms", tenantId: this.tid(u) }).catch(() => undefined);
    return this.one(u, kind, id);
  }

  async active(u: AuthUser, kind: TermsKind, id: string, on: boolean) {
    const r = await this.one(u, kind, id); if (r.active === on) return r;
    await this.prisma.$transaction(async (tx) => { await this.table(tx, kind).update({ where: { id }, data: { active: on } }); await this.record(tx, u, kind, this.info(kind, r), on ? "SWITCHED_ON" : "SWITCHED_OFF"); });
    await this.audit.log(u, on ? "terms.switched_on" : "terms.switched_off", { entityType: ENTITY[kind], entityId: id, details: { ref: r.ref } }); return this.one(u, kind, id);
  }
  async duplicate(u: AuthUser, kind: TermsKind, id: string) {
    const r = (await this.one(u, kind, id)) as unknown as Record<string, unknown>; const shape = SCHEMA[kind].shape as Record<string, unknown>; const copy = Object.fromEntries(Object.keys(shape).map((k) => [k, r[k]])); const n = kind === "CLAUSE" ? "title" : "name";
    return this.create(u, kind, { ...copy, [n]: `${String(r[n]).slice(0, 150)} (copy)`, ...(kind === "CLAUSE" ? { mandatory: mayDo(u, "terms", "approve") && !!r.mandatory, replaces: [], sortOrder: r.sortOrder } : {}), ...(kind === "TEMPLATE" ? { fallback: false } : {}), reason: `Copy of ${r.ref}` });
  }
  /** Templates and rules. Clauses go through the archive that all records share. */
  async archive(u: AuthUser, kind: "TEMPLATE" | "RULE", id: string, on: boolean) {
    const r = await this.one(u, kind, id); if (!!r.archivedAt === on) return r; if (r.status === "APPROVED" && on && !mayDo(u, "terms", "approve")) throw new ForbiddenException("Published templates and rules can only be archived by somebody who may publish them");
    await this.prisma.$transaction(async (tx) => { await this.table(tx, kind).update({ where: { id }, data: { archivedAt: on ? new Date() : null } }); await this.record(tx, u, kind, this.info(kind, r), on ? "ARCHIVED" : "RESTORED"); });
    await this.audit.log(u, on ? "terms.archived" : "terms.restored", { entityType: ENTITY[kind], entityId: id, details: { ref: r.ref } }); return this.one(u, kind, id);
  }
  /** Order of the clauses in the library, for those that come in by themselves. */
  async sort(u: AuthUser, list: string[]) { await this.prisma.$transaction(list.map((id, i) => this.prisma.termsDoc.updateMany({ where: { id, tenantId: this.tid(u) }, data: { sortOrder: i } }))); await this.audit.log(u, "terms.sorted", { details: { count: list.length } }); return { ok: true }; }

  /** Adds the pre-built clauses as drafts and leaves out titles that are there already. */
  async loadLibrary(u: AuthUser) {
    const tenantId = this.tid(u); await ensureTerms(this.prisma, tenantId); const have = new Set((await this.prisma.termsDoc.findMany({ where: { tenantId }, select: { category: true, title: true } })).map((e) => `${e.category}:${e.title.toLowerCase()}`)); const add = TERMS_LIBRARY.filter((t) => !have.has(`${t.category}:${t.title.toLowerCase()}`));
    if (add.length) await this.prisma.$transaction(async (tx) => { const refs = await termsRef(tx, tenantId, "CLAUSE", add.length); await tx.termsDoc.createMany({ data: add.map((t, i) => ({ tenantId, ref: refs[i], category: t.category, title: t.title, body: t.body, mandatory: !!t.mandatory, topics: (t.topics ?? {}) as object, audience: ["vendor", "procurement"].includes(t.category) ? "VENDOR" : "CLIENT", section: sectionOf(t.title), createdById: u.id, updatedById: u.id, sortOrder: 1000 + i })) }); });
    await this.audit.log(u, "terms.library_loaded", { details: { added: add.length } }); return { added: add.length };
  }

  async saveSettings(u: AuthUser, body: unknown) {
    const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Enter a colour like #2563EB").nullable(); const key = text(60).regex(/^[a-z][a-z0-9_]*$/, "Use small letters, digits and _ for the name of a variable");
    const areas = z.array(z.object({ key: text(80).min(1), name: text(120).min(2, "Give the industry a name"), active: z.boolean().optional(), services: z.array(z.object({ key: text(80).min(1), name: text(120).min(2, "Give the service a name"), active: z.boolean().optional() })).max(300) })).max(300);
    const b = parse(z.object({ attachFor: z.array(text(40)).max(20), required: z.boolean(), mayRemove: z.boolean(), inProposal: z.enum(["FULL", "SUMMARY", "NONE"]), sensitive: z.array(text(100)).max(60), secondPerson: z.boolean(), vendorFor: z.array(z.enum(["RFQ", "PO"])), areas: areas.nullable(), variables: z.array(z.object({ key, label: text(80).min(2), value: text(2000).default("") })).max(60),
      pdf: z.object({ theme: text(40).nullable(), from: color, to: color, accent: color, font: z.enum(["POPPINS", "DEJAVU"]), footer: text(200), notice: text(600), clientLogo: z.boolean(), title: text(80).min(3, "Give the document a title") }).partial() }).partial(), body);
    const before = await termsSettings(this.prisma, this.tid(u)); if (b.variables) { const taken = b.variables.find((v, i) => [...TERMS_VARIABLES, ...VENDOR_VARIABLES].some((x) => x.key === v.key) || b.variables!.findIndex((x) => x.key === v.key) !== i); if (taken) throw new BadRequestException(`The variable "${taken.key}" exists already`); }
    if (b.areas) for (const l of [b.areas, ...b.areas.map((a) => a.services)]) if (new Set(l.map((x) => x.key)).size !== l.length || new Set(l.map((x) => x.name.toLowerCase())).size !== l.length) throw new BadRequestException("Two entries have the same name");
    const next = { ...before, ...b, pdf: { ...before.pdf, ...(b.pdf ?? {}) } }; const keys = Object.fromEntries(Object.keys(b).map((k) => [k, true]));
    await this.prisma.$transaction(async (tx) => { await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${this.tid(u)} FOR UPDATE`; const t = await tx.tenant.findUniqueOrThrow({ where: { id: this.tid(u) }, select: { settings: true } }); await tx.tenant.update({ where: { id: this.tid(u) }, data: { settings: { ...(t.settings as object), terms: next } as object } }); await this.record(tx, u, "SETTINGS", { id: this.tid(u), name: "Settings", version: 1 }, "CHANGED", { before: this.only(before as unknown as Record<string, unknown>, keys), after: this.only(next as unknown as Record<string, unknown>, keys) }); });
    await this.audit.log(u, "terms.settings_changed", { details: { fields: Object.keys(b) } }); return next;
  }

  async history(u: AuthUser, o: { itemId?: string; kind?: string; page?: number }) {
    const where = { tenantId: this.tid(u), ...(o.itemId ? { itemId: o.itemId } : {}), ...(o.kind ? { kind: o.kind } : {}) }, size = 50; const [total, rows] = await Promise.all([this.prisma.termsChange.count({ where }), this.prisma.termsChange.findMany({ where, orderBy: { at: "desc" }, skip: (Math.max(1, o.page ?? 1) - 1) * size, take: size })]);
    const names = await this.people(rows.map((r) => r.byId)); return { total, size, items: rows.map((r) => ({ ...r, by: names.get(r.byId ?? "") ?? null })) };
  }
  async people(list: (string | null | undefined)[]) { return new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(list.filter(Boolean) as string[])] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name])); }
}
const sectionOf = (t: string) => ([[/payment|purchase order/i, "Payment Terms"], [/cancel/i, "Cancellation"], [/reschedul/i, "Postponement"], [/confidential/i, "Confidentiality"], [/privacy|consent/i, "Data Protection"], [/warranty/i, "Warranty"], [/scope/i, "Project Scope"], [/changes/i, "Project Changes"], [/deliver|quality|completes/i, "Deliverables"]] as [RegExp, string][]).find(([r]) => r.test(t))?.[1] ?? "Other Commercial Conditions";
