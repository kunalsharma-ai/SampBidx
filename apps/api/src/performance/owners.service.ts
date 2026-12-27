import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { ownerKey, type CreditShare } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { can, type AuthUser } from "../common/context";
import { z } from "../common/zod";
import { storeLogo } from "../documents/logo";
import { changeCredit, type Way } from "./credit";
import { HubFacts, type Hub } from "./hub.facts";
import { PerformanceNews } from "./news";

const text = (n: number) => z.string().trim().max(n).nullish().transform((v) => (v === "" ? null : v));
export const OWNER = z.object({ name: z.string().trim().min(2, "Enter the full name").max(120), userId: z.string().uuid().nullish(), email: z.string().trim().toLowerCase().email("Enter a valid e-mail").nullish().or(z.literal("").transform(() => null)), phone: text(40), designation: text(120), note: text(2000), teamIds: z.array(z.string().uuid()).max(200).optional() });
export const SHARES = z.array(z.object({ ownerId: z.string().uuid(), share: z.number().positive().max(100).refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "At most two decimals") })).min(1).max(10);

@Injectable()
export class OwnersService implements OnModuleInit {
  private log = new Logger("Owners");
  constructor(private prisma: PrismaService, private audit: AuditService, private facts: HubFacts, private news: PerformanceNews) {}

  /**
   * Names an organisation starts with, from the environment and not from the source code, because they are people:
   * RELATIONSHIP_OWNERS="organisation-address=First Person;Second Person". They are added once, only while the directory is empty.
   */
  async onModuleInit() { await this.seed(process.env.RELATIONSHIP_OWNERS).catch((e) => this.log.warn(`The first names could not be added: ${(e as Error).message}`)); }
  async seed(value: string | undefined) {
    const m = /^([^=]+)=(.+)$/s.exec(value?.trim() ?? ""); if (!m) return 0; const t = await this.prisma.tenant.findUnique({ where: { slug: m[1].trim() }, select: { id: true } }); if (!t || (await this.prisma.relationshipOwner.count({ where: { tenantId: t.id } }))) return 0;
    const names = [...new Map(m[2].split(";").map((n) => n.trim().replace(/\s+/g, " ")).filter((n) => n.length > 1).reverse().map((n) => [ownerKey(n), n])).entries()];
    return (await this.prisma.relationshipOwner.createMany({ data: names.map(([nameKey, name]) => ({ tenantId: t.id, name, nameKey })), skipDuplicates: true })).count;
  }

  /** For the field on every form. Inactive people are left out, except the one a record already has. */
  async choices(u: AuthUser, keep?: string) {
    const rows = await this.prisma.relationshipOwner.findMany({ where: { tenantId: u.tenantId as string, OR: [{ active: true }, ...(keep ? [{ id: keep }] : [])] }, orderBy: { name: "asc" }, select: { id: true, name: true, designation: true, photoUrl: true, active: true, userId: true } });
    return { items: rows.map(({ userId, ...r }) => ({ ...r, me: userId === u.id })), canAdd: can(u, "rp_owners", "edit") && (!u.access.rp_owners.actions || u.access.rp_owners.actions.includes("create")), canChange: can(u, "rp_ownership", "edit") };
  }

