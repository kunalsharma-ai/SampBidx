import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { createHash } from "crypto";
import type { Prisma } from "@prisma/client";
import {
  AREA_OF_STUDY, TERMS_VARIABLES, advanceFrom, countryByCode, fillTerms, hasPlaceholder, isPassed, resolveTerms, specParts, termsDiffer,
  type CompanyDetails, type Facts, type QuoteInput, type QuoteResult, type ResolvedClause, type TermsAudience, type TermsClause, type TermsGroup, type TermsInput, type TermsIssue, type TermsResult, type TermsRule, type TermsSettings, type TermsTemplate, type TermsTrace,
  type BidScope,
} from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import type { AuthUser } from "../common/context";
import { nextRef } from "../common/counters";
import { logoBytes } from "../documents/logo";
import { earlierTerms, statesPayment } from "../documents/terms";
import { drawTerms } from "./pdf";
import { ensureTerms } from "./seed";
import { termsAreas, termsSettings } from "./areas";

export const TERMS_BID = {
  client: { select: { id: true, name: true, country: true, industry: true, paymentTerms: true, logoUrl: true } }, rfq: { select: { ref: true, projectCategory: true, projectStartAt: true, spec: true } },
  countries: { select: { country: true, values: true }, orderBy: { country: "asc" } },
} satisfies Prisma.BidInclude;
export type TermsBid = Prisma.BidGetPayload<{ include: typeof TERMS_BID }>;
/** What is kept with the quotation about its terms. It is part of what the approval covers. */
export interface TermsPicks { termIds?: string[]; termTemplates?: string[]; termsFacts?: Record<string, string | null>; termValues?: Record<string, string>; termsBasis?: { revision: number; use: "ORIGINAL" | "UPDATED"; reason: string }; paymentTerms?: string }
/** The terms as they were when the quotation was submitted or approved. Never worked out again. */
export interface FrozenTerms { clauses: ResolvedClause[]; templates: TermsResult["templates"]; rules: TermsResult["rules"]; trace: TermsTrace[]; facts: Facts; at: string; basis?: { use: string; revision: number; reason?: string } | null; advancePercent: string | null }
export interface BidTermsState extends TermsResult { facts: Facts; values: Record<string, string>; settings: TermsSettings; /** The terms are fixed with the approval or a submitted version */ frozen: boolean; revision: { from: number; differs: boolean; use: string | null; reason: string | null } | null }

