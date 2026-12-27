import type { Prisma } from "@prisma/client";
import { stageLabel } from "@sampbidx/core";
import type { PrismaService } from "../common/prisma.service";
import { can, type AuthUser } from "../common/context";

export const ACTIVITY_KINDS = ["received", "assigned", "status", "costing", "submitted", "result", "people"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
export interface ActivityItem { id: string; kind: ActivityKind; what: string; at: Date; by: string | null; detail: string | null; bid: { id: string; bidId: string | null; ref: string; title: string; client: string | null } }

/** Work of colleagues worth showing, with the right a reader needs for it. Values are never part of an entry. */
const WORK: Record<string, string | null> = {
  "rfq.updated": null, "rfq.reviewed": null, "rfq.files_added": null, "rfq.clarification_resolved": null, "rfq.team_changed": null, "bid.remark": null, "bid.countries_saved": null, "bid.feasibility": null,
  "bid.submitted_for_approval": "bids", "bid.approved": "bids", "bid.auto_approved": "bids", "bid.pricing_saved": "view_selling", "bid.client_negotiation": "view_selling", "costing.saved": "view_costs", "procurement.rfq_sent": "procurement", "procurement.vendors_selected": "procurement",
};
/** Steps that have an entry of their own, so they are not repeated as a change of status. */
const OWN = ["RECEIVED", "REGISTERED", "UNASSIGNED", "ASSIGNED", "SUBMITTED", "WON", "LOST"];
const TAKE = 40;

/** The latest events of all bids inside `scope`, newest first. The scope is the one of the bid list, so nobody reads about a bid they cannot open. */
export async function bidActivity(prisma: PrismaService, u: AuthUser, scope: Prisma.RfqWhereInput, kind?: ActivityKind): Promise<ActivityItem[]> {
  const tenantId = u.tenantId as string; const on = (k: ActivityKind) => !kind || kind === k;
  const history = (stages: Prisma.RfqStageHistoryWhereInput) => prisma.rfqStageHistory.findMany({ where: { rfq: scope, ...stages }, orderBy: { at: "desc" }, take: TAKE });
  const actions = Object.entries(WORK).filter(([, need]) => !need || can(u, need as Parameters<typeof can>[1])).map(([a]) => a);
  const vendors = can(u, "procurement") || can(u, "vendor_coordination");
  const [received, assigned, status, submitted, result, quotes, direct, audit] = await Promise.all([
    on("received") ? prisma.rfq.findMany({ where: scope, orderBy: { receivedAt: "desc" }, take: TAKE, select: { id: true, receivedAt: true, createdById: true } }) : [],
    on("assigned") ? prisma.rfqAssignment.findMany({ where: { tenantId, role: "OWNER", rfq: scope }, orderBy: { assignedAt: "desc" }, take: TAKE }) : [],
    on("status") ? history({ from: { not: null }, to: { notIn: OWN } }) : [], on("submitted") ? history({ to: "SUBMITTED" }) : [], on("result") ? history({ to: { in: ["WON", "LOST"] } }) : [],
    // Quotes and the audit trail know a bid only by its id, so more of them are read and those out of reach are dropped below.
    on("costing") ? prisma.vendorQuote.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" }, take: 200, select: { id: true, version: true, createdAt: true, invite: { select: { vendorId: true, vendorRfq: { select: { bidId: true } } } } } }) : [],
    on("costing") ? prisma.rfqVendor.findMany({ where: { tenantId, archivedAt: null, respondedAt: { not: null }, rfq: scope }, orderBy: { respondedAt: "desc" }, take: TAKE, select: { id: true, rfqId: true, company: true, respondedAt: true } }) : [],
    on("people") ? prisma.auditLog.findMany({ where: { tenantId, action: { in: actions } }, orderBy: { at: "desc" }, take: 300, select: { id: true, action: true, at: true, actorId: true, actorName: true, rfqId: true, entityType: true, entityId: true } }) : [],
  ]);
  const bidIds = [...quotes.map((q) => q.invite.vendorRfq.bidId), ...audit.filter((a) => a.entityType?.toLowerCase() === "bid" && a.entityId).map((a) => a.entityId!)];
  const ids = [...received.map((r) => r.id), ...[...assigned, ...status, ...submitted, ...result, ...direct].map((r) => r.rfqId), ...audit.map((a) => a.rfqId).filter((x): x is string => !!x)];
  const found = await prisma.rfq.findMany({ where: { AND: [scope, { OR: [{ id: { in: [...new Set(ids)] } }, { bids: { some: { id: { in: [...new Set(bidIds)] } } } }] }] }, select: { id: true, ref: true, title: true, client: { select: { name: true } }, clientCompany: true, bids: { where: { archivedAt: null }, select: { id: true } } } });
  const byId = new Map(found.map((r) => [r.id, r])); const byBid = new Map(found.flatMap((r) => r.bids.map((b) => [b.id, r] as const)));
  const names = new Map((await prisma.user.findMany({ where: { tenantId, id: { in: [...new Set([...received.map((r) => r.createdById), ...assigned.flatMap((a) => [a.userId, a.assignedById]), ...[...status, ...submitted, ...result].map((h) => h.byId)].filter((x): x is string => !!x))] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
  const companies = vendors ? new Map((await prisma.company.findMany({ where: { tenantId, id: { in: [...new Set(quotes.map((q) => q.invite.vendorId))] } }, select: { id: true, name: true } })).map((c) => [c.id, c.name])) : new Map<string, string>();
  const name = (id: string | null) => (id ? names.get(id) ?? null : null); const out: ActivityItem[] = [];
  const add = (r: (typeof found)[number] | undefined, x: Omit<ActivityItem, "bid">) => { if (r) out.push({ ...x, bid: { id: r.id, bidId: r.bids[0]?.id ?? null, ref: r.ref, title: r.title, client: r.client?.name ?? r.clientCompany } }); };
  for (const r of received) add(byId.get(r.id), { id: `r${r.id}`, kind: "received", what: "received", at: r.receivedAt, by: name(r.createdById), detail: null });
  for (const a of assigned) add(byId.get(a.rfqId), { id: `a${a.id}`, kind: "assigned", what: "assigned", at: a.assignedAt, by: name(a.assignedById), detail: name(a.userId) });
  for (const h of status) add(byId.get(h.rfqId), { id: `s${h.id}`, kind: "status", what: "status", at: h.at, by: name(h.byId), detail: stageLabel(h.to) });
  for (const h of submitted) add(byId.get(h.rfqId), { id: `s${h.id}`, kind: "submitted", what: "submitted", at: h.at, by: name(h.byId), detail: null });
  for (const h of result) add(byId.get(h.rfqId), { id: `s${h.id}`, kind: "result", what: h.to === "WON" ? "won" : "lost", at: h.at, by: name(h.byId), detail: null });
  for (const q of quotes) add(byBid.get(q.invite.vendorRfq.bidId), { id: `q${q.id}`, kind: "costing", what: q.version > 1 ? "costing_revised" : "costing", at: q.createdAt, by: null, detail: companies.get(q.invite.vendorId) ?? null });
  for (const v of direct) add(byId.get(v.rfqId), { id: `v${v.id}`, kind: "costing", what: "costing", at: v.respondedAt!, by: null, detail: vendors ? v.company : null });
  for (const a of audit) add(a.rfqId ? byId.get(a.rfqId) : byBid.get(a.entityId ?? ""), { id: `w${a.id}`, kind: "people", what: a.action, at: a.at, by: a.actorName, detail: null });
  return out.sort((a, b) => +b.at - +a.at).slice(0, TAKE);
}
