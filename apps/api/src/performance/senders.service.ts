import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, type IncomingRfq, type SalesSender } from "@prisma/client";
import { senderKey, sentAt, sentBy, sentKind, type SentKind, type SentPerson } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import type { AuthUser } from "../common/context";
import { activeOwner, changeCredit, firstClientOwner, firstCredit } from "./credit";
import { PerformanceNews } from "./news";

type Tx = Prisma.TransactionClient; type Item = Record<string, unknown>;
interface Sent { kind: SentKind; externalId: string; item: Item; arrived: Date; mapped?: { name?: unknown; email?: unknown }; title: string; text?: string | null; rfqId?: string | null; incomingId?: string | null; companyId?: string | null; /** Older records are written down without a message */ quiet?: boolean }
interface Free { senderId: string; type: "DEAL" | "CLIENT"; id: string; ref: string; title: string; client: string | null; clientOwnerId: string | null; at: Date }
const text = (v: unknown, n: number) => (typeof v === "string" || typeof v === "number" ? String(v).trim().slice(0, n) || null : null);
const LINK = "/performance/sampforce?tab=accounts";

/**
 * Salespeople work in SampForce. Whatever they send is written down under their SampForce account; a person links that account with
 * the directory once. From then on everything the account sent, also before, belongs to that Relationship Owner.
 */
@Injectable()
export class SendersService {
  private filled = new Set<string>();
  constructor(private prisma: PrismaService, private audit: AuditService, private news: PerformanceNews) {}

  // ---------------------------------------------------------------- What arrives
  /** The account of a person, by number, then by address. Only an account that never had either is found by its name. */
  private async sender(tx: Tx, tenantId: string, p: SentPerson, at: Date): Promise<{ s: SalesSender; fresh: boolean }> {
    const key = senderKey(p), base = { tenantId, source: "SAMPFORCE" }; let old = await tx.salesSender.findUnique({ where: { tenantId_source_key: { ...base, key } } });
    if (!old && p.email) {
      const same = await tx.salesSender.findMany({ where: { ...base, email: p.email }, take: 3 });
      // SampForce began to send a number for an address known before, or left the number out this time
      const hit = p.id ? same.filter((s) => !s.externalId) : same; if (hit.length === 1) old = hit[0];
    }
    if (!old) return { fresh: true, s: await tx.salesSender.create({ data: { ...base, key, externalId: p.id, email: p.email, name: p.name, firstSeen: at, lastSeen: at } }) };
    const id = old.externalId ?? p.id;
    return { fresh: false, s: await tx.salesSender.update({ where: { id: old.id }, data: { name: p.name, email: p.email ?? old.email, externalId: id, ...(id && !old.externalId ? { key: `id:${id}` } : {}), ...(at > old.lastSeen ? { lastSeen: at } : {}), ...(at < old.firstSeen ? { firstSeen: at } : {}) } }) };
  }

