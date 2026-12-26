import { Injectable, Logger } from "@nestjs/common";
import { Prisma, type PartnerStanding } from "@prisma/client";
import {
  biState, classify, clientFigures, costIndex, countryByCode, DEFAULT_CLIENT_RULES, DEFAULT_VENDOR_RULES, holds, partnerScore, periodStart, rankOf, settle, stageFromBids, toBase, vendorFigures,
  type ClientCase, type Figures, type FxTable, type PartnerRules, type PartnerSide, type Reason, type Verdict, type VendorRecords, type VendorRules, type VendorScore,
} from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { FxService } from "../fx/fx";
import { lineTotal } from "../dashboards/vendor-desk.service";
import { NotifyService } from "../notifications/notify.service";

export interface Partner {
  id: string; code: string; name: string; type: string; logoUrl: string | null; website: string | null; country: string | null; region: string | null; city: string | null; currency: string; paymentTerms: string | null; industry: string | null; category: string | null;
  services: string[]; countriesCovered: string[]; ownerId: string | null; status: string; verifiedAt: Date | null; verifiedById: string | null; createdAt: Date; contact: { name: string; email: string | null; phone: string | null } | null;
}
export interface StoredVerdict { reasons: Reason[]; next: Verdict["next"]; score?: Omit<VendorScore, "score"> & { base: number | null } }
export interface Known { partner: Partner; figures: Figures; verdict: StoredVerdict; standing: PartnerStanding; cases: ClientCase[]; records: VendorRecords | null }
export interface Snapshot { print: string; at: number; now: Date; base: string; fx: FxTable; /** Currencies without an exchange rate. Their amounts are left out, never guessed. */ missing: string[]; rules: { CLIENT: PartnerRules; VENDOR: VendorRules }; CLIENT: Map<string, Known>; VENDOR: Map<string, Known> }
type Move = { side: PartnerSide; id: string; name: string; ownerId: string | null; from: string | null; to: string | null; moved: "UP" | "DOWN" };

const KEEP = 10 * 60_000, SLOTS = 20; const TYPES = { CLIENT: ["CLIENT", "BOTH", "PROSPECT", "PARTNER"], VENDOR: ["VENDOR", "BOTH"] } as const;
export const sideTypes = (s: PartnerSide) => ({ in: [...TYPES[s]] }); const isSide = (s: PartnerSide, type: string) => (TYPES[s] as readonly string[]).includes(type);
const DONE = ["DELIVERED", "INVOICED", "PAID"], GONE = ["CANCELLED", "DECLINED"], WON = ["won", "partially_won", "converted_to_project"];
const day = (v: unknown) => { const d = new Date(String(v ?? "")); return isNaN(+d) ? null : d; };

/** Works out class, score and figures of every client and vendor from requests, bids, projects, vendor requests and orders, and keeps the history of every change. */
@Injectable()
export class PartnersService {
  private log = new Logger("Partners"); private kept = new Map<string, Snapshot>(); private busy = new Map<string, Promise<Snapshot>>();
  constructor(private prisma: PrismaService, private fx: FxService, private notify: NotifyService) {}

