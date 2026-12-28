import { ConflictException, ForbiddenException, Injectable, NotFoundException, OnModuleInit } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { AWARD_STATES, countryByCode, quoteFigures, VENDOR_STATES, VENDOR_TODO, vendorState, type VendorState } from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import { PrismaService } from "../common/prisma.service";
import { parse, z } from "../common/zod";
import { QuotesService, type PortalInvite, type QuoteHistoryEvent } from "../quotes/quotes.service";
import { VendorSideService } from "../quotes/vendor-side.service";
import { extActor, type ExtUser } from "./context";
import { ExternalNews } from "./news.service";

const DAY = 86_400_000;
/** Requests that left the house. One that is only prepared, or waits for approval, does not exist for the vendor. */
export const SENT: Prisma.VendorInviteWhereInput = { cancelledAt: null, vendorRfq: { archivedAt: null, status: { not: "DRAFT" } }, OR: [{ emailedAt: { not: null } }, { viewedAt: { not: null } }, { respondedAt: { not: null } }, { events: { some: { kind: "INVITED" } } }] };
const include = { vendorRfq: true, quotes: { orderBy: { version: "desc" as const } }, externalAwards: { where: { status: { not: "CANCELLED" } } } } satisfies Prisma.VendorInviteInclude;
type Row = Prisma.VendorInviteGetPayload<{ include: typeof include }>;
type Need = { country: string; sampleSize: number };
export const needsOf = (i: { countries: string[]; vendorRfq: { requirements: unknown } }) => ((i.vendorRfq.requirements ?? []) as Need[]).filter((r) => !i.countries.length || i.countries.includes(r.country));
/** The last word in the conversation about a request came from the buyer and nothing was sent since. */
export async function openQuestions(prisma: PrismaService, tenantId: string, rows: { id: string; quotes: { createdAt: Date }[] }[]) {
  const last = new Map<string, { byVendor: boolean; at: Date }>();
  for (const e of await prisma.negotiationEntry.findMany({ where: { tenantId, inviteId: { in: rows.map((r) => r.id) }, visibleToVendor: true, kind: "NOTE" }, orderBy: { createdAt: "desc" }, select: { inviteId: true, byVendor: true, createdAt: true } })) if (!last.has(e.inviteId!)) last.set(e.inviteId!, { byVendor: e.byVendor, at: e.createdAt });
  return new Set(rows.filter((r) => { const l = last.get(r.id); return l && !l.byVendor && !(r.quotes[0] && r.quotes[0].createdAt > l.at); }).map((r) => r.id));
}
export function stateOf(i: Row, question: boolean, now = new Date()): VendorState {
  const last = i.quotes[0], r = i.vendorRfq;
  return vendorState({ status: i.status, phase: i.phase, evalStatus: i.evalStatus, viewed: !!(i.viewedAt || i.seenAt), draft: !!i.draftAt && !last, quotes: i.quotes.length, revisionAsked: !!last && !!i.revisionAskedAt && i.revisionAskedAt > last.createdAt, question, requestStatus: r.status, overdue: (i.dueAt ?? r.deadline) < now, awarded: i.externalAwards.length > 0 });
}
export const inviteWork = include;

/** What a vendor sees and does. Every query names the own company; the quotations themselves follow the rules of the public link. */
@Injectable()
export class VendorPortal implements OnModuleInit {
  constructor(private prisma: PrismaService, private quotes: QuotesService, private side: VendorSideService, private audit: AuditService, private news: ExternalNews) {}

