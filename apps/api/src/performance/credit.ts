import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { localDay, sharesProblem, type CreditShare } from "@sampbidx/core";
import { tatConfig } from "../dashboards/clock";
import { hubSettings } from "./settings";

/**
 * Who gets the credit for a client or a bid. Every change adds a row to OwnershipChange; the column on the record only holds the
 * main owner of today, for lists and forms. All ways into the application pass through here (see ops/flow.ts openRfq).
 */
type Tx = Prisma.TransactionClient;
export interface By { id: string | null; name: string | null }
export const main = (s: CreditShare[]) => [...s].sort((a, b) => b.share - a.share)[0]?.ownerId ?? null;

export async function activeOwner(tx: Tx, tenantId: string, id: string) {
  const o = await tx.relationshipOwner.findFirst({ where: { id, tenantId } });
  if (!o) throw new BadRequestException({ message: "Choose a Business Relationship Owner from the directory", fields: [{ path: "relationshipOwnerId", message: "Not in the directory" }] });
  if (!o.active) throw new BadRequestException({ message: `${o.name} is not active in the directory any more. Choose somebody else.`, fields: [{ path: "relationshipOwnerId", message: "Not active" }] });
  return o;
}

/**
 * The owner of a new bid: the one chosen, or the one of the client. Nobody is guessed: without either the bid is refused as soon as
 * the directory has somebody to choose from.
 */
export async function ownerForNew(tx: Tx, tenantId: string, chosen: string | null | undefined, clientId: string | null | undefined): Promise<string | null> {
  if (chosen) return (await activeOwner(tx, tenantId, chosen)).id;
  const client = clientId ? await tx.company.findFirst({ where: { id: clientId, tenantId }, select: { relationshipOwnerId: true } }) : null;
  if (client?.relationshipOwnerId && (await tx.relationshipOwner.findFirst({ where: { id: client.relationshipOwnerId, tenantId, active: true }, select: { id: true } }))) return client.relationshipOwnerId;
  const t = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
  if (hubSettings(t.settings).requireOwner && (await tx.relationshipOwner.findFirst({ where: { tenantId, active: true }, select: { id: true } }))) throw new BadRequestException({ message: "Choose the Business Relationship Owner of this bid", fields: [{ path: "relationshipOwnerId", message: "Required" }] });
  return null;
}