  async rules(tenantId: string): Promise<Snapshot["rules"]> {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } }); const s = (t.settings as { partnerRules?: { CLIENT?: PartnerRules; VENDOR?: VendorRules } }).partnerRules ?? {};
    return { CLIENT: { ...DEFAULT_CLIENT_RULES, ...s.CLIENT }, VENDOR: { ...DEFAULT_VENDOR_RULES, ...s.VENDOR } };
  }

  /** Changes whenever a record behind the figures changes, so a class is up to date the moment somebody looks. */
  private async print(tenantId: string) {
    const [r] = await this.prisma.$queryRaw<{ p: string }[]>`SELECT concat_ws('|',
      (SELECT concat(count(*), max("updatedAt")) FROM "Rfq" WHERE "tenantId" = ${tenantId}), (SELECT concat(count(*), max("updatedAt")) FROM "Bid" WHERE "tenantId" = ${tenantId}), (SELECT concat(count(*), max("updatedAt")) FROM "ProjectTracking" WHERE "tenantId" = ${tenantId}),
      (SELECT concat(count(*), count("respondedAt"), max("respondedAt"), max("dueAt"), count(*) FILTER (WHERE status = 'SELECTED')) FROM "VendorInvite" WHERE "tenantId" = ${tenantId}), (SELECT concat(count(*), max("updatedAt")) FROM "VendorRfq" WHERE "tenantId" = ${tenantId}), (SELECT concat(count(*), max("createdAt")) FROM "VendorQuote" WHERE "tenantId" = ${tenantId}),
      (SELECT concat(count(*), max("updatedAt")) FROM "PurchaseOrder" WHERE "tenantId" = ${tenantId}), (SELECT concat(count(*), max("updatedAt")) FROM "Company" WHERE "tenantId" = ${tenantId}), (SELECT concat(count(*), count("decidedAt"), max("decidedAt")) FROM "VendorEvaluation" WHERE "tenantId" = ${tenantId}),
      (SELECT concat(count(*), max("createdAt")) FROM "ExchangeRate" WHERE "tenantId" = ${tenantId}), (SELECT md5(concat(settings->'partnerRules', settings->'defaultCurrency')) FROM "Tenant" WHERE id = ${tenantId}), (SELECT concat(max("overrideAt"), max("adjustAt")) FROM "PartnerStanding" WHERE "tenantId" = ${tenantId}), (SELECT concat(count("attachmentId"), max("checkedAt")) FROM "CompanyLogo" WHERE "tenantId" = ${tenantId})) AS p`;
    return r.p;
  }

  /** The present figures of the organisation. Worked out again only when something changed. */
  async snapshot(tenantId: string, o: { atOnce?: boolean; now?: Date; force?: boolean } = {}): Promise<Snapshot> {
    const print = await this.print(tenantId); const old = this.kept.get(tenantId);
    if (!o.force && !o.atOnce && !o.now && old && old.print === print && Date.now() - old.at < KEEP) return old;
    const key = `${tenantId}|${print}`; const same = this.busy.get(key); if (same && !o.atOnce && !o.now) return same;
    const run = this.compute(tenantId, print, o).finally(() => { if (this.busy.get(key) === run) this.busy.delete(key); }); this.busy.set(key, run); const s = await run;
    this.kept.delete(tenantId); this.kept.set(tenantId, s); if (this.kept.size > SLOTS) this.kept.delete(this.kept.keys().next().value as string);
    return s;
  }
  forget(tenantId: string) { this.kept.delete(tenantId); }

  /** Reads the records. Nothing is written here, so it also serves the preview of changed rules. */
  async records(tenantId: string) {
    const fx = await this.fx.table(tenantId); const missing = new Set<string>();
    const money = (v: Prisma.Decimal | string | null | undefined, cur: string | null | undefined) => { if (v === null || v === undefined || v === "") return null; const x = toBase(v.toString(), cur ?? fx.base, fx); if (x === null && Number(v)) missing.add((cur ?? "").toUpperCase()); return x === null ? null : Number(x); };
    const quote = { id: true, status: true, currency: true, quotedValue: true, awardedValue: true, submittedAt: true, decidedAt: true, updatedAt: true } satisfies Prisma.BidSelect;
    const [companies, rfqs, alone, priced, tracked, invites, orders, evals, entries] = await Promise.all([
      this.prisma.company.findMany({ where: { tenantId, archivedAt: null }, select: { id: true, code: true, name: true, type: true, logoUrl: true, website: true, country: true, region: true, city: true, currency: true, paymentTerms: true, industry: true, clientCategory: true, services: true, specializations: true, countriesCovered: true, relationshipOwnerId: true, vendorStatus: true, verifiedAt: true, verifiedById: true, createdAt: true, contacts: { where: { status: "ACTIVE" }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], take: 1, select: { name: true, email: true, phone: true } } }, orderBy: { name: "asc" } }),
      this.prisma.rfq.findMany({ where: { tenantId, archivedAt: null, clientId: { not: null } }, select: { id: true, clientId: true, stage: true, receivedAt: true, submittedAt: true, closedAt: true, bids: { where: { archivedAt: null }, select: quote } } }),
      this.prisma.bid.findMany({ where: { tenantId, archivedAt: null, rfqId: null }, select: { ...quote, clientId: true, createdAt: true } }),
      this.prisma.$queryRaw<{ id: string; total: string | null }[]>`SELECT id, "pricingResult"->>'grandTotal' AS total FROM "Bid" WHERE "tenantId" = ${tenantId} AND "archivedAt" IS NULL AND "quotedValue" IS NULL AND "pricingResult" IS NOT NULL`,
      this.prisma.projectTracking.findMany({ where: { tenantId, bidId: { not: null }, OR: [{ externalId: { not: null } }, { pushStatus: "PUSHED" }] }, select: { bidId: true, state: true, currency: true, totalValue: true, paidAmount: true, outstandingAmount: true, externalCreatedAt: true, pushedAt: true, createdAt: true, lastUpdateAt: true } }),
      this.prisma.vendorInvite.findMany({ where: { tenantId, vendorRfq: { status: { not: "DRAFT" } } }, select: { id: true, vendorId: true, vendorRfqId: true, status: true, sentAt: true, respondedAt: true, dueAt: true, vendorRfq: { select: { deadline: true, status: true, requirements: true } }, quotes: { orderBy: { version: "asc" }, select: { createdAt: true, currency: true, lines: true, totalCost: true, additionalCharges: true, taxes: true } } } }),
      this.prisma.purchaseOrder.findMany({ where: { tenantId }, select: { vendorId: true, status: true, issuedAt: true, dueDate: true, total: true, currency: true, deliveries: true, history: true, updatedAt: true } }),
      this.prisma.vendorEvaluation.findMany({ where: { tenantId, status: "APPROVED" }, select: { vendorId: true, createdAt: true, quality: true, communication: true, compliance: true, feedback: true } }),
      this.prisma.revenueEntry.findMany({ where: { tenantId, voidedAt: null, kind: { in: ["INVOICED", "COLLECTED"] } }, select: { dealId: true, kind: true, day: true, amount: true, currency: true } }),
    ]);
    const ledger = new Map<string, NonNullable<ClientCase["ledger"]>>(); for (const e of entries) ledger.set(e.dealId, [...(ledger.get(e.dealId) ?? []), { kind: e.kind, day: e.day, amount: money(e.amount, e.currency) }]);
    const price = new Map(priced.map((p) => [p.id, p.total])), project = new Map(tracked.map((t) => [t.bidId as string, t])); const cases = new Map<string, ClientCase[]>(), vendors = new Map<string, VendorRecords>();
    type Quote = Prisma.BidGetPayload<{ select: typeof quote }>; const won = (q: Quote) => WON.includes(q.status);
    // Several quotations for one request count once, by the same rule as in the analytics: the won one, then the last one sent.
    const main = (l: Quote[]) => [...l].sort((a, b) => Number(won(b)) - Number(won(a)) || +(b.submittedAt ?? 0) - +(a.submittedAt ?? 0) || +b.updatedAt - +a.updatedAt)[0] as Quote | undefined;
    const add = (deal: string, client: string, stage: string, received: Date, sent: Date | null, closed: Date | null, q: Quote | undefined) => {
      const st = biState(stage); const result = st === "won" || st === "lost" ? st : st === "cancelled" || st === "rejected" ? "closed" as const : null; const p = q ? project.get(q.id) : undefined;
      const quoted = q ? money(q.quotedValue ?? (q.submittedAt ? price.get(q.id) : null), q.currency) : null;
      cases.set(client, [...(cases.get(client) ?? []), { ledger: ledger.get(deal), receivedAt: received, submittedAt: sent ?? q?.submittedAt ?? null, decidedAt: result === "won" || result === "lost" ? q?.decidedAt ?? closed : null, closedAt: closed, result, quoted, awarded: result === "won" && q ? (q.awardedValue === null ? quoted : money(q.awardedValue, q.currency)) : null,
        project: p && p.state !== "CANCELLED" ? { at: p.externalCreatedAt ?? p.pushedAt ?? p.createdAt, value: money(p.totalValue, p.currency ?? q!.currency), paid: money(p.paidAmount, p.currency ?? q!.currency), open: money(p.outstandingAmount, p.currency ?? q!.currency), updatedAt: p.lastUpdateAt } : null }]);
    };
    for (const r of rfqs) add(r.id, r.clientId as string, r.stage, r.receivedAt, r.submittedAt, r.closedAt, main(r.bids));
    for (const b of alone) add(b.id, b.clientId, stageFromBids("REGISTERED", [b.status]) ?? "REGISTERED", b.createdAt, b.submittedAt, b.decidedAt, b);

    const of = (id: string) => { let v = vendors.get(id); if (!v) { v = { requests: [], orders: [], evals: [], markedInactive: false }; vendors.set(id, v); } return v; };
    const rounds = new Map<string, { id: string; currency: string; total: number | null }[]>(); for (const i of invites) { const q = i.quotes.at(-1); if (!q) continue; const t = lineTotal(q, i.vendorRfq.requirements); rounds.set(i.vendorRfqId, [...(rounds.get(i.vendorRfqId) ?? []), { id: i.id, currency: q.currency, total: t === null ? null : Number(t) }]); }
    const cost = new Map([...rounds.values()].flatMap((l) => [...costIndex(l)]));
    for (const i of invites) of(i.vendorId).requests.push({ sentAt: i.sentAt, answeredAt: i.respondedAt, dueAt: i.dueAt ?? i.vendorRfq.deadline, quotedAt: i.quotes.map((q) => q.createdAt), selected: i.status === "SELECTED", closed: ["CLOSED", "AWARDED"].includes(i.vendorRfq.status), cost: cost.get(i.id) ?? null });
    for (const o of orders) {
      const steps = (Array.isArray(o.history) ? o.history : []) as { at?: string; to?: string }[], drops = (Array.isArray(o.deliveries) ? o.deliveries : []) as { at?: string }[]; const to = (l: string[]) => day(steps.find((x) => l.includes(x.to ?? ""))?.at);
      of(o.vendorId).orders.push({ at: o.issuedAt, dueAt: o.dueDate, doneAt: DONE.includes(o.status) ? to(DONE) ?? day(drops.at(-1)?.at) ?? o.updatedAt : null, cancelledAt: GONE.includes(o.status) ? to(GONE) ?? o.updatedAt : null, value: money(o.total, o.currency) });
    }
    for (const e of evals) of(e.vendorId).evals.push({ at: e.createdAt, quality: e.quality, communication: e.communication, compliance: e.compliance, feedback: e.feedback });
    const list = companies.map(({ contacts, clientCategory, relationshipOwnerId, vendorStatus, specializations, region, services, ...c }): Partner => ({ ...c, region: region ?? (c.country ? countryByCode(c.country)?.region ?? null : null), industry: c.industry ?? specializations[0] ?? null, services, category: clientCategory, ownerId: relationshipOwnerId, status: vendorStatus, contact: contacts[0] ?? null }));
    for (const c of list) if (isSide("VENDOR", c.type) && c.status === "INACTIVE") of(c.id).markedInactive = true;
    return { fx, missing, list, cases, vendors };
  }

  /** Figures of everybody on one side with these rules, on a given day. */
  figures(side: PartnerSide, r: Awaited<ReturnType<PartnersService["records"]>>, rules: Snapshot["rules"], now: Date, adjust: (id: string) => number = () => 0) {
    const list = r.list.filter((c) => isSide(side, c.type)); const out = new Map<string, { figures: Figures; score?: VendorScore }>();
    for (const c of list) {
      if (side === "CLIENT") { out.set(c.id, { figures: clientFigures(r.cases.get(c.id) ?? [], rules.CLIENT, now, c.createdAt) }); continue; }
      const f = vendorFigures(r.vendors.get(c.id) ?? { requests: [], orders: [], evals: [], markedInactive: false }, rules.VENDOR, now); const s = partnerScore(f, rules.VENDOR.score);
      f.score = s.score === null ? null : Math.max(0, Math.min(100, s.score + adjust(c.id))); out.set(c.id, { figures: f, score: s });
    }
    const m = side === "CLIENT" ? "awardedValue" : "businessValue"; const all = [...out.values()].reduce((a, x) => a + (x.figures[m] ?? 0), 0);
    for (const x of out.values()) x.figures.contribution = all > 0 && x.figures[m] !== null ? Math.round(((x.figures[m] ?? 0) / all) * 1000) / 10 : null;
    return out;
  }

  private async compute(tenantId: string, print: string, o: { atOnce?: boolean; now?: Date }): Promise<Snapshot> {
    const now = o.now ?? new Date(); const [rules, r, stored] = await Promise.all([this.rules(tenantId), this.records(tenantId), this.prisma.partnerStanding.findMany({ where: { tenantId, adjust: { not: 0 } }, select: { companyId: true, side: true, adjust: true } })]);
    const adj = new Map(stored.filter((s) => s.side === "VENDOR").map((s) => [s.companyId, s.adjust])); const snap: Snapshot = { print, at: Date.now(), now, base: r.fx.base, fx: r.fx, missing: [...r.missing].filter(Boolean).sort(), rules, CLIENT: new Map(), VENDOR: new Map() }; const moves: Move[] = [];
    const all = { CLIENT: this.figures("CLIENT", r, rules, now), VENDOR: this.figures("VENDOR", r, rules, now, (id) => adj.get(id) ?? 0) }; const byId = new Map(r.list.map((c) => [c.id, c]));
    await this.prisma.$transaction(async (tx) => {
      // One at a time for each organisation: two people looking at the same moment must not write the same change twice.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`partners:${tenantId}`}))`;
      const old = new Map((await tx.partnerStanding.findMany({ where: { tenantId } })).map((s) => [`${s.side}|${s.companyId}`, s])); const made: PartnerStanding[] = [], changed: PartnerStanding[] = [], events: Prisma.PartnerEventCreateManyInput[] = [];
      for (const side of ["CLIENT", "VENDOR"] as const) for (const [id, x] of all[side]) {
        const c = byId.get(id)!, rs: PartnerRules = rules[side], was = old.get(`${side}|${id}`); const v = classify(side, x.figures, rs);
        const auto = settle(was ? { classKey: was.autoKey, since: was.since, previousKey: was.previousKey, pendingKey: was.pendingKey, pendingSince: was.pendingSince } : null, v.key, rs, now, o.atOnce);
        const hand = was?.overrideKey && rs.classes.some((k) => k.key === was.overrideKey) ? was.overrideKey : null; const key = hand ?? auto.classKey; const now2 = rs.classes.find((k) => k.key === auto.classKey);
        const verdict: StoredVerdict = { reasons: now2 ? holds(side, now2, x.figures, rs).reasons : [], next: v.next, ...(x.score ? { score: { base: x.score.score, coverage: x.score.coverage, parts: x.score.parts, missing: x.score.missing } } : {}) };
        const switched = !!was && was.classKey !== key; const from = rankOf(rs, was?.classKey ?? null), to = rankOf(rs, key); const moved = !switched ? was?.moved ?? null : was.classKey === null || key === null || from === to || from < 0 ? "SAME" : to > from ? "UP" : "DOWN";
        const next: PartnerStanding = { ...(was ?? { id: crypto.randomUUID(), tenantId, companyId: id, side, overrideKey: null, overrideReason: null, overrideById: null, overrideAt: null, adjust: 0, adjustReason: null, adjustById: null, adjustAt: null, previousKey: null, since: now }), classKey: key, autoKey: auto.classKey, pendingKey: auto.pendingKey, pendingSince: auto.pendingSince, moved, score: x.figures.score ?? null, figures: x.figures as object, verdict: verdict as object, computedAt: now, ...(switched ? { since: now, previousKey: was.classKey } : {}) };
        if (!was) { made.push(next); if (key) events.push({ tenantId, companyId: id, side, kind: "CLASS", fromKey: null, toKey: key, score: next.score, at: now }); }
        else if (switched || was.autoKey !== next.autoKey || +(was.pendingSince ?? 0) !== +(next.pendingSince ?? 0) || was.pendingKey !== next.pendingKey || was.score !== next.score || JSON.stringify(sorted(was.figures)) !== JSON.stringify(sorted(next.figures)) || JSON.stringify(sorted(was.verdict)) !== JSON.stringify(sorted(next.verdict))) changed.push(next);
        if (switched) { events.push({ tenantId, companyId: id, side, kind: "CLASS", fromKey: was.classKey, toKey: key, moved, score: next.score, details: { reasons: verdict.reasons, ...(o.atOnce ? { rules: true } : {}) } as object, at: now }); if (!o.atOnce && (moved === "UP" || moved === "DOWN")) moves.push({ side, id, name: c.name, ownerId: side === "CLIENT" ? c.ownerId : null, from: was.classKey, to: key, moved }); }
        snap[side].set(id, { partner: c, figures: x.figures, verdict, standing: next, cases: r.cases.get(id) ?? [], records: side === "VENDOR" ? r.vendors.get(id) ?? null : null });
      }
      for (let i = 0; i < made.length; i += 1000) await tx.partnerStanding.createMany({ data: made.slice(i, i + 1000) as Prisma.PartnerStandingCreateManyInput[], skipDuplicates: true });
      for (let i = 0; i < changed.length; i += 500) await tx.$executeRaw`UPDATE "PartnerStanding" s SET "classKey" = x."classKey", "autoKey" = x."autoKey", since = x.since, "previousKey" = x."previousKey", moved = x.moved, "pendingKey" = x."pendingKey", "pendingSince" = x."pendingSince", score = x.score, figures = x.figures, verdict = x.verdict, "computedAt" = x."computedAt"
        FROM jsonb_to_recordset(${JSON.stringify(changed.slice(i, i + 500))}::jsonb) AS x(id text, "classKey" text, "autoKey" text, since timestamp(3), "previousKey" text, moved text, "pendingKey" text, "pendingSince" timestamp(3), score int, figures jsonb, verdict jsonb, "computedAt" timestamp(3)) WHERE s.id = x.id`;
      for (let i = 0; i < events.length; i += 1000) await tx.partnerEvent.createMany({ data: events.slice(i, i + 1000) });
    }, { timeout: 120_000, maxWait: 60_000 });
    if (moves.length) await this.tell(tenantId, rules, moves).catch((e) => this.log.warn(String(e)));
    return snap;
  }

  /** Upgrades and downgrades reach the Relationship Owner and the Super Admins. Many at once become one message. */
  private async tell(tenantId: string, rules: Snapshot["rules"], moves: Move[]) {
    const bosses = await this.notify.superAdmins(tenantId); const label = (s: PartnerSide, k: string | null) => rules[s].classes.find((c) => c.key === k)?.label ?? "";
    if (moves.length > 10) { for (const side of ["CLIENT", "VENDOR"] as const) { const l = moves.filter((m) => m.side === side); if (l.length) await this.notify.send(bosses, { category: "partner_class", type: side === "CLIENT" ? "partner.clients_moved" : "partner.vendors_moved", params: { up: l.filter((m) => m.moved === "UP").length, down: l.filter((m) => m.moved === "DOWN").length }, link: side === "CLIENT" ? "/clients/intelligence" : "/vendors/intelligence", tenantId, email: false }); } return; }
    // The owner is a person of the Relationship Owner Directory. Only a linked account can receive the message.
    const accounts = new Map((await this.prisma.relationshipOwner.findMany({ where: { id: { in: moves.flatMap((m) => (m.ownerId ? [m.ownerId] : [])) }, userId: { not: null } }, select: { id: true, userId: true } })).map((o) => [o.id, o.userId as string]));
    for (const m of moves) await this.notify.send([...new Set([...bosses, ...(m.ownerId && accounts.has(m.ownerId) ? [accounts.get(m.ownerId) as string] : [])])], { category: "partner_class", type: m.moved === "UP" ? "partner.up" : "partner.down", params: { name: m.name, from: label(m.side, m.from), to: label(m.side, m.to) }, link: m.side === "CLIENT" ? `/clients/${m.id}` : `/vendors/${m.id}`, tenantId, email: false });
  }

  /** What other rules would change, without saving anything. */
  async preview(tenantId: string, side: PartnerSide, next: PartnerRules | VendorRules) {
    const [rules, r, s] = await Promise.all([this.rules(tenantId), this.records(tenantId), this.snapshot(tenantId)]); const f = this.figures(side, r, { ...rules, [side]: next }, new Date(), (id) => s.VENDOR.get(id)?.standing.adjust ?? 0);
    const counts: Record<string, number> = {}; const changes: { id: string; name: string; code: string; from: string | null; to: string | null }[] = [];
    for (const [id, x] of f) { const k = s[side].get(id); const to = k?.standing.overrideKey ?? classify(side, x.figures, next).key; counts[to ?? "none"] = (counts[to ?? "none"] ?? 0) + 1; if (k && k.standing.classKey !== to) changes.push({ id, name: k.partner.name, code: k.partner.code, from: k.standing.classKey, to }); }
    return { total: f.size, counts, changed: changes.length, changes: changes.slice(0, 200) };
  }

  firstAt(k: Known, side: PartnerSide) { const l = side === "CLIENT" ? k.cases.map((c) => +c.receivedAt) : [...(k.records?.requests.map((r) => +r.sentAt) ?? []), ...(k.records?.orders.map((r) => +r.at) ?? [])]; return l.length ? new Date(Math.min(...l)) : null; }
  lastAt(k: Known, now: Date) { const d = k.figures.daysSinceActivity; return d === null || d === undefined ? null : new Date(+now - d * 86400_000); }
  recentFrom(s: Snapshot, side: PartnerSide) { return periodStart(s.now, s.rules[side].activityMonths); }
}
/** JSONB does not keep the order of keys. */
const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)])) : v);