const OPEN = ["draft", "under_analysis", "procurement_pending", "quotation_prepared", "revised"];
const date = (d: Date | string) => new Date(d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const money = (v: string, currency: string) => `${currency} ${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const list = (v: (string | null | undefined)[]) => [...new Set(v.map((x) => x?.trim()).filter((x): x is string => !!x))];
/** Clauses from before the engine say with their category which bids they are for. */
const CATEGORY: Record<string, TermsGroup["items"]> = { quantitative: [{ fact: "studyType", op: "is", values: ["quantitative"] }], qualitative: [{ fact: "studyType", op: "is", values: ["qualitative"] }], mixed: [{ fact: "studyType", op: "is", values: ["mixed"] }], ...Object.fromEntries(["industry", "product", "service"].map((k) => [k, [{ fact: "studyType", op: "is" as const, values: ["other"] }]])), procurement: [{ fact: "document", op: "is", values: ["PO"] }] };
export const clauseWhen = (c: { category: string; clientId: string | null; when: unknown }): TermsGroup | null => {
  const items = [...(CATEGORY[c.category] ?? []), ...(c.clientId || c.category === "client" ? [{ fact: "client", op: "is" as const, values: [c.clientId ?? "-"] }] : []), ...((c.when as TermsGroup | null)?.items?.length ? [c.when as unknown as TermsGroup] : [])];
  return items.length ? (items.length === 1 && "items" in items[0] ? items[0] : { match: "all", items }) : null;
};

@Injectable()
export class TermsEngine {
  constructor(private prisma: PrismaService) {}

  // ---------------------------------------------------------------- the published library
  /** Published, switched on and in force today. `drafts` also takes what is still being prepared, for trying things out. */
  async library(tenantId: string, audience: TermsAudience, drafts = false) {
    await ensureTerms(this.prisma, tenantId); const now = new Date();
    const where = { tenantId, audience, archivedAt: null, active: true, ...(drafts ? {} : { status: "APPROVED" }), OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: now } }], AND: [{ OR: [{ effectiveTo: null }, { effectiveTo: { gte: new Date(+now - 86400_000) } }] }] };
    const [clauses, templates, rules] = await Promise.all([this.prisma.termsDoc.findMany({ where, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }), this.prisma.termsTemplate.findMany({ where }), this.prisma.termsRule.findMany({ where })]);
    const now2 = <T extends { draft: unknown }>(r: T): T => (drafts && r.draft ? { ...r, ...((r.draft as { changes?: object }).changes ?? {}) } : r);
    return {
      clauses: clauses.map(now2).map((c): TermsClause => ({ id: c.id, ref: c.ref ?? "", title: c.title, body: c.body, section: c.section, version: c.version, mandatory: c.mandatory, priority: c.priority, order: c.sortOrder, apply: c.apply as "AUTO" | "TEMPLATE", when: clauseWhen(c), topics: c.topics as Record<string, string>, replaces: c.replaces, clientId: c.clientId })),
      templates: templates.map(now2).map((t): TermsTemplate => ({ id: t.id, ref: t.ref, name: t.name, version: t.version, when: t.when as unknown as TermsGroup | null, priority: t.priority, fallback: t.fallback, clauses: t.clauses as unknown as TermsTemplate["clauses"] })),
      rules: rules.map(now2).map((r): TermsRule => ({ id: r.id, ref: r.ref, name: r.name, version: r.version, when: r.when as unknown as TermsGroup | null, priority: r.priority, include: r.include, exclude: r.exclude, set: r.set as TermsRule["set"], needsApproval: r.needsApproval })),
    };
  }

  // ---------------------------------------------------------------- facts and values of a bid
  bid(bidId: string) { return this.prisma.bid.findUniqueOrThrow({ where: { id: bidId }, include: TERMS_BID }); }

  facts(b: TermsBid): Facts {
    const picks = (b.quoteDetails ?? {}) as TermsPicks, own = picks.termsFacts ?? {}, spec = (b.rfq?.spec ?? {}) as Record<string, unknown>, master = (b.masterSpec ?? {}) as Record<string, unknown>;
    const parts = b.countries.flatMap((c) => specParts(c.country, c.values as Record<string, unknown>, b.category)).filter((p) => !isPassed(p.values.feasibility));
    const num = (k: string) => parts.map((p) => Number(p.values[k])).filter((n) => Number.isFinite(n) && n > 0); const one = (k: string) => (own[k] ? [own[k] as string] : []);
    const methods = list(parts.map((p) => String(p.values.methodology ?? ""))); const total = (b.pricingResult as QuoteResult | null)?.grandTotal;
    // A bid written before industries were chosen has no scope, and its column only holds the default.
    const chosen = b.scope ? b.industryKey : null;
    const ir = num("ir"), loi = num("loi"), size = num("sampleSize");
    return {
      studyType: b.category === "mixed" ? ["quantitative", "qualitative", "mixed"] : [b.category], industry: list([chosen ?? own.industry ?? AREA_OF_STUDY[b.category]]), service: b.serviceKeys.length ? b.serviceKeys : one("service"), product: b.productKeys.length ? b.productKeys : one("product"),
      projectType: list([b.rfq?.projectCategory]), methodology: methods.length ? methods : list([String(master.methodology ?? spec.methodology ?? "")]), clientIndustry: list([...(b.industry ?? "").split(","), b.client.industry]),
      country: b.countries.map((c) => c.country), clientCountry: list([b.client.country?.toUpperCase()]), currency: [b.currency], paymentTerms: list([picks.paymentTerms || b.client.paymentTerms]), pricingMethod: one("pricingMethod"), sampleType: one("sampleType"), client: [b.clientId],
      ir: ir.length ? [String(Math.min(...ir))] : [], loi: loi.length ? [String(Math.max(...loi))] : [], sampleSize: size.length ? [String(size.reduce((a, n) => a + n, 0))] : [], amount: total ? [String(total)] : [],
    };
  }

  async company(tenantId: string) {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true, branding: true } });
    const br = t.branding as { displayName?: string; logoUrl?: string; accent?: string } & CompanyDetails; return { ...br, name: br.displayName || t.name };
  }

  private async values(b: TermsBid, facts: Facts, settings: TermsSettings, rulePercent: string | null): Promise<Record<string, string>> {
    const picks = (b.quoteDetails ?? {}) as TermsPicks, input = b.pricingInput as QuoteInput | null; const [org, areas] = await Promise.all([this.company(b.tenantId), termsAreas(this.prisma, b.tenantId)]);
    const scope = b.scope as unknown as BidScope | null, area = scope ? { name: scope.industry.name, services: scope.services } : areas.find((a) => facts.industry.includes(a.key)); const advance = input ? input.advance : rulePercent ? { type: "percent" as const, value: rulePercent } : null; const range = (k: string, unit = "") => (facts[k]?.length ? `${facts[k][0]}${unit}` : "");
    return {
      ...Object.fromEntries(settings.variables.map((v) => [v.key, v.value])),
      client_name: b.client.name, company_name: org.name, project_name: b.title, rfq_id: b.rfq?.ref ?? b.ref, bid_id: b.ref, industry: area?.name ?? facts.industry[0] ?? "", service_category: facts.service.map((s) => area?.services.find((x) => x.key === s)?.name ?? s).join(", ") || facts.methodology.join(", "), methodology: facts.methodology.join(", "),
      country: facts.country.map((c) => countryByCode(c)?.name ?? c).join(", "), currency: b.currency, quotation_amount: facts.amount[0] ? money(facts.amount[0], b.currency) : "", payment_terms: facts.paymentTerms[0] ?? "",
      advance_percentage: advance ? (advance.type === "percent" ? `${Number(advance.value)}%` : money(String(advance.value), b.currency)) : "", project_start_date: b.rfq?.projectStartAt ? date(b.rfq.projectStartAt) : "", project_completion_date: "", quotation_validity: b.validUntil ? date(b.validUntil) : "",
      applicable_tax: (input?.taxes ?? []).map((t) => `${t.label} ${Number(t.rate)}%`).join(", "), ir: range("ir", "%"), loi: range("loi", " minutes"), sample_size: range("sampleSize"),
      // What somebody typed for this bid counts most.
      ...Object.fromEntries(Object.entries(picks.termValues ?? {}).filter(([, v]) => v.trim())),
    };
  }

  // ---------------------------------------------------------------- the terms of a bid
  /** Everything the panel, the PDFs and the checks need. Without `live` a submitted or approved quotation shows the terms it was submitted or approved with. */
  async forBid(b: TermsBid, o: { live?: boolean } = {}): Promise<BidTermsState> {
    const settings = await termsSettings(this.prisma, b.tenantId), facts = this.facts(b), picks = (b.quoteDetails ?? {}) as TermsPicks;
    const kept = o.live ? null : await this.frozen(b);
    if (kept) return { ...kept, issues: [], settings, values: {}, frozen: true, revision: kept.basis ? { from: kept.basis.revision, differs: true, use: kept.basis.use, reason: kept.basis.reason ?? null } : null };
    const [lib, exceptions, theirs] = await Promise.all([this.library(b.tenantId, "CLIENT"), this.prisma.termsException.findMany({ where: { tenantId: b.tenantId, bidId: b.id, status: "APPROVED" }, orderBy: { decidedAt: "asc" } }), this.clientTerms(b.tenantId, b.clientId)]);
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: exceptions.map((e) => e.decidedById as string) } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    const values = await this.values(b, facts, settings, advanceFrom(lib.rules, facts)); const labels = Object.fromEntries([...TERMS_VARIABLES, ...settings.variables].map((v) => [v.key, v.label]));
    const paid = b.pricingInput ? (b.pricingInput as unknown as QuoteInput).advance ?? null : undefined;
    const input: TermsInput = {
      ...lib, facts, values, labels, chosen: picks.termIds ?? null, extraTemplates: picks.termTemplates, clientTerms: theirs ? { id: theirs.id, title: `Terms for ${b.client.name}`, body: theirs.text as string } : null, ownPayment: picks.paymentTerms, required: settings.required,
      exceptions: exceptions.map((e) => ({ id: e.id, clauseId: e.clauseId, kind: e.kind as "CHANGE", title: e.title, body: e.body, section: e.section, approvedBy: names.get(e.decidedById ?? "") ?? null })), advance: paid === undefined ? undefined : paid && { type: paid.type, value: String(paid.value) },
    };
    const r = resolveTerms(input); const before = b.revision > 1 ? await this.prisma.quoteVersion.findFirst({ where: { bidId: b.id, revision: { lt: b.revision }, terms: { not: undefined }, event: { in: ["APPROVED", "SUBMITTED"] } }, orderBy: { number: "desc" }, select: { terms: true, revision: true } }) : null;
    const old = before?.terms as unknown as FrozenTerms | null; if (!before || !old?.clauses) return { ...r, facts, values, settings, frozen: false, revision: null };
    // A revised proposal: the terms the client already has, or the terms that are published now. That is a decision of a person.
    const differs = termsDiffer(old.clauses, r.clauses.filter((c) => c.on)); const choice = picks.termsBasis?.revision === b.revision ? picks.termsBasis : null; const state = { from: before.revision, differs, use: choice?.use ?? null, reason: choice?.reason ?? null };
    if (choice?.use === "ORIGINAL") {
      const clauses = old.clauses.map((c) => { if (c.uploaded) return c; const f = fillTerms(c.raw, values, labels); return { ...c, on: true, body: f.text, missing: f.missing }; }); const missing = list(clauses.flatMap((c) => c.missing));
      const issues = [...r.issues.filter((i) => ["ADVANCE", "OWN_PAYMENT"].includes(i.code)), ...(missing.length ? [{ code: "MISSING_VALUE" as const, block: true, text: `These values are missing: ${missing.map((k) => labels[k] ?? k).join(", ")}.`, variables: missing }] : [])];
      return { ...r, clauses, templates: old.templates, rules: old.rules, trace: old.trace, issues, facts, values, settings, frozen: false, revision: state };
    }
    const issues: TermsIssue[] = differs && !choice ? [...r.issues, { code: "REVISION", block: true, text: `The terms changed since revision ${before.revision}. Choose whether this revised quotation keeps the original terms or uses the updated ones.` }] : r.issues;
    return { ...r, issues, facts, values, settings, frozen: false, revision: state };
  }

  private async frozen(b: TermsBid): Promise<(FrozenTerms & Omit<TermsResult, "issues">) | null> {
    const snap = b.approvedSnapshot as { terms?: FrozenTerms; approvedAt?: string } | null;
    // A revised quotation still holds the earlier approval while it waits for the new one.
    if (snap && !OPEN.includes(b.status) && b.status !== "approval_pending") {
      if (snap.terms) return snap.terms;
      const rows = await earlierTerms(this.prisma, b.tenantId, b.category, b.clientId, { chosen: (b.quoteDetails as TermsPicks | null)?.termIds, ownPayment: statesPayment(b) });
      return { clauses: rows.map((r) => ({ id: r.id, ref: "", title: r.title, body: r.body, raw: r.body, section: "Terms", version: 1, mandatory: r.mandatory, scope: "ORGANISATION", from: [], on: true, missing: [], topics: {}, uploaded: r.uploaded })), templates: [], rules: [], trace: [], facts: this.facts(b), at: snap.approvedAt ?? "", advancePercent: null };
    }
    if (b.status !== "approval_pending") return null;
    const v = await this.prisma.quoteVersion.findFirst({ where: { bidId: b.id, event: "SUBMITTED_FOR_APPROVAL" }, orderBy: { number: "desc" }, select: { terms: true } });
    return (v?.terms as unknown as FrozenTerms | null) ?? null;
  }

  clientTerms(tenantId: string, clientId: string) { return this.prisma.clientDocument.findFirst({ where: { tenantId, companyId: clientId, kind: "TERMS", archivedAt: null, text: { not: null } }, orderBy: { createdAt: "desc" } }); }

  /** The terms to keep with a quotation that is submitted or approved. Refuses while anything still stands in the way. */
  async freeze(bidId: string): Promise<FrozenTerms> {
    const b = await this.bid(bidId), s = await this.forBid(b); const stop = s.issues.filter((i) => i.block);
    if (stop.length) throw new ConflictException({ message: `The terms and conditions are not complete. ${stop[0].text}`, terms: true, issues: stop });
    if (s.frozen) { const { clauses, templates, rules, trace, facts, advancePercent } = s; return { clauses, templates, rules, trace, facts, advancePercent, at: (await this.frozen(b))!.at, basis: s.revision ? { use: s.revision.use as string, revision: s.revision.from, reason: s.revision.reason ?? undefined } : null }; }
    return { clauses: s.clauses.filter((c) => c.on), templates: s.templates, rules: s.rules, trace: s.trace, facts: s.facts, advancePercent: s.advancePercent, at: new Date().toISOString(), basis: s.revision?.use ? { use: s.revision.use, revision: s.revision.from, reason: s.revision.reason ?? undefined } : null };
  }

  /** The advance payment the rules ask for. Null: no rule says anything, so the bidding rules of the organisation count. */
  async advancePercent(tenantId: string, bidId: string): Promise<string | null> {
    const b = await this.prisma.bid.findFirst({ where: { id: bidId, tenantId }, include: TERMS_BID }); if (!b) return null;
    return advanceFrom((await this.library(tenantId, "CLIENT")).rules, this.facts(b));
  }

  // ---------------------------------------------------------------- the PDF
  private async draw(tenantId: string, content: TermsContent, meta: { ref: string; version: number; issued: Date; preview?: boolean }, clientLogoUrl?: string | null) {
    const [settings, org] = await Promise.all([termsSettings(this.prisma, tenantId), this.company(tenantId)]); const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
    const theme = settings.pdf.theme ?? (t.settings as { pdfTheme?: string } | null)?.pdfTheme ?? null; const [company, client] = await Promise.all([logoBytes(this.prisma, tenantId, org.logoUrl), settings.pdf.clientLogo ? logoBytes(this.prisma, tenantId, clientLogoUrl) : null]);
    return { theme: theme ?? "", pdf: await drawTerms(content, { ...meta, theme, look: settings.pdf, company: org }, { company, client }) };
  }
  /** No text with an open placeholder ever leaves the house. */
  private clean(clauses: ResolvedClause[]) { const bad = clauses.find((c) => hasPlaceholder(c.body) || hasPlaceholder(c.title) || c.missing.length); if (bad) throw new ConflictException(`The terms cannot be sent: "${bad.title}" has a value that is not filled in.`); }

  private content(b: TermsBid, s: { clauses: ResolvedClause[]; templates: TermsResult["templates"]; rules: TermsResult["rules"]; facts: Facts }, area?: string, title = "Terms and Conditions"): TermsContent {
    return { audience: "CLIENT", title, party: b.client.name, project: b.title, refs: [["Bid", b.ref], ...(b.rfq?.ref && b.rfq.ref !== b.ref ? [["RFQ", b.rfq.ref] as [string, string]] : []), ...(b.revision > 1 ? [["Revision", String(b.revision)] as [string, string]] : [])], about: list([area, s.facts.methodology?.join(", ")]).join(" · "), clauses: s.clauses.filter((c) => c.on).map(({ id, ref, title: t, body, section, version, mandatory, exception, uploaded }) => ({ id, ref, title: t, body, section, version, mandatory, exception: exception ? { id: exception.id, kind: exception.kind } : null, uploaded })), templates: s.templates, rules: s.rules, facts: s.facts };
  }
  private async areaName(b: TermsBid, facts: Facts) { return (b.scope as unknown as BidScope | null)?.industry.name ?? (await termsAreas(this.prisma, b.tenantId)).find((a) => facts.industry?.includes(a.key))?.name; }

  /** The PDF as it would be now. Nothing is stored. */
  async preview(b: TermsBid) {
    const s = await this.forBid(b); const c = this.content(b, s, await this.areaName(b, s.facts), s.settings.pdf.title);
    return (await this.draw(b.tenantId, c, { ref: b.ref, version: 0, issued: new Date(), preview: true }, b.client.logoUrl)).pdf;
  }

  /** The design with the published terms of a study, for the settings. Nothing is stored. */
  async sample(tenantId: string, template?: string) {
    const vendor = !!template && (await this.prisma.termsTemplate.count({ where: { id: template, tenantId, audience: "VENDOR" } })) > 0, audience = vendor ? "VENDOR" as const : "CLIENT" as const;
    const lib = await this.library(tenantId, audience, true), settings = await termsSettings(this.prisma, tenantId), org = await this.company(tenantId); const t = lib.templates.find((x) => x.id === template);
    const facts: Facts = { industry: ["market-research"], studyType: ["qualitative"], methodology: ["Focus group (FGD)"] }; const chosen = t ? { ...lib, templates: [{ ...t, when: null, fallback: false }], rules: [], clauses: lib.clauses.map((c) => ({ ...c, apply: "TEMPLATE" as const, when: null })) } : lib;
    const r = resolveTerms({ ...chosen, facts, values: { company_name: org.name, ...(vendor ? { vendor_name: "Example Vendor" } : { client_name: "Example Client" }), project_name: "Example project", advance_percentage: `${advanceFrom(lib.rules, facts) ?? "50"}%`, currency: "USD" }, required: false });
    const content: TermsContent = { audience, title: settings.pdf.title, party: vendor ? "Example Vendor" : "Example Client", project: "Example project", refs: [[vendor ? "Request" : "Bid", vendor ? "RFQ-0000" : "BID-0000"]], about: t?.name ?? "", clauses: r.clauses, templates: r.templates, rules: r.rules, facts };
    return (await this.draw(tenantId, content, { ref: "Example", version: 0, issued: new Date(), preview: true })).pdf;
  }

  /**
   * The terms PDF of an approved quotation. The same terms give the same document; other terms, for example after a revision, give the next version.
   * Null when the quotation has no terms and the organisation allows that.
   */
  async document(u: Pick<AuthUser, "id">, bidId: string) {
    const b = await this.bid(bidId), s = await this.forBid(b);
    if (!s.frozen) { const stop = s.issues.filter((i) => i.block); if (stop.length) throw new ConflictException(`The terms and conditions are not complete. ${stop[0].text}`); }
    const on = s.clauses.filter((c) => c.on); if (!on.length) { if (s.settings.required) throw new ConflictException("The terms and conditions are missing. A quotation cannot be sent without them."); return null; }
    this.clean(on); return this.store(u, b.tenantId, { bidId, revision: b.revision }, this.content(b, s, await this.areaName(b, s.facts), s.settings.pdf.title), `${b.ref} Terms and Conditions`, b.client.logoUrl);
  }

  /** The terms PDF for a mail about a bid, or null when this kind of mail goes without it. */
  async forMail(u: Pick<AuthUser, "id">, bidId: string, purpose: string | null | undefined) { return (await this.goesWith(bidId, purpose)) ? this.document(u, bidId) : null; }
  /** Before a quotation is approved there are no terms to send: a mail that only asks something goes without them. */
  async goesWith(bidId: string, purpose: string | null | undefined) {
    const b = await this.prisma.bid.findUniqueOrThrow({ where: { id: bidId }, select: { tenantId: true, approvedSnapshot: true, status: true } });
    return !!b.approvedSnapshot && !OPEN.includes(b.status) && b.status !== "approval_pending" && (await termsSettings(this.prisma, b.tenantId)).attachFor.includes(purpose ?? "");
  }

  private async store(u: Pick<AuthUser, "id">, tenantId: string, of: { bidId?: string; inviteId?: string; revision: number }, content: TermsContent, name: string, clientLogoUrl?: string | null) {
    const settings = await termsSettings(this.prisma, tenantId), org = await this.company(tenantId);
    const hash = createHash("sha256").update(JSON.stringify([content.title, content.party, content.project, content.refs, content.about, content.clauses.map((c) => [c.title, c.body, c.section]), settings.pdf, org.logoUrl ?? null])).digest("hex");
    const where = { tenantId, ...(of.bidId ? { bidId: of.bidId } : { inviteId: of.inviteId }), audience: content.audience };
    const last = await this.prisma.termsDocument.findFirst({ where, orderBy: { version: "desc" } });
    if (last?.hash === hash) { const f = await this.prisma.attachment.findUnique({ where: { id: last.attachmentId } }); if (f) return { document: last, file: f }; }
    const version = (last?.version ?? 0) + 1, ref = await this.prisma.$transaction((tx) => nextRef(tx, tenantId, "terms_document", "TNC"));
    const { pdf, theme } = await this.draw(tenantId, content, { ref, version, issued: new Date() }, clientLogoUrl);
    const file = await this.prisma.attachment.create({ data: { tenantId, ownerId: u.id, scope: "documents", name: `${name} v${version}.pdf`, mime: "application/pdf", size: pdf.length, data: new Uint8Array(pdf) } });
    const document = await this.prisma.termsDocument.create({ data: { tenantId, ref, audience: content.audience, bidId: of.bidId ?? null, inviteId: of.inviteId ?? null, revision: of.revision, version, content: content as object, hash, theme, attachmentId: file.id, createdById: u.id } });
    return { document, file };
  }

  // ---------------------------------------------------------------- vendors
  /** Vendor terms for one request or purchase order. Client terms, client names and client values are out of reach here: only vendor clauses are read. */
  async vendor(tenantId: string, inviteId: string, kind: "RFQ" | "PO") {
    const inv = await this.prisma.vendorInvite.findFirstOrThrow({ where: { id: inviteId, tenantId }, include: { vendorRfq: true } });
    const [lib, settings, org, company, po] = await Promise.all([this.library(tenantId, "VENDOR"), termsSettings(this.prisma, tenantId), this.company(tenantId), this.prisma.company.findUnique({ where: { id: inv.vendorId }, select: { name: true, country: true } }), kind === "PO" ? this.prisma.purchaseOrder.findFirst({ where: { tenantId, inviteId }, orderBy: { createdAt: "desc" } }) : null]);
    const countries = inv.countries.length ? inv.countries : [...new Set((inv.vendorRfq.requirements as { country?: string }[]).map((r) => r.country).filter(Boolean) as string[])];
    const facts: Facts = { document: [kind], vendor: [inv.vendorId], country: countries, clientCountry: [], currency: list([po?.currency]), methodology: list([inv.vendorRfq.methodology]) };
    const values = { ...Object.fromEntries(settings.variables.map((v) => [v.key, v.value])), vendor_name: company?.name ?? "", company_name: org.name, request_id: inv.vendorRfq.ref, project_name: inv.vendorRfq.title, country: countries.map((c) => countryByCode(c)?.name ?? c).join(", "), currency: po?.currency ?? "", response_deadline: date(inv.dueAt ?? inv.vendorRfq.deadline), po_number: po?.ref ?? "", po_amount: po ? money(po.total.toString(), po.currency) : "" };
    const r = resolveTerms({ ...lib, facts, values, required: false });
    const content: TermsContent = { audience: "VENDOR", title: settings.pdf.title, party: company?.name ?? "", project: inv.vendorRfq.title, refs: [["Request", inv.vendorRfq.ref], ...(po ? [["Purchase order", po.ref] as [string, string]] : [])], about: list([inv.vendorRfq.methodology]).join(""), clauses: r.clauses.map(({ id, ref, title, body, section, version, mandatory }) => ({ id, ref, title, body, section, version, mandatory })), templates: r.templates, rules: r.rules, facts };
    return { ...r, settings, content };
  }
  /** Null while the organisation has published no vendor terms, does not send them with this kind of mail, or something in them is open. */
  async vendorDocument(userId: string, tenantId: string, inviteId: string, kind: "RFQ" | "PO") {
    const v = await this.vendor(tenantId, inviteId, kind); if (!v.settings.vendorFor.includes(kind) || !v.clauses.length) return null;
    if (v.issues.some((i) => i.block)) throw new ConflictException(`The vendor terms are not complete. ${v.issues.find((i) => i.block)!.text}`);
    this.clean(v.clauses); return this.store({ id: userId }, tenantId, { inviteId, revision: 1 }, v.content, `${v.content.refs[v.content.refs.length - 1][1]} Vendor Terms and Conditions`);
  }

  async documents(where: Prisma.TermsDocumentWhereInput) {
    const rows = await this.prisma.termsDocument.findMany({ where, orderBy: { version: "desc" }, take: 200 }); if (!rows.length) return [];
    const mails = await this.prisma.emailLog.findMany({ where: { tenantId: rows[0].tenantId, attachmentIds: { hasSome: rows.map((r) => r.attachmentId) } }, select: { id: true, attachmentIds: true, to: true, subject: true, status: true, sentAt: true, createdAt: true, purpose: true }, orderBy: { createdAt: "desc" }, take: 200 });
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.createdById) } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    return rows.map((r) => ({ id: r.id, ref: r.ref, version: r.version, revision: r.revision, attachmentId: r.attachmentId, createdAt: r.createdAt, createdBy: names.get(r.createdById) ?? null, clauses: (r.content as unknown as TermsContent).clauses, templates: (r.content as unknown as TermsContent).templates, mails: mails.filter((m) => m.attachmentIds.includes(r.attachmentId)).map(({ attachmentIds: _a, ...m }) => m) }));
  }
  async find(tenantId: string, id: string) { const d = await this.prisma.termsDocument.findFirst({ where: { id, tenantId } }); if (!d) throw new NotFoundException("Document not found"); return d; }
}

export interface TermsContent {
  audience: TermsAudience; title: string; party: string; project: string; refs: [string, string][]; about: string; clauses: { id: string; ref: string; title: string; body: string; section: string; version: number; mandatory: boolean; exception?: { id: string; kind: string } | null; uploaded?: boolean }[];
  templates: { id: string; ref: string; name: string; version: number }[]; rules: { id: string; ref: string; name: string; version: number }[]; facts: Facts;
}