/** First credit of a new bid. A client without an owner gets the same one, because this person brought it. */
export async function openCredit(tx: Tx, rfqId: string, byId: string | null) {
  const r = await tx.rfq.findUniqueOrThrow({ where: { id: rfqId }, select: { tenantId: true, clientId: true, relationshipOwnerId: true, client: { select: { relationshipOwnerId: true } } } });
  let owner = r.relationshipOwnerId;
  if (!owner && r.client?.relationshipOwnerId && (await tx.relationshipOwner.findFirst({ where: { id: r.client.relationshipOwnerId, active: true }, select: { id: true } }))) { owner = r.client.relationshipOwnerId; await tx.rfq.update({ where: { id: rfqId }, data: { relationshipOwnerId: owner } }); }
  if (!owner) return;
  const by = await nameOf(tx, byId); const shares = [{ ownerId: owner, share: 100 }];
  if (!(await tx.ownershipChange.findFirst({ where: { tenantId: r.tenantId, entityType: "DEAL", entityId: rfqId }, select: { id: true } }))) await tx.ownershipChange.create({ data: { tenantId: r.tenantId, entityType: "DEAL", entityId: rfqId, shares, kind: "FIRST", byId, byName: by } });
  if (r.clientId && !r.client?.relationshipOwnerId) await firstClientOwner(tx, r.tenantId, r.clientId, owner, { id: byId, name: by });
}
export async function firstClientOwner(tx: Tx, tenantId: string, clientId: string, owner: string, by: By) {
  const done = await tx.company.updateMany({ where: { id: clientId, tenantId, relationshipOwnerId: null }, data: { relationshipOwnerId: owner } });
  if (done.count) await tx.ownershipChange.create({ data: { tenantId, entityType: "CLIENT", entityId: clientId, shares: [{ ownerId: owner, share: 100 }], kind: "FIRST", byId: by.id, byName: by.name } });
  if (done.count) await clientEvent(tx, tenantId, clientId, null, owner, by, null);
}
/** The history on the client's own page */
async function clientEvent(tx: Tx, tenantId: string, companyId: string, from: string | null, to: string | null, by: By, reason: string | null) {
  if (from === to) return; const names = new Map((await tx.relationshipOwner.findMany({ where: { tenantId, id: { in: [from, to].filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((o) => [o.id, o.name]));
  await tx.partnerEvent.create({ data: { tenantId, companyId, side: "CLIENT", kind: "OWNER", details: { from: from ? names.get(from) ?? null : null, to: to ? names.get(to) ?? null : null }, byId: by.id, reason } });
}
const nameOf = async (tx: Tx, id: string | null) => (id ? (await tx.user.findUnique({ where: { id }, select: { name: true } }))?.name ?? null : null);

export type Way = "CORRECTION" | "HANDOVER";
export interface CreditChange { tenantId: string; type: "DEAL" | "CLIENT"; id: string; shares: CreditShare[]; /** CORRECTION: it was always like this. HANDOVER: from `from` on; what happened before stays with the previous owner */ way: Way; from?: string | null; reason?: string | null; by: By }
/** Changes the credit of one record and returns the shares before. The first entry of a record is always a correction from the beginning. */
export async function changeCredit(tx: Tx, c: CreditChange): Promise<{ before: CreditShare[]; after: CreditShare[]; kind: string }> {
  const wrong = sharesProblem(c.shares); if (wrong) throw new BadRequestException({ message: wrong, fields: [{ path: "shares", message: wrong }] });
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`credit:${c.id}`}))`;
  const last = await tx.ownershipChange.findFirst({ where: { tenantId: c.tenantId, entityType: c.type, entityId: c.id }, orderBy: { at: "desc" } }); const before = (last?.shares ?? []) as unknown as CreditShare[];
  const known = new Set(before.map((s) => s.ownerId)); for (const s of c.shares) if (!known.has(s.ownerId)) await activeOwner(tx, c.tenantId, s.ownerId);
  const kind = !last ? "FIRST" : c.way === "CORRECTION" ? "CORRECTION" : c.shares.length > 1 ? "SHARE" : "HANDOVER"; let from: string | null = null;
  if (last && c.way === "HANDOVER") { from = c.from ?? localDay(new Date(), (await tatConfig(tx as never, c.tenantId)).timezone); if (last.from && from < last.from.toISOString().slice(0, 10)) throw new BadRequestException({ message: "The credit already changed on a later day. Choose that day or a later one, or correct it from the beginning.", fields: [{ path: "from", message: "Before the last change" }] }); }
  await tx.ownershipChange.create({ data: { tenantId: c.tenantId, entityType: c.type, entityId: c.id, shares: c.shares as unknown as Prisma.InputJsonValue, from: from ? new Date(`${from}T00:00:00Z`) : null, kind, reason: c.reason ?? null, byId: c.by.id, byName: c.by.name } });
  const owner = main(c.shares);
  if (c.type === "CLIENT") { const was = await tx.company.findUniqueOrThrow({ where: { id: c.id }, select: { relationshipOwnerId: true } }); await tx.company.update({ where: { id: c.id }, data: { relationshipOwnerId: owner } }); await clientEvent(tx, c.tenantId, c.id, was.relationshipOwnerId, owner, c.by, c.reason ?? null); }
  else if (!(await tx.rfq.updateMany({ where: { id: c.id, tenantId: c.tenantId }, data: { relationshipOwnerId: owner } })).count) await tx.bid.updateMany({ where: { id: c.id, tenantId: c.tenantId, rfqId: null }, data: { relationshipOwnerId: owner } });
  return { before, after: c.shares, kind };
}
/** Sets the owner of a bid that has none, for example while it is edited, and of its client. */
export async function firstCredit(tx: Tx, tenantId: string, rfqId: string, ownerId: string, by: By) {
  await changeCredit(tx, { tenantId, type: "DEAL", id: rfqId, shares: [{ ownerId, share: 100 }], way: "CORRECTION", by });
  const r = await tx.rfq.findUniqueOrThrow({ where: { id: rfqId }, select: { clientId: true } }); if (r.clientId) await firstClientOwner(tx, tenantId, r.clientId, ownerId, by);
}

/**
 * Money that SAMPTREK reports becomes entries of the difference, dated the day it was reported. It reports one total per project, so
 * entries people typed in are taken off first: the same payment is never counted twice.
 */
export async function syncPayments(tx: Tx, tenantId: string, projectId?: string) {
  const rows = await tx.projectTracking.findMany({ where: { tenantId, bidId: { not: null }, paidAmount: { not: null }, ...(projectId ? { id: projectId } : {}) }, select: { id: true, bidId: true, paidAmount: true, currency: true, lastUpdateAt: true, externalRef: true, externalId: true } }); if (!rows.length) return 0;
  const bids = new Map((await tx.bid.findMany({ where: { id: { in: rows.map((r) => r.bidId!) } }, select: { id: true, rfqId: true, currency: true } })).map((b) => [b.id, b])); let made = 0; const tz = (await tatConfig(tx as never, tenantId)).timezone;
  for (const r of rows) {
    const b = bids.get(r.bidId!); if (!b) continue; const dealId = b.rfqId ?? b.id, currency = r.currency ?? b.currency;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`payments:${dealId}`}))`;
    const have = await tx.revenueEntry.findMany({ where: { tenantId, dealId, kind: "COLLECTED", voidedAt: null, currency }, select: { amount: true, source: true } }); const sum = (l: typeof have) => l.reduce((a, x) => a.plus(x.amount), new Prisma.Decimal(0));
    const auto = sum(have.filter((x) => x.source === "SAMPTREK")); let diff = r.paidAmount!.minus(sum(have)); if (diff.lt(0)) diff = Prisma.Decimal.max(diff, auto.neg()); if (diff.abs().lt(0.01)) continue;
    await tx.revenueEntry.create({ data: { tenantId, dealId, kind: "COLLECTED", day: new Date(`${localDay(r.lastUpdateAt ?? new Date(), tz)}T00:00:00Z`), amount: diff, currency, reference: r.externalRef ?? r.externalId, source: "SAMPTREK", createdBy: "SAMPTREK" } }); made++;
  }
  return made;
}