  onModuleInit() { this.quotes.onEvent((e) => this.heard(e)); }
  /** News for the workspace of the vendor, whichever way something happened. */
  private async heard(e: QuoteHistoryEvent) {
    if (e.byVendor || !["INVITED", "ANSWER", "REVISION_ASKED", "REMINDER", "UNSELECTED"].includes(e.kind)) return;
    const i = await this.prisma.vendorInvite.findUnique({ where: { id: e.inviteId }, include: { vendorRfq: { select: { ref: true, title: true } } } }); if (!i) return;
    const w = await this.prisma.externalWorkspace.findUnique({ where: { tenantId_companyId_side: { tenantId: e.tenantId, companyId: i.vendorId, side: "VENDOR" } }, select: { id: true } }); if (!w) return;
    // A selection that was taken back takes its award with it.
    if (e.kind === "UNSELECTED") { const n = await this.prisma.externalAward.updateMany({ where: { inviteId: i.id, status: { not: "CANCELLED" } }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById: e.byId, cancelReason: String(e.details.reason ?? "").slice(0, 1000) || null } }); if (n.count) await this.news.tell(w.id, { kind: "award", needs: "award.view", text: `The award for ${i.vendorRfq.ref} was withdrawn. Please wait for our message before you start.`, path: `/requests/${i.id}` }); return; }
    const text = { INVITED: `New request ${i.vendorRfq.ref} "${i.vendorRfq.title}". Please look at it and tell us if you can quote.`, ANSWER: `New message about ${i.vendorRfq.ref} "${i.vendorRfq.title}".`, REVISION_ASKED: `Please revise your quotation for ${i.vendorRfq.ref} "${i.vendorRfq.title}".`, REMINDER: `Your quotation for ${i.vendorRfq.ref} "${i.vendorRfq.title}" is still missing.` }[e.kind as "INVITED"];
    await this.news.tell(w.id, { kind: e.kind === "INVITED" ? "request" : e.kind === "ANSWER" ? "message" : "deadline", needs: e.kind === "ANSWER" ? "message.send" : e.kind === "REVISION_ASKED" ? "quote.view" : "rfq.view", text, path: `/requests/${i.id}` });
  }

  private can(x: ExtUser, p: string) { return x.permissions.includes(p); }
  private own(x: Pick<ExtUser, "tenantId" | "companyId">): Prisma.VendorInviteWhereInput { return { ...SENT, tenantId: x.tenantId, vendorId: x.companyId }; }
  private async rows(x: ExtUser, where: Prisma.VendorInviteWhereInput = {}) {
    const all = await this.prisma.vendorInvite.findMany({ where: { AND: [this.own(x), where] }, include, orderBy: { sentAt: "desc" }, take: 1000 });
    const resting = new Set((await this.prisma.bid.findMany({ where: { id: { in: all.map((r) => r.vendorRfq.bidId) }, archivedAt: { not: null } }, select: { id: true } })).map((b) => b.id)); return all.filter((r) => !resting.has(r.vendorRfq.bidId));
  }
  private figures(i: Row, q: Row["quotes"][number]) { const f = quoteFigures(q as never, needsOf(i)); return { id: q.id, code: q.code, version: q.version, at: q.createdAt, currency: q.currency, net: f?.net ?? null, tax: f?.tax ?? null, total: f?.gross ?? null, validUntil: q.validUntil, days: q.timelineDays, reference: q.reference }; }
  private item(x: ExtUser, i: Row, question: boolean) {
    const r = i.vendorRfq, state = stateOf(i, question), last = i.quotes[0], due = (state === "REVISION" && i.revisionUntil) || (i.dueAt ?? r.deadline), needs = needsOf(i);
    return { id: i.id, ref: r.ref, title: r.title, state, stateLabel: VENDOR_STATES[state], todo: VENDOR_TODO.includes(state), receivedAt: i.emailedAt ?? i.sentAt, deadline: due, countries: needs.map((n) => ({ code: n.country, name: countryByCode(n.country)?.name ?? n.country })), sampleSize: needs.reduce((a, n) => a + (Number(n.sampleSize) || 0), 0) || null, methodology: r.methodology, versions: i.quotes.length, question, opens: r.status !== "CANCELLED" && +r.deadline + 180 * DAY > Date.now(), quotation: last && this.can(x, "quote.view") ? this.figures(i, last) : null };
  }
  async requests(x: ExtUser) { const rows = await this.rows(x), q = await openQuestions(this.prisma, x.tenantId, rows); return rows.map((r) => this.item(x, r, q.has(r.id))); }

  /** The invitation behind an id, only when it was sent to the company of this person. */
  async invite(x: ExtUser, id: string): Promise<PortalInvite> {
    if (!(await this.prisma.vendorInvite.count({ where: { AND: [this.own(x), { id }] } }))) throw new NotFoundException("Request not found");
    return this.quotes.byId(x.tenantId, id);
  }
  async request(x: ExtUser, id: string) {
    const inv = await this.invite(x, id), first = !inv.viewedAt, v = await this.side.view(inv), [row] = await this.rows(x, { id }), q = await openQuestions(this.prisma, x.tenantId, [row]);
    if (first) await this.log(x, "external.request_opened", inv);
    // A position among other vendors is not shown here, even where the buyer switched it on for links.
    const { rank: _rank, purchaseOrders, quotes, negotiation, draft, draftFiles, ...rest } = v, price = this.can(x, "quote.view"), talk = this.can(x, "message.send"), award = row.externalAwards[0];
    return {
      ...rest, ...this.item(x, row, q.has(id)), draft: price ? draft : null, draftFiles: price ? draftFiles : [], quotes: price ? quotes : [], negotiation: talk ? negotiation.filter((n) => price || !n.amount) : [], purchaseOrders: this.can(x, "award.view") ? purchaseOrders.map((p) => ({ id: p.id, ref: p.ref, status: p.status, currency: p.currency, total: p.total, dueDate: p.dueDate, issuedAt: p.issuedAt })) : [],
      figures: price ? row.quotes.map((y) => this.figures(row, y)) : [], award: award && this.can(x, "award.view") ? { id: award.id, ref: award.ref, status: award.status, at: award.awardedAt } : null,
      rights: { respond: this.can(x, "rfq.respond"), quote: this.can(x, "quote.submit"), message: talk },
    };
  }
  private log(x: ExtUser, action: string, inv: PortalInvite, details: object = {}) { return this.audit.log(extActor(x), action, { entityType: "external_workspace", entityId: x.workspaceId, ip: x.ip, details: { workspace: x.ws.code, ref: inv.vendorRfq.ref, inviteId: inv.id, person: x.id, ...details } }); }

  /** The steps of the vendor. They are the same as on the public link; here it is also written down which person took them. */
  async act(x: ExtUser, id: string, step: "acknowledge" | "decline" | "seen" | "confirm" | "draft" | "submit" | "message" | "ask-revision", body: unknown) {
    const inv = await this.invite(x, id);
    if (step === "seen") return this.side.seen(inv); if (step === "confirm") return this.side.confirm(inv, body); if (step === "draft") return this.side.draft(inv, body);
    if (step === "message") { const r = await this.side.message(inv, body); await this.log(x, "external.message_received", inv); return r; }
    if (step === "ask-revision") { const r = await this.side.askRevision(inv, body); await this.log(x, "external.vendor_revision_wanted", inv); return r; }
    if (step === "acknowledge") { const r = await this.side.acknowledge(inv); await this.log(x, "external.request_accepted", inv); await this.tellTeam(x, inv, "accepted the request"); return r; }
    if (step === "decline") { const r = await this.side.decline(inv, body); await this.log(x, "external.request_declined", inv); await this.tellTeam(x, inv, "declined the request"); return r; }
    const r = await this.side.submit(inv, body); await this.log(x, r.version > 1 ? "external.quotation_revised" : "external.quotation_submitted", inv, { code: r.code, version: r.version }); await this.tellTeam(x, inv, r.version > 1 ? `sent version ${r.version} of the quotation` : "sent the quotation"); return r;
  }
  private tellTeam(x: ExtUser, inv: PortalInvite, what: string) { return this.news.tell(x.workspaceId, { kind: "quotation", needs: "rfq.view", except: x.id, text: `${x.name} ${what} for ${inv.vendorRfq.ref} "${inv.vendorRfq.title}".`, path: `/requests/${inv.id}` }); }
  async upload(x: ExtUser, id: string, body: unknown) { return this.side.upload(await this.invite(x, id), body); }
  async file(x: ExtUser, id: string, fileId: string) {
    const inv = await this.invite(x, id), f = await this.side.file(inv, fileId);
    // Papers of a quotation can hold prices.
    if (!inv.vendorRfq.attachmentIds.includes(fileId) && !this.can(x, "quote.view")) throw new ForbiddenException("Your account does not include quotations"); return f;
  }

  async quotations(x: ExtUser) {
    const rows = (await this.rows(x)).filter((r) => r.quotes.length), q = await openQuestions(this.prisma, x.tenantId, rows);
    return rows.map((r) => ({ ...this.item(x, r, q.has(r.id)), all: r.quotes.map((v) => this.figures(r, v)) })).sort((a, b) => +b.all[0].at - +a.all[0].at);
  }

  // ------------------------------------------------------------------ awards
  private awardView(a: Prisma.ExternalAwardGetPayload<object>) { return { id: a.id, ref: a.ref, status: a.status, statusLabel: AWARD_STATES[a.status as keyof typeof AWARD_STATES], at: a.awardedAt, ackAt: a.ackAt, ackName: a.ackName, ackNote: a.ackNote, cancelledAt: a.cancelledAt, inviteId: a.inviteId, data: a.data }; }
  private awardWhere(x: ExtUser): Prisma.ExternalAwardWhereInput { return { workspaceId: x.workspaceId, tenantId: x.tenantId, invite: { vendorId: x.companyId }, bid: { archivedAt: null } }; }
  async awards(x: ExtUser) { const price = this.can(x, "quote.view"); return (await this.prisma.externalAward.findMany({ where: this.awardWhere(x), orderBy: { awardedAt: "desc" }, take: 500 })).map((a) => { const v = this.awardView(a), d = v.data as { quote?: unknown }; return price ? v : { ...v, data: { ...d, quote: null } }; }); }
  async acknowledge(x: ExtUser, id: string, body: unknown) {
    const b = parse(z.object({ note: z.string().trim().max(2000).nullish(), agree: z.literal(true, { error: "Please confirm that you accept the project and its terms" }) }), body), a = await this.prisma.externalAward.findFirst({ where: { ...this.awardWhere(x), id }, include: { bid: { select: { ref: true, rfqId: true, ownerId: true, workspaceId: true } }, vendorRfq: { select: { id: true, ref: true, createdById: true } } } }); if (!a) throw new NotFoundException("Award not found");
    if (!(await this.prisma.externalAward.updateMany({ where: { id, status: "AWARDED" }, data: { status: "ACKNOWLEDGED", ackAt: new Date(), ackById: x.id, ackName: x.name, ackNote: b.note || null, ackIp: x.ip } })).count) throw new ConflictException(a.status === "CANCELLED" ? "This award was withdrawn" : "This award was already confirmed");
    await this.audit.log(extActor(x), "external.award_acknowledged", { entityType: "external_workspace", entityId: x.workspaceId, rfqId: a.bid.rfqId, ip: x.ip, details: { award: a.ref, ref: a.vendorRfq.ref, person: x.id } });
    await this.news.tellInside([...new Set([a.awardedById, a.vendorRfq.createdById, a.bid.ownerId, x.ws.managerId].filter((i): i is string => !!i))], { category: "rfq_received", type: "external.award_acknowledged", params: { ref: a.ref, company: x.ws.company.name, name: x.name }, link: `/external/vendors/${x.workspaceId}?tab=work`, tenantId: x.tenantId });
    await this.news.tell(x.workspaceId, { kind: "award", needs: "award.view", except: x.id, text: `${x.name} confirmed the project ${a.ref}.`, path: "/awards" }); return { ok: true };
  }

  async overview(x: ExtUser) {
    const see = (p: string) => this.can(x, p), [rows, awards, news] = await Promise.all([see("rfq.view") ? this.requests(x) : [], see("award.view") ? this.awards(x) : [], this.prisma.externalNotice.findMany({ where: { userId: x.id }, orderBy: { createdAt: "desc" }, take: 8, select: { id: true, kind: true, text: true, path: true, readAt: true, createdAt: true } })]);
    const n = (...s: VendorState[]) => rows.filter((r) => s.includes(r.state)).length, now = Date.now(), months: { month: string; received: number; quoted: number }[] = [];
    const sent = see("quote.view") ? (await this.quotations(x)).flatMap((q) => q.all.filter((v) => v.version === 1)) : [];
    for (let i = 5; i >= 0; i--) { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - i); const m = d.toISOString().slice(0, 7); months.push({ month: m, received: rows.filter((r) => r.receivedAt.toISOString().startsWith(m)).length, quoted: sent.filter((q) => q.at.toISOString().startsWith(m)).length }); }
    return {
      counts: { received: rows.length, fresh: n("NEW"), viewed: n("VIEWED"), considering: n("CONSIDERING"), drafting: n("DRAFTING"), submitted: rows.filter((r) => r.versions > 0).length, shortlisted: n("SHORTLISTED"), approved: n("APPROVED", "AWARDED"), rejected: n("REJECTED"), awarded: awards.filter((a) => a.status !== "CANCELLED").length, clarifications: rows.filter((r) => r.question).length, revisions: n("REVISION"), toConfirm: awards.filter((a) => a.status === "AWARDED").length },
      states: Object.entries(VENDOR_STATES).map(([key, label]) => ({ key, label, count: rows.filter((r) => r.state === key).length })).filter((s) => s.count), months,
      deadlines: rows.filter((r) => r.todo && +r.deadline > now).sort((a, b) => +a.deadline - +b.deadline).slice(0, 6).map((r) => ({ at: r.deadline, text: r.title, kind: r.state === "REVISION" ? "Revised quotation" : "Quotation", path: `/requests/${r.id}` })), news, recent: rows.slice(0, 5), awards: awards.filter((a) => a.status !== "CANCELLED").slice(0, 3),
    };
  }
}