  /** Writes one thing down, once. The same thing sent again only updates its words. */
  private async record(tenantId: string, x: Sent) {
    const { person, helper } = sentBy(x.item, x.mapped); if (!person) return null;
    const r = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`senders:${tenantId}`}, 0))`;
      const at = sentAt(x.item, x.arrived), key = { tenantId, source: "SAMPFORCE", kind: x.kind, externalId: x.externalId }; const old = await tx.senderActivity.findUnique({ where: { tenantId_source_kind_externalId: key }, include: { sender: true } }); const { s, fresh } = await this.sender(tx, tenantId, person, old?.at ?? at);
      const words = { title: x.title.slice(0, 300), text: x.text ?? null, helper, ...(x.rfqId ? { rfqId: x.rfqId } : {}), ...(x.incomingId ? { incomingId: x.incomingId } : {}), ...(x.companyId ? { companyId: x.companyId } : {}) };
      if (!old) { await tx.senderActivity.create({ data: { ...key, ...words, senderId: s.id, at } }); return { s, fresh }; }
      // An account that only had a name and now has a number is the same person on the same record
      const named = old.sender.key.startsWith("name:") && old.sender.name.toLowerCase() === s.name.toLowerCase(); const same = old.senderId === s.id;
      const move = same ? { nowSenderId: null, moveSeen: false } : named || !old.rfqId ? { senderId: s.id, nowSenderId: null, moveSeen: false } : old.nowSenderId === s.id ? {} : { nowSenderId: s.id, moveSeen: false };
      await tx.senderActivity.update({ where: { id: old.id }, data: { ...words, ...move } }); return { s, fresh };
    }, { timeout: 20_000, maxWait: 20_000 });
    if (r.fresh && !x.quiet && (await this.prisma.relationshipOwner.findFirst({ where: { tenantId, active: true }, select: { id: true } }))) await this.news.care(tenantId, "sender", `${r.s.name} sent something from SampForce and is not linked with a Relationship Owner yet`, LINK);
    return r.s;
  }

  request(row: IncomingRfq, values: Record<string, unknown>, quiet = false) {
    return this.record(row.tenantId, { kind: "REQUEST", externalId: row.externalId, item: row.payload as Item, arrived: row.receivedAt, mapped: { name: values.salesRep, email: values.salesRepEmail }, title: row.title, incomingId: row.id, rfqId: row.rfqId, quiet });
  }
  /** A client shared from SampForce. A new one belongs to whoever sent it; one that was here before keeps its owner. */
  async client(tenantId: string, companyId: string, item: Item, isNew: boolean) {
    const s = await this.record(tenantId, { kind: "CLIENT", externalId: companyId, item, arrived: new Date(), title: text(item.name, 300) ?? "Client", companyId }); if (!s?.ownerId || !isNew) return;
    await this.prisma.$transaction(async (tx) => { if (await tx.relationshipOwner.findFirst({ where: { id: s.ownerId!, active: true }, select: { id: true } })) await firstClientOwner(tx, tenantId, companyId, s.ownerId!, { id: null, name: "SampForce" }); });
  }
  /** Calls, meetings, notes, follow-ups and documents. A thing deleted there disappears here too. */
  async activity(tenantId: string, d: Item): Promise<string> {
    const id = text(d.id, 200); if (!id) throw new Error("The activity has no id"); const kind = sentKind(d.type ?? d.kind);
    if (d.archived === true || d.deleted === true) { const n = await this.prisma.senderActivity.deleteMany({ where: { tenantId, source: "SAMPFORCE", externalId: id, kind: { notIn: ["REQUEST", "CLIENT"] } } }); return n.count ? "deleted" : "unchanged"; }
    if (!sentBy(d).person) throw new Error("The activity names no salesperson (sales_rep)");
    const rfq = text(d.rfq_id, 200), client = text(d.client_id, 200); const [incoming, company] = await Promise.all([rfq ? this.prisma.incomingRfq.findUnique({ where: { tenantId_source_externalId: { tenantId, source: "SAMPFORCE", externalId: rfq } }, select: { id: true, rfqId: true } }) : null, client ? this.prisma.company.findFirst({ where: { tenantId, externalSource: "SAMPFORCE", externalId: client }, select: { id: true } }) : null]);
    // The kind can be corrected there. The thing stays one thing.
    await this.prisma.senderActivity.updateMany({ where: { tenantId, source: "SAMPFORCE", externalId: id, kind: { notIn: ["REQUEST", "CLIENT", kind] } }, data: { kind } });
    await this.record(tenantId, { kind, externalId: id, item: d, arrived: new Date(), title: text(d.title ?? d.subject, 300) ?? "Without a title", text: text(d.text ?? d.note ?? d.summary, 2000), incomingId: incoming?.id, rfqId: incoming?.rfqId, companyId: company?.id }); return "stored";
  }

  /** The owner of a bid that is made from a request. `later`: somebody unknown sent it, so nobody gets the credit until a person decides. */
  async creditOf(tx: Tx, row: Pick<IncomingRfq, "id" | "tenantId">): Promise<{ ownerId: string | null; later: boolean }> {
    const a = await tx.senderActivity.findFirst({ where: { tenantId: row.tenantId, incomingId: row.id, kind: "REQUEST" }, include: { sender: true } }); if (!a || a.sender.ignored) return { ownerId: null, later: false };
    const o = a.sender.ownerId ? await tx.relationshipOwner.findFirst({ where: { id: a.sender.ownerId, active: true }, select: { id: true } }) : null; return { ownerId: o?.id ?? null, later: !o };
  }
  arrived(tenantId: string, ownerId: string, r: { id: string; ref: string; title: string }) { return this.news.tell(tenantId, "attributed", [ownerId], `${r.ref} ${r.title} arrived from SampForce and was attributed to {name}`, { link: `/rfqs/${r.id}` }); }

  /** Requests and clients that came before this was written down. Credit is not touched. Once after each start of the server. */
  async backfill(tenantId: string) {
    if (this.filled.has(tenantId)) return 0; let made = 0, last = "";
    for (;;) {
      const rows = await this.prisma.$queryRaw<{ id: string }[]>`SELECT i."id" FROM "IncomingRfq" i WHERE i."tenantId" = ${tenantId} AND i."source" = 'SAMPFORCE' AND i."id" > ${last} AND NOT EXISTS (SELECT 1 FROM "SenderActivity" a WHERE a."incomingId" = i."id" AND a."kind" = 'REQUEST') ORDER BY i."id" LIMIT 200`; if (!rows.length) break; last = rows[rows.length - 1].id;
      for (const r of await this.prisma.incomingRfq.findMany({ where: { id: { in: rows.map((x) => x.id) } } })) if (await this.request(r, (r.taken ?? {}) as Item, true)) made++;
    }
    const known = new Set((await this.prisma.senderActivity.findMany({ where: { tenantId, kind: "CLIENT" }, select: { companyId: true } })).map((a) => a.companyId));
    for (const c of await this.prisma.company.findMany({ where: { tenantId, sources: { has: "SAMPFORCE" } }, select: { id: true, name: true, createdAt: true, sourceData: true } })) {
      const owner = (c.sourceData as { sampforce?: { owner?: unknown } } | null)?.sampforce?.owner; if (!owner || known.has(c.id)) continue;
      if (await this.record(tenantId, { kind: "CLIENT", externalId: c.id, item: { owner }, arrived: c.createdAt, title: c.name, companyId: c.id, quiet: true })) made++;
    }
    this.filled.add(tenantId); return made;
  }

  // ---------------------------------------------------------------- Who is who
  async accounts(u: AuthUser) {
    const tenantId = u.tenantId as string;
    const [rows, counts, owners, moves] = await Promise.all([
      this.prisma.salesSender.findMany({ where: { tenantId }, orderBy: { lastSeen: "desc" } }), this.prisma.senderActivity.groupBy({ by: ["senderId", "kind"], where: { tenantId }, _count: true }),
      this.prisma.relationshipOwner.findMany({ where: { tenantId }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true, userId: true, active: true, photoUrl: true } }), this.prisma.senderActivity.findMany({ where: { tenantId, nowSenderId: { not: null }, moveSeen: false, rfqId: { not: null } }, orderBy: { at: "desc" }, take: 200 }),
    ]);
    const mails = new Map((await this.prisma.user.findMany({ where: { tenantId, id: { in: owners.map((o) => o.userId).filter((x): x is string => !!x) } }, select: { id: true, email: true } })).map((x) => [x.id, x.email?.toLowerCase()])); const of = new Map(owners.map((o) => [o.id, o])), who = new Map(rows.map((r) => [r.id, r]));
    const free = await this.free(tenantId, rows.map((r) => r.id)); const n = (id: string, k: (x: string) => boolean) => counts.filter((c) => c.senderId === id && k(c.kind)).reduce((a, c) => a + c._count, 0);
    // Only the address says who it could be, and only when it fits exactly one person. A person still confirms it.
    const guess = (r: SalesSender) => { if (r.ownerId || r.ignored || !r.email) return null; const l = owners.filter((o) => o.active && (o.email?.toLowerCase() === r.email || (o.userId && mails.get(o.userId) === r.email))); return l.length === 1 ? { id: l[0].id, name: l[0].name } : null; };
    const bids = new Map((await this.prisma.rfq.findMany({ where: { tenantId, id: { in: moves.map((m) => m.rfqId!) } }, select: { id: true, ref: true, title: true, relationshipOwnerId: true } })).map((b) => [b.id, b])); const name = (id: string | null | undefined) => (id ? of.get(id)?.name ?? "Unknown" : null);
    return {
      owners: owners.filter((o) => o.active).map((o) => ({ value: o.id, label: o.name })),
      items: rows.map((r) => ({ id: r.id, name: r.name, email: r.email, number: r.externalId, owner: r.ownerId ? { id: r.ownerId, name: name(r.ownerId)!, photoUrl: of.get(r.ownerId)?.photoUrl ?? null, active: !!of.get(r.ownerId)?.active } : null, ignored: r.ignored, linkedAt: r.linkedAt, linkedByName: r.linkedByName, firstSeen: r.firstSeen, lastSeen: r.lastSeen, requests: n(r.id, (k) => k === "REQUEST"), clients: n(r.id, (k) => k === "CLIENT"), other: n(r.id, (k) => k !== "REQUEST" && k !== "CLIENT"), waiting: free.filter((f) => f.senderId === r.id).length, suggestion: guess(r) })),
      moves: moves.flatMap((m) => { const b = bids.get(m.rfqId!), to = who.get(m.nowSenderId!); if (!b || !to || (to.ownerId && to.ownerId === b.relationshipOwnerId)) return []; return [{ id: m.id, rfqId: b.id, ref: b.ref, title: b.title, from: who.get(m.senderId)?.name ?? "Unknown", to: to.name, toOwner: name(to.ownerId), owner: name(b.relationshipOwnerId) }]; }),
    };
  }
  private async one(u: AuthUser, id: string) { const s = await this.prisma.salesSender.findFirst({ where: { id, tenantId: u.tenantId as string } }); if (!s) throw new NotFoundException("This SampForce account is not known"); return s; }

  /** Links an account with a person, sets it aside, or undoes that. Credit given earlier stays as it is. */
  async link(u: AuthUser, id: string, b: { ownerId: string | null; ignored: boolean }) {
    const s = await this.one(u, id); if (b.ownerId && b.ignored) throw new BadRequestException("Link the account or set it aside, not both"); if (b.ownerId) await activeOwner(this.prisma, s.tenantId, b.ownerId); const set = !!b.ownerId || b.ignored;
    const n = await this.prisma.salesSender.update({ where: { id }, data: { ownerId: b.ownerId, ignored: b.ignored, linkedById: set ? u.id : null, linkedByName: set ? u.name : null, linkedAt: set ? new Date() : null } });
    await this.audit.log(u, b.ownerId ? "owner.sampforce_linked" : b.ignored ? "owner.sampforce_ignored" : "owner.sampforce_unlinked", { entityType: "relationship_owner", entityId: b.ownerId ?? s.ownerId ?? id, before: { owner: await this.news.nameOf(s.ownerId), setAside: s.ignored }, after: { account: s.name, owner: await this.news.nameOf(b.ownerId), setAside: b.ignored } });
    return { id: n.id, waiting: b.ownerId ? (await this.free(s.tenantId, [id])).length : 0 };
  }

  /** Bids and clients these accounts sent that belong to nobody. */
  private async free(tenantId: string, senders: string[]): Promise<Free[]> {
    const a = await this.prisma.senderActivity.findMany({ where: { tenantId, senderId: { in: senders }, OR: [{ kind: "REQUEST", rfqId: { not: null } }, { kind: "CLIENT", companyId: { not: null } }] }, orderBy: { at: "desc" }, select: { senderId: true, kind: true, at: true, rfqId: true, companyId: true } }); if (!a.length) return [];
    const [bids, clients] = await Promise.all([this.prisma.rfq.findMany({ where: { tenantId, relationshipOwnerId: null, archivedAt: null, id: { in: a.flatMap((x) => (x.kind === "REQUEST" ? [x.rfqId!] : [])) } }, select: { id: true, ref: true, title: true, client: { select: { name: true, relationshipOwnerId: true } } } }), this.prisma.company.findMany({ where: { tenantId, relationshipOwnerId: null, archivedAt: null, id: { in: a.flatMap((x) => (x.kind === "CLIENT" ? [x.companyId!] : [])) } }, select: { id: true, code: true, name: true } })]);
    const b = new Map(bids.map((x) => [x.id, x])), c = new Map(clients.map((x) => [x.id, x]));
    return a.flatMap((x): Free[] => { if (x.kind === "REQUEST") { const r = b.get(x.rfqId!); return r ? [{ senderId: x.senderId, type: "DEAL", id: r.id, ref: r.ref, title: r.title, client: r.client?.name ?? null, clientOwnerId: r.client?.relationshipOwnerId ?? null, at: x.at }] : []; } const r = c.get(x.companyId!); return r ? [{ senderId: x.senderId, type: "CLIENT", id: r.id, ref: r.code, title: r.name, client: null, clientOwnerId: null, at: x.at }] : []; });
  }
  async waiting(u: AuthUser, id: string) {
    const s = await this.one(u, id), l = await this.free(s.tenantId, [id]);
    return { name: s.name, owner: await this.news.nameOf(s.ownerId), items: await Promise.all(l.map(async ({ senderId: _s, clientOwnerId, ...x }) => ({ ...x, clientOwner: clientOwnerId && clientOwnerId !== s.ownerId ? await this.news.nameOf(clientOwnerId) : null }))) };
  }
  /** Gives the linked person what they sent before the link was made. Anything that got an owner meanwhile is left alone. */
  async assign(u: AuthUser, id: string, ids: string[]) {
    const s = await this.one(u, id); if (!s.ownerId) throw new BadRequestException("Link this account with a Relationship Owner first"); const owner = s.ownerId, o = await activeOwner(this.prisma, s.tenantId, owner); const by = { id: u.id, name: u.name }; let done = 0;
    for (const x of (await this.free(s.tenantId, [id])).filter((f) => ids.includes(f.id))) {
      const made = await this.prisma.$transaction(async (tx) => {
        if (x.type === "DEAL") { await tx.$executeRaw`SELECT 1 FROM "Rfq" WHERE id = ${x.id} FOR UPDATE`; if ((await tx.rfq.findUnique({ where: { id: x.id }, select: { relationshipOwnerId: true } }))?.relationshipOwnerId !== null) return false; await firstCredit(tx, s.tenantId, x.id, owner, by); return true; }
        await tx.$executeRaw`SELECT 1 FROM "Company" WHERE id = ${x.id} FOR UPDATE`; if ((await tx.company.findUnique({ where: { id: x.id }, select: { relationshipOwnerId: true } }))?.relationshipOwnerId !== null) return false; await changeCredit(tx, { tenantId: s.tenantId, type: "CLIENT", id: x.id, shares: [{ ownerId: owner, share: 100 }], way: "CORRECTION", by }); return true;
      }); if (made) done++;
    }
    if (done) { await this.audit.log(u, "ownership.sampforce_assigned", { entityType: "relationship_owner", entityId: owner, details: { account: s.name, owner: o.name, records: done } }); await this.news.tell(s.tenantId, "attributed", [owner], `${done} ${done === 1 ? "record" : "records"} from SampForce ${done === 1 ? "was" : "were"} attributed to {name}`, { except: u.id, link: "/performance/sampforce" }); }
    return { done };
  }
  /** SampForce names another salesperson now, and the credit stays all the same. */
  async keep(u: AuthUser, id: string) {
    const m = await this.prisma.senderActivity.findFirst({ where: { id, tenantId: u.tenantId as string, nowSenderId: { not: null } } }); if (!m) throw new NotFoundException("There is nothing to decide here any more");
    await this.prisma.senderActivity.update({ where: { id }, data: { moveSeen: true } }); await this.audit.log(u, "ownership.kept", { entityType: "rfq", entityId: m.rfqId ?? undefined, details: { title: m.title } }); return { ok: true };
  }
}
