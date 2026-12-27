import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { CRITERION_KEYS, fxConvert, QUOTE_FIELDS, QUOTE_STAGES, quoteForm, quoteStage, sameQuotes, scoreQuotes, SCORE_WEIGHTS, vendorVerdict, weightsOf, type Criterion, type FxTable, type QuoteStage, type ScoreFacts, type ScoreWeights } from "@sampbidx/core";
import { can, type AuthUser } from "../common/context";
import { PrismaService } from "../common/prisma.service";
import { CostingService } from "../costing/costing.service";
import { VendorDeskController } from "../dashboards/vendor-desk.controller";
import { FxService } from "../fx/fx";

const INVITES = { include: { quotes: { orderBy: { version: "desc" as const } }, selections: { where: { cancelledAt: null } } }, orderBy: { sentAt: "asc" as const } };
export type BoardRequest = Prisma.VendorRfqGetPayload<{ include: { invites: typeof INVITES } }>;
export interface BoardBid { id: string; currency: string; quotedValue: Prisma.Decimal | null; pricingResult: Prisma.JsonValue }
type Details = { way?: string; fields?: Record<string, string>; files?: { id: string; kind: string }[] };
const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

/** All quotations of a bid in one form and one currency, whichever way they came: link, workspace, e-mail, phone or by hand. */
@Injectable()
export class QuoteBoard {
  constructor(private prisma: PrismaService, private costing: CostingService, private fx: FxService, private desk: VendorDeskController) {}

  requests(where: Prisma.VendorRfqWhereInput) { return this.prisma.vendorRfq.findMany({ where, include: { invites: INVITES }, orderBy: { createdAt: "desc" }, take: 500 }); }
  async weights(tenantId: string, r: Pick<BoardRequest, "evaluation">): Promise<{ name: string; weights: ScoreWeights }> {
    const own = r.evaluation as { name?: string; weights?: unknown }; if (own?.weights) return { name: own.name || "For this request", weights: weightsOf(own.weights) };
    const t = await this.prisma.evaluationTemplate.findFirst({ where: { tenantId, isDefault: true } }); return t ? { name: t.name, weights: weightsOf(t.weights) } : { name: "Balanced", weights: SCORE_WEIGHTS };
  }
  /** What the client pays before tax, for people who may see selling prices and margins. */
  clientPrice(u: AuthUser, bid: BoardBid): number | null | undefined { if (!can(u, "view_selling") || !can(u, "view_margins")) return undefined; const r = bid.pricingResult as { grandTotal?: string; taxTotal?: string } | null; return r?.grandTotal ? Number(r.grandTotal) - Number(r.taxTotal ?? 0) : num(bid.quotedValue?.toString()); }
  async shared(u: AuthUser, tenantId: string) { const [table, scores, limits] = await Promise.all([this.fx.table(tenantId), this.desk.scoresFor(u), this.costing.limits(tenantId)]); return { table, scores, minMargin: limits.minMargin }; }