  async directory(u: AuthUser) {
    const tenantId = u.tenantId as string;
    const [rows, users, teams, clients, deals] = await Promise.all([
      this.prisma.relationshipOwner.findMany({ where: { tenantId }, orderBy: [{ active: "desc" }, { name: "asc" }] }), this.prisma.user.findMany({ where: { tenantId, archivedAt: null }, select: { id: true, name: true, email: true, status: true }, orderBy: { name: "asc" } }), this.prisma.workspace.findMany({ where: { tenantId, archivedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      this.prisma.company.groupBy({ by: ["relationshipOwnerId"], where: { tenantId, archivedAt: null, relationshipOwnerId: { not: null } }, _count: true }), this.prisma.rfq.groupBy({ by: ["relationshipOwnerId"], where: { tenantId, archivedAt: null, relationshipOwnerId: { not: null } }, _count: true }),
    ]);
    const linked = new Set(rows.map((r) => r.userId).filter(Boolean)); const n = (l: { relationshipOwnerId: string | null; _count: number }[], id: string) => l.find((x) => x.relationshipOwnerId === id)?._count ?? 0; const user = new Map(users.map((x) => [x.id, x]));
    return {
      items: rows.map(({ nameKey, tenantId: _t, ...r }) => { const same = r.userId ? [] : users.filter((x) => !linked.has(x.id) && ownerKey(x.name) === nameKey); return { ...r, user: r.userId ? { id: r.userId, name: user.get(r.userId)?.name ?? "Archived account", email: user.get(r.userId)?.email ?? null } : null, suggestion: same.length === 1 ? { id: same[0].id, name: same[0].name, email: same[0].email } : null, clients: n(clients, r.id), bids: n(deals, r.id) }; }),
      users: users.filter((x) => x.status === "ACTIVE").map((x) => ({ id: x.id, name: x.name, email: x.email, linked: linked.has(x.id) })), teams,
    };
  }

  private async check(u: AuthUser, b: { userId?: string | null; teamIds?: string[] }, id?: string) {
    const tenantId = u.tenantId as string;
    if (b.userId) { if (!(await this.prisma.user.findFirst({ where: { id: b.userId, tenantId }, select: { id: true } }))) throw new BadRequestException("User account not found"); const o = await this.prisma.relationshipOwner.findFirst({ where: { tenantId, userId: b.userId, id: id ? { not: id } : undefined }, select: { name: true } }); if (o) throw new ConflictException({ message: `This user account already belongs to ${o.name}`, fields: [{ path: "userId", message: "Already used" }] }); }
    if (b.teamIds?.length && (await this.prisma.workspace.count({ where: { tenantId, id: { in: b.teamIds } } })) !== new Set(b.teamIds).size) throw new BadRequestException("Workspace not found");
  }
  private same(e: unknown): never { if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new ConflictException({ message: "This person is already in the directory", fields: [{ path: "name", message: "Already in the directory" }] }); throw e; }
  /** Nobody else than an administrator links accounts, because a link shows that person their figures. */
  async add(u: AuthUser, b: z.infer<typeof OWNER>) {
    await this.check(u, b); const name = b.name.replace(/\s+/g, " ");
    const twin = await this.prisma.relationshipOwner.findUnique({ where: { tenantId_nameKey: { tenantId: u.tenantId as string, nameKey: ownerKey(name) } } }); if (twin) throw new ConflictException({ message: `${twin.name} is already in the directory${twin.active ? "" : ", but not active"}`, fields: [{ path: "name", message: "Already in the directory" }], existing: { id: twin.id, name: twin.name, active: twin.active } });
    const o = await this.prisma.relationshipOwner.create({ data: { ...b, name, nameKey: ownerKey(name), tenantId: u.tenantId as string, createdById: u.id } }).catch((e) => this.same(e));
    await this.audit.log(u, "owner.created", { entityType: "relationship_owner", entityId: o.id, after: { name: o.name, linked: !!o.userId } }); return o;
  }
  async one(u: AuthUser, id: string) { const o = await this.prisma.relationshipOwner.findFirst({ where: { id, tenantId: u.tenantId as string } }); if (!o) throw new NotFoundException("This person is not in the directory"); return o; }
  async edit(u: AuthUser, id: string, b: Partial<z.infer<typeof OWNER>>) {
    const o = await this.one(u, id); await this.check(u, b, id); const name = b.name?.replace(/\s+/g, " "); const data = { ...b, ...(name ? { name, nameKey: ownerKey(name) } : {}) };
    const n = await this.prisma.relationshipOwner.update({ where: { id }, data }).catch((e) => this.same(e)); const keys = Object.keys(b) as (keyof typeof o)[]; await this.audit.log(u, "owner.updated", { entityType: "relationship_owner", entityId: id, before: Object.fromEntries(keys.map((k) => [k, o[k]])), after: Object.fromEntries(keys.map((k) => [k, n[k as keyof typeof n]])) }); return n;
  }
  async status(u: AuthUser, id: string, active: boolean) {
    const o = await this.one(u, id); if (o.active === active) return o; const n = await this.prisma.relationshipOwner.update({ where: { id }, data: { active } });
    await this.audit.log(u, active ? "owner.activated" : "owner.deactivated", { entityType: "relationship_owner", entityId: id, before: { active: o.active }, after: { active } }); return n;
  }
  async photo(u: AuthUser, id: string, data: string | null) { await this.one(u, id); const photoUrl = data ? await storeLogo(this.prisma, u.tenantId as string, u.id, data) : null; await this.prisma.relationshipOwner.update({ where: { id }, data: { photoUrl } }); await this.audit.log(u, "owner.photo_changed", { entityType: "relationship_owner", entityId: id }); return { photoUrl }; }

  // ---------------------------------------------------------------- Ownership
  private who(h: Hub, shares: CreditShare[]) { return shares.map((s) => ({ ...s, name: h.owner.get(s.ownerId)?.name ?? "Unknown" })); }
  /** Clients and owners with their business, limited to what this person may see. */
  async overview(u: AuthUser, query: Record<string, string>) {
    const h = await this.facts.load(u, query); const p = h.mine; const all = await this.prisma.company.findMany({ where: { tenantId: h.tenantId, type: { not: "VENDOR" }, archivedAt: null }, select: { id: true, name: true, relationshipOwnerId: true, industry: true, clientCategory: true, country: true, createdAt: true } });
    const seen = new Map<string, typeof p.deals>(); for (const d of p.visible()) seen.set(d.client.id, [...(seen.get(d.client.id) ?? []), d]); const firsts = new Map<string, string>(); for (const d of h.all.deals) { const f = firsts.get(d.client.id); if (!f || d.received < f) firsts.set(d.client.id, d.received); }
    const M = ["awarded", "confirmed", "lost_value", "collected"] as const; const by = Object.fromEntries(M.map((m) => { const x = new Map<string, number>(); for (const e of p.within(m, h.span)) x.set(e.deal.client.id, (x.get(e.deal.client.id) ?? 0) + (e.value ?? 0)); return [m, x]; })) as Record<(typeof M)[number], Map<string, number>>;
    const inSpan = (d: string | null) => !!d && (!h.span.from || d >= h.span.from) && (!h.span.to || d <= h.span.to); const money = (v: number) => (h.see.money ? Math.round(v * 100) / 100 : null);
    const clients = all.filter((c) => seen.has(c.id) || h.see.company || (h.me && c.relationshipOwnerId === h.me.id)).filter((c) => !h.f.clientId?.length || h.f.clientId.includes(c.id)).filter((c) => !h.f.ownerId?.length || h.f.ownerId.includes(c.relationshipOwnerId ?? "-")).map((c) => {
      const l = seen.get(c.id) ?? []; const open = l.filter((d) => !["won", "lost", "rejected", "cancelled"].includes(d.state)); const last = l.flatMap((d) => [d.received, d.submitted, d.decided]).filter(Boolean).sort().pop() ?? null; const won = l.some((d) => d.state === "won"); const days = last ? (Date.parse(h.today) - Date.parse(last)) / 86400_000 : null; const worth = (d: (typeof l)[number]) => Number(p.input.rates.convert(Number(d.quoted) ? d.quoted! : d.estimated ?? 0, d.currency, h.base, h.today) ?? 0);
      return { id: c.id, name: c.name, industry: c.industry, category: c.clientCategory, country: c.country, owner: c.relationshipOwnerId ? { id: c.relationshipOwnerId, name: h.owner.get(c.relationshipOwnerId)?.name ?? "Unknown" } : null, acquired: firsts.get(c.id) ?? null, last, status: open.length ? "Active" : days !== null && days > 180 ? "Dormant" : won ? "Customer" : l.length ? "Prospect" : "No business yet", rfqs: l.filter((d) => inSpan(d.received)).length, submitted: l.filter((d) => inSpan(d.submitted)).length, won: l.filter((d) => d.state === "won" && inSpan(d.decided)).length, lost: l.filter((d) => d.state === "lost" && inSpan(d.decided)).length,
        estimated: money(l.filter((d) => inSpan(d.received)).reduce((a, d) => a + worth(d), 0)), pending: money(open.reduce((a, d) => a + worth(d), 0)), awarded: money(by.awarded.get(c.id) ?? 0), confirmed: money(by.confirmed.get(c.id) ?? 0), collected: money(by.collected.get(c.id) ?? 0), lostValue: money(by.lost_value.get(c.id) ?? 0) };
    }).sort((a, b) => (b.awarded ?? 0) - (a.awarded ?? 0) || b.rfqs - a.rfqs || a.name.localeCompare(b.name));
    const free = h.deals.filter((d) => !d.credits.length && p.visible().includes(d)); const recent = await this.prisma.ownershipChange.findMany({ where: { tenantId: h.tenantId, kind: { not: "FIRST" } }, orderBy: { at: "desc" }, take: 200 }); const ids = new Set([...clients.map((c) => c.id), ...p.visible().map((d) => d.id)]); const named = new Map<string, string>([...all.map((c) => [c.id, c.name] as const), ...h.deals.map((d) => [d.id, `${d.ref} ${d.title}`] as const)]);
    return { currency: h.base, label: h.label, clients, missing: { bids: free.length, clients: clients.filter((c) => !c.owner).length }, canManage: can(u, "rp_ownership", "edit"), changes: recent.filter((r) => ids.has(r.entityId)).slice(0, 25).map((r) => ({ id: r.id, type: r.entityType, record: named.get(r.entityId) ?? "", shares: this.who(h, r.shares as unknown as CreditShare[]), kind: r.kind, from: r.from, reason: r.reason, byName: r.byName, at: r.at })) };
  }
  /** Bids and clients nobody is named for yet. */
  async missing(u: AuthUser) {
    const h = await this.facts.load(u, { period: "all" }); const clients = await this.prisma.company.findMany({ where: { tenantId: h.tenantId }, select: { id: true, relationshipOwnerId: true } }); const own = new Map(clients.map((c) => [c.id, c.relationshipOwnerId]));
    const seen = h.mine.visible(); return { items: h.deals.filter((d) => !d.credits.length && seen.includes(d)).sort((a, b) => b.received.localeCompare(a.received)).slice(0, 1000).map((d) => { const o = own.get(d.client.id); return { id: d.id, ref: d.ref, title: d.title, client: d.client, received: d.received, state: d.state, executive: d.executive?.name ?? null, suggestion: o && h.owner.get(o)?.active ? { id: o, name: h.owner.get(o)!.name } : null }; }) };
  }
  private async record(u: AuthUser, h: Hub, type: "DEAL" | "CLIENT", id: string) {
    if (type === "DEAL") { const d = h.deal.get(id); if (!d || !h.mine.visible().includes(d)) throw new NotFoundException("Bid not found"); return { name: `${d.ref} ${d.title}`, link: d.rfqId ? `/rfqs/${d.rfqId}` : `/bids/${d.bidId}`, teamId: d.teamId }; }
    const c = await this.prisma.company.findFirst({ where: { id, tenantId: h.tenantId, type: { not: "VENDOR" } }, select: { name: true } }); if (!c || (!h.see.company && !h.mine.visible().some((d) => d.client.id === id))) throw new NotFoundException("Client not found"); return { name: c.name, link: `/clients/${id}`, teamId: null };
  }
  async history(u: AuthUser, type: "DEAL" | "CLIENT", id: string) {
    const h = await this.facts.load(u, { period: "all" }); const r = await this.record(u, h, type, id); const rows = await this.prisma.ownershipChange.findMany({ where: { tenantId: h.tenantId, entityType: type, entityId: id }, orderBy: { at: "desc" } });
    return { name: r.name, canChange: can(u, "rp_ownership", "edit"), items: rows.map((x, i) => ({ id: x.id, kind: x.kind, from: x.from, reason: x.reason, byName: x.byName, at: x.at, shares: this.who(h, x.shares as unknown as CreditShare[]), before: rows[i + 1] ? this.who(h, rows[i + 1].shares as unknown as CreditShare[]) : null })) };
  }
  async change(u: AuthUser, b: { type: "DEAL" | "CLIENT"; ids: string[]; shares: CreditShare[]; way: Way; from?: string | null; reason?: string | null; /** Clients: also their bids. OPEN: without a result, ALL: every one */ bids?: "NONE" | "OPEN" | "ALL" }) {
    if (!can(u, "rp_ownership", "edit")) throw new ForbiddenException("You cannot change the ownership of business"); const h = await this.facts.load(u, { period: "all" }); const records = [] as { type: "DEAL" | "CLIENT"; id: string; name: string; link: string; teamId: string | null }[]; const add = async (type: "DEAL" | "CLIENT", id: string) => { if (!records.some((r) => r.id === id)) records.push({ type, id, ...(await this.record(u, h, type, id)) }); };
    for (const id of new Set(b.ids)) { await add(b.type, id); if (b.type === "CLIENT" && b.bids && b.bids !== "NONE") for (const d of h.mine.visible().filter((d) => d.client.id === id && (b.bids === "ALL" || !["won", "lost", "rejected", "cancelled"].includes(d.state)))) await add("DEAL", d.id); }
    const last = new Set((await this.prisma.ownershipChange.findMany({ where: { tenantId: h.tenantId, entityId: { in: records.map((r) => r.id) } }, select: { entityId: true } })).map((x) => x.entityId)); if (records.some((r) => last.has(r.id)) && !b.reason?.trim()) throw new BadRequestException({ message: "Give a reason for changing the owner", fields: [{ path: "reason", message: "Required" }] });
    if (b.from && b.from > h.today) throw new BadRequestException({ message: "The day cannot be in the future", fields: [{ path: "from", message: "In the future" }] });
    const done = await this.prisma.$transaction(async (tx) => { const out = []; for (const r of records) out.push({ r, ...(await changeCredit(tx, { tenantId: h.tenantId, type: r.type, id: r.id, shares: b.shares, way: b.way, from: b.from, reason: b.reason, by: { id: u.id, name: u.name } })) }); return out; }, { timeout: 60_000 });
    for (const x of done) await this.audit.log(u, "ownership.changed", { entityType: x.r.type === "DEAL" ? "rfq" : "company", entityId: x.r.id, before: { owners: this.who(h, x.before) }, after: { owners: this.who(h, x.after) }, details: { record: x.r.name, way: x.kind, from: b.from, reason: b.reason } });
    const gone = [...new Set(done.flatMap((x) => x.before.map((s) => s.ownerId)))].filter((id) => !b.shares.some((s) => s.ownerId === id)); const what = done.length === 1 ? done[0].r.name : `${done.length} records`; const link = done.length === 1 ? done[0].r.link : "/performance/me";
    await this.news.tell(h.tenantId, gone.length ? "handover" : "attributed", b.shares.map((s) => s.ownerId), `${what} ${done.length === 1 ? "was" : "were"} attributed to {name}`, { except: u.id, link, teamId: done[0]?.r.teamId }); if (gone.length) await this.news.tell(h.tenantId, "handover", gone, `${what} ${done.length === 1 ? "is" : "are"} no longer attributed to {name}`, { except: u.id, link: "/performance/me" });
    return { changed: done.length };
  }
}