  async build(u: AuthUser, bid: BoardBid, requests: BoardRequest[], weights: ScoreWeights, common?: { table: FxTable; scores: Map<string, number | null>; minMargin: number }, now = new Date()) {
    const tenantId = u.tenantId as string, { table, scores, minMargin } = common ?? (await this.shared(u, tenantId)); const all = requests.flatMap((r) => r.invites.map((i) => ({ r, i }))); const ids = all.map((x) => x.i.id), vendorIds = [...new Set(all.map((x) => x.i.vendorId))]; const compare = can(u, "vendor_compare");
    const [vendors, reviews, orders, files] = await Promise.all([
      this.prisma.company.findMany({ where: { id: { in: vendorIds } }, select: { id: true, code: true, name: true, logoUrl: true, country: true, vendorStatus: true, verifiedAt: true, qualityScore: true, contacts: { where: { status: "ACTIVE" }, select: { name: true, email: true, phone: true, whatsapp: true, isPrimary: true } } } }),
      this.prisma.quoteReview.findMany({ where: { inviteId: { in: ids }, kind: "SCORE" }, orderBy: { at: "asc" } }), this.prisma.purchaseOrder.groupBy({ by: ["vendorId"], where: { tenantId, vendorId: { in: vendorIds }, status: { in: ["DELIVERED", "INVOICED", "PAID"] } }, _count: true }),
      this.prisma.attachment.findMany({ where: { id: { in: all.flatMap((x) => x.i.quotes.flatMap((q) => q.attachmentIds)) } }, select: { id: true, name: true, mime: true, size: true } }),
    ]);
    const into = (v: string | null | undefined, from: string) => (v === null || v === undefined ? null : from === bid.currency ? Number(v) : num(fxConvert(v, from, bid.currency, table)));
    const rows = all.map(({ r, i }) => {
      const v = vendors.find((x) => x.id === i.vendorId); const needs = (r.requirements as { country: string; sampleSize: number }[]).filter((n) => !i.countries.length || i.countries.includes(n.country)); const need = needs.reduce((a, n) => a + (n.sampleSize || 0), 0); const last = i.quotes[0]; const dueAt = i.dueAt ?? r.deadline;
      const versions = i.quotes.map((q) => {
        const f = this.costing.figures(q, r.requirements); const d = q.details as Details; const x = d.fields ?? {}; const lines = q.lines as { country: string; cpi?: string | null; setupFee?: string | null; feasible?: number | null; note?: string }[]; const net = f ? Math.round((into(f.net, q.currency) ?? NaN) * 100 + (into(f.additional, q.currency) ?? NaN) * 100) / 100 : null; const total = net === null || Number.isNaN(net) ? null : net; const stated = lines.filter((l) => l.feasible != null); const capacity = q.sampleAvailable ?? (stated.length ? stated.reduce((a, l) => a + (l.feasible ?? 0), 0) : null);
        return {
          id: q.id, code: q.code, version: q.version, at: q.createdAt, source: q.source, channel: q.channel, currency: q.currency, net: f?.net ?? null, additional: f?.additional ?? null, tax: f?.tax ?? null, gross: f?.gross ?? null, discount: q.discount?.toString() ?? null, taxPercent: q.taxPercent?.toString() ?? null, taxIncluded: q.taxIncluded, parts: f?.parts ?? [], /** In the currency of the bid, before tax, with all charges */ netInBid: total, grossInBid: f ? into(f.gross, q.currency) : null,
          perUnit: total !== null && need ? Math.round((total / need) * 100) / 100 : null, perCountry: lines.filter((l) => l.cpi).map((l) => ({ country: l.country, cpi: l.cpi as string, inBid: into(l.cpi, q.currency), setupFee: l.setupFee ?? null, feasible: l.feasible ?? null, note: l.note ?? null })), perService: (q.items as { service: string; country?: string | null; quantity: string; unitRate: string }[]).map((it) => ({ ...it, inBid: into(it.unitRate, q.currency) })),
          days: q.timelineDays ?? num(x.totalDays), feasible: x.feasibility ?? null, capacity, coverage: capacity !== null && need ? Math.min(100, Math.round((capacity / need) * 1000) / 10) : null, paymentTerms: q.paymentTerms, validUntil: q.validUntil, notes: q.notes, feasibilityNote: q.feasibilityNote, deliveryTimeline: q.deliveryTimeline, reference: q.reference, fields: x, files: q.attachmentIds.flatMap((id) => files.filter((y) => y.id === id)).map((y) => ({ ...y, kind: d.files?.find((z) => z.id === y.id)?.kind ?? "OTHER" })),
        };
      });
      const stage: QuoteStage = quoteStage({ requestStatus: r.status, status: i.status, phase: i.phase, sent: r.status !== "DRAFT" && (!!i.emailedAt || i.channel !== "EMAIL" || i.origin !== "DIRECTORY"), viewedAt: i.viewedAt, seenAt: i.seenAt, startedAt: i.startedAt, draftAt: i.draftAt, quotes: i.quotes.length, lastQuoteAt: last?.createdAt, revisionAskedAt: i.revisionAskedAt, evalStatus: i.evalStatus, evalAt: i.evalAt, dueAt, cancelled: !!i.cancelledAt, selected: i.selections.length > 0 || (i.status === "SELECTED" && r.status === "AWARDED") }, now);
      // Each colleague's latest marks count once.
      const latest = new Map<string, Partial<Record<Criterion, number>>>(); for (const w of reviews.filter((x) => x.inviteId === i.id)) latest.set(w.byId, w.scores as Partial<Record<Criterion, number>>); const marks: Partial<Record<Criterion, number>> = {}; for (const k of CRITERION_KEYS) { const given = [...latest.values()].map((m) => m?.[k]).filter((m): m is number => typeof m === "number"); if (given.length) marks[k] = Math.round((given.reduce((a, b) => a + b, 0) / given.length) * 10) / 10; }
      return { r, i, v, need, stage, dueAt, versions, marks };
    });
    const live = rows.filter((x) => x.versions.length && !["CANCELLED", "DECLINED"].includes(x.stage)); const at = (x: (typeof rows)[number]) => x.versions[0]; const twins = sameQuotes(live.map((x) => ({ id: x.i.id, net: at(x).net, currency: at(x).currency, days: at(x).days, files: at(x).files.map((f) => `${f.name}:${f.size}`) })));
    const done = new Map(orders.map((o) => [o.vendorId, o._count])); const facts = live.map((x): ScoreFacts => { const q = at(x); const adv = num(q.fields.advancePercent); return { id: x.i.id, net: q.netInBid, days: q.days, need: x.need, capacity: q.capacity, feasible: q.feasible, quality: x.v?.qualityScore ?? null, performance: scores.get(x.i.vendorId) ?? null, finished: done.get(x.i.vendorId) ?? 0, certifications: !!q.fields.certifications, process: !!q.fields.qualityProcess, documents: q.files.length, verified: !!x.v?.verifiedAt, advance: adv, marks: x.marks }; });
    const scored = new Map(scoreQuotes(facts, weights).map((s) => [s.id, s])); const prices = facts.map((f) => f.net).filter((x): x is number => x !== null && x > 0); const lowest = prices.length ? Math.min(...prices) : null, highest = prices.length ? Math.max(...prices) : null, average = prices.length ? Math.round((prices.reduce((a, b) => a + b, 0) / prices.length) * 100) / 100 : null; const clientPrice = this.clientPrice(u, bid);
    const out = rows.map((x) => {
      const q = x.versions[0], s = scored.get(x.i.id), f = facts.find((y) => y.id === x.i.id); const form = quoteForm(x.r.form); const asked = Object.keys(x.r.form as object).length > 0 && !!q && Object.keys(q.fields).length > 0;
      const verdict = f && q ? vendorVerdict({ net: f.net, lowest, average, priced: prices.length, clientPrice, minMargin, feasible: f.feasible, coverage: q.coverage, days: f.days, validUntil: q.validUntil, vendorStatus: x.v?.vendorStatus ?? "ACTIVE", finished: f.finished, performance: f.performance, quality: f.quality, score: s?.score ?? null, rank: s?.rank ?? null, sameAs: twins.filter((t) => t.ids.includes(x.i.id)).length, missing: asked ? QUOTE_FIELDS.filter((y) => form.fields[y.key] === "required" && !q.fields[y.key]).map((y) => y.label) : [] }, now) : null;
      return {
        id: x.i.id, requestId: x.r.id, requestRef: x.r.ref, vendor: { id: x.i.vendorId, name: x.v?.name ?? "Vendor", code: x.v?.code ?? "", logoUrl: x.v?.logoUrl ?? null, country: x.v?.country ?? null, status: x.v?.vendorStatus ?? "ACTIVE", verified: !!x.v?.verifiedAt, performance: compare ? scores.get(x.i.vendorId) ?? null : null, quality: compare ? x.v?.qualityScore ?? null : null, finished: done.get(x.i.vendorId) ?? 0 },
        contact: { name: x.i.contactName, email: x.i.email, phone: ((c) => c?.whatsapp ?? c?.phone ?? null)(x.v?.contacts.find((c) => c.email?.toLowerCase() === x.i.email.toLowerCase()) ?? x.v?.contacts.find((c) => c.isPrimary)) }, confirmed: x.i.confirmedInfo, origin: x.i.origin, channel: x.i.channel, stage: x.stage, /** Another vendor was selected. Nobody rejected this quotation. */ stageLabel: x.stage === "REJECTED" && x.i.evalStatus !== "REJECTED" && x.i.phase !== "REJECTED" ? "Not Selected" : QUOTE_STAGES[x.stage], preferred: x.i.evalStatus === "PREFERRED" && x.stage === "SHORTLISTED",
        times: { sent: x.i.emailedAt ?? (x.r.status === "DRAFT" || x.stage === "PREPARED" ? null : x.i.sentAt), opened: x.i.viewedAt, viewed: x.i.seenAt, started: x.i.startedAt, answered: x.i.respondedAt, reminded: x.i.lastReminderAt, due: x.dueAt, revisionUntil: x.i.revisionUntil }, declineReason: x.i.declineReason, need: x.need, versions: x.versions, score: compare ? s ?? null : null, marks: compare ? x.marks : {}, verdict: compare ? verdict : null,
        fromLowest: compare && q?.netInBid != null && lowest ? { amount: Math.round((q.netInBid - lowest) * 100) / 100, percent: Math.round(((q.netInBid - lowest) / lowest) * 1000) / 10 } : null,
      };
    });
    const n = (f: (x: (typeof out)[number]) => unknown) => out.filter(f).length; const active = out.filter((x) => x.stage !== "CANCELLED"); const best = [...scored.values()].find((s) => s.rank === 1); const top = best && out.find((x) => x.id === best.id);
    return {
      rows: out, twins: compare ? twins : [], stats: {
        invited: active.length, opened: n((x) => x.stage !== "CANCELLED" && (x.times.opened || x.versions.length)), started: n((x) => x.stage !== "CANCELLED" && (x.times.started || x.versions.length)), received: n((x) => x.stage !== "CANCELLED" && x.versions.length), pending: n((x) => ["PREPARED", "INVITED", "OPENED", "VIEWED", "IN_PROGRESS"].includes(x.stage)), declined: n((x) => x.stage === "DECLINED"), expired: n((x) => x.stage === "EXPIRED"), waiting: n((x) => x.vendor.status === "PENDING" && x.stage !== "CANCELLED"),
        lowest: compare ? lowest : null, highest: compare ? highest : null, average: compare ? average : null, withoutRate: live.filter((x) => at(x).net !== null && at(x).netInBid === null).length,
        recommended: compare && top ? { inviteId: top.id, vendor: top.vendor.name, score: best!.score } : null, selected: out.find((x) => x.stage === "SELECTED")?.vendor.name ?? null,
      }, clientPrice: compare ? clientPrice : undefined, minMargin,
    };
  }
}
export type Board = Awaited<ReturnType<QuoteBoard["build"]>>;
