import { ForbiddenException, Injectable } from "@nestjs/common";
import { BI_STATES, localDay, perfPeriod, dayBefore, SENT_KINDS, type DaySpan, type SentKind } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { can, type AuthUser } from "../common/context";
import { HubFacts, type Hub, type HubDeal } from "./hub.facts";

const inside = (d: string, s: DaySpan) => (!s.from || d >= s.from) && (!s.to || d <= s.to);
const CLOSED = ["won", "lost", "rejected", "cancelled"];
export interface SentRow { id: string; kind: SentKind; at: Date; day: string; title: string; text: string | null; helper: string | null; ownerId: string; rfqId: string | null; incomingId: string | null; companyId: string | null; deal: HubDeal | null; open: boolean }

/** What every Relationship Owner sent from SampForce, and what became of it. Work is counted here; ranks and commissions never use it. */
@Injectable()
export class SendersPage {
  constructor(private prisma: PrismaService, private facts: HubFacts) {}

  /** Everything the reader may see, newest first, of all days. Requests and bids of other teams are left out, except for one's own. */
  private async rows(h: Hub, ids: string[]): Promise<SentRow[]> {
    const senders = new Map((await this.prisma.salesSender.findMany({ where: { tenantId: h.tenantId, ownerId: { in: ids } }, select: { id: true, ownerId: true } })).map((s) => [s.id, s.ownerId as string])); if (!senders.size) return [];
    const seen = new Set(h.mine.visible().map((d) => d.id)), clients = can(h.u, "clients");
    return (await this.prisma.senderActivity.findMany({ where: { tenantId: h.tenantId, senderId: { in: [...senders.keys()] } }, orderBy: [{ at: "desc" }, { id: "asc" }] })).flatMap((a) => {
      const ownerId = senders.get(a.senderId)!, open = !!a.rfqId && seen.has(a.rfqId); if (!h.see.company && ownerId !== h.me?.id && !open && !(a.kind === "CLIENT" && clients)) return [];
      return [{ id: a.id, kind: a.kind as SentKind, at: a.at, day: localDay(a.at, h.tz), title: a.title, text: a.text, helper: a.helper, ownerId, rfqId: a.rfqId, incomingId: a.incomingId, companyId: a.companyId, deal: a.rfqId ? h.deal.get(a.rfqId) ?? null : null, open }];
    });
  }

  /** Money of the bids behind these requests, only the share that belongs to the person who sent them. */
  private worth(h: Hub, m: "awarded" | "collected", l: SentRow[]) { if (!h.see.money) return null; const by = new Map(l.filter((r) => r.kind === "REQUEST" && r.rfqId).map((r) => [r.rfqId!, r.ownerId])); let sum = 0; for (const e of h.all.events(m)) { const o = by.get(e.deal.id); if (o) sum += (e.value ?? 0) * h.all.credit(e, o); } return Math.round(sum * 100) / 100; }
  /** The requests of the chosen dates and how far each of them is today. */
  private sum(h: Hub, l: SentRow[]) {
    const n = (k: SentKind) => l.filter((r) => r.kind === k).length; const req = l.filter((r) => r.kind === "REQUEST"), deals = req.flatMap((r) => (r.deal ? [{ r, d: r.deal }] : [])); const sub = deals.filter((x) => x.d.submitted), won = deals.filter((x) => x.d.state === "won").length, lost = deals.filter((x) => x.d.state === "lost").length;
    const days = sub.map((x) => (Date.parse(x.d.submitted!) - Date.parse(x.r.day)) / 86400_000).filter((v) => v >= 0);
    return { requests: req.length, clients: n("CLIENT"), details: l.length - req.length - n("CLIENT"), total: l.length, bids: deals.length, submitted: sub.length, won, lost, open: deals.filter((x) => !CLOSED.includes(x.d.state)).length, conversion: won + lost ? Math.round((won / (won + lost)) * 1000) / 10 : null, days: days.length ? Math.round((days.reduce((a, v) => a + v, 0) / days.length) * 10) / 10 : null, awarded: this.worth(h, "awarded", l), collected: this.worth(h, "collected", l), last: l[0]?.at ?? null };
  }

  async page(u: AuthUser, query: Record<string, string>, one?: string) {
    const { take, kind, ...q } = query; const h = await this.facts.load(u, q); let ids = h.people.map((o) => o.id);
    if (one) { const id = one === "me" ? h.me?.id : one; if (!id) return { linked: false as const }; if (id !== h.me?.id && !(h.see.portfolio && h.maySee(id))) throw new ForbiddenException("You cannot see the activity of this person"); ids = [id]; } else if (h.f.ownerId?.length) ids = ids.filter((x) => h.f.ownerId!.includes(x));
    const all = await this.rows(h, ids), l = all.filter((r) => inside(r.day, h.span)); const total = this.sum(h, l); const face = (id: string) => { const o = h.owner.get(id); return { id, name: o?.name ?? "Unknown", photoUrl: o?.photoUrl ?? null }; };
    const months = []; for (let p = perfPeriod("MONTH", h.today, h.fy), i = 0; i < 12; i++, p = perfPeriod("MONTH", dayBefore(p.from), h.fy)) { const m = all.filter((r) => r.day >= p.from && r.day <= p.to); const req = m.filter((r) => r.kind === "REQUEST").length, cl = m.filter((r) => r.kind === "CLIENT").length; months.unshift({ key: p.key, label: p.label, requests: req, clients: cl, details: m.length - req - cl }); }
    const people = ids.map((id) => ({ ...face(id), active: h.owner.get(id)?.active ?? false, me: id === h.me?.id, ...this.sum(h, l.filter((r) => r.ownerId === id)) })).filter((p) => p.total).sort((a, b) => b.requests - a.requests || b.total - a.total || a.name.localeCompare(b.name));
    const kinds = Object.entries(SENT_KINDS).map(([key, k]) => ({ key, label: k.many, count: l.filter((r) => r.kind === key).length })).filter((k) => k.count); const list = kind ? l.filter((r) => r.kind === kind) : l, shown = list.slice(0, Math.min(500, Math.max(1, Number(take) || 20)));
    const linked = await this.prisma.salesSender.count({ where: { tenantId: h.tenantId, ownerId: { in: ids } } }); const wait = can(u, "rp_owners") && !one ? await this.prisma.salesSender.count({ where: { tenantId: h.tenantId, ownerId: null, ignored: false } }) : 0;
    return { linked: true as const, currency: h.base, label: h.label, range: h.span, own: one ? ids[0] === h.me?.id : !h.see.people, accounts: linked, unknown: wait, money: h.see.money, open: h.see.portfolio, total, before: h.before ? all.filter((r) => r.kind === "REQUEST" && inside(r.day, h.before!)).length : null, months, people, kinds, count: list.length, items: await this.items(h, shown, face) };
  }

  private async items(h: Hub, l: SentRow[], face: (id: string) => { id: string; name: string; photoUrl: string | null }) {
    const incoming = new Map((await this.prisma.incomingRfq.findMany({ where: { id: { in: l.map((r) => r.incomingId).filter((x): x is string => !!x) } }, select: { id: true, clientName: true, state: true, files: true } })).map((i) => [i.id, i])); const companies = new Map((await this.prisma.company.findMany({ where: { tenantId: h.tenantId, id: { in: l.map((r) => r.companyId).filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));
    return l.map((r) => {
      const i = r.incomingId ? incoming.get(r.incomingId) : undefined; const mineNow = r.deal ? h.all.now(r.deal).some((s) => s.ownerId === r.ownerId) : null;
      return { id: r.id, kind: r.kind, at: r.at, title: r.title, text: r.text, helper: r.helper, person: face(r.ownerId), client: r.kind === "CLIENT" ? null : r.deal?.client.name ?? i?.clientName ?? (r.companyId ? companies.get(r.companyId) ?? null : null), files: r.kind === "REQUEST" ? ((i?.files as unknown[] | undefined)?.length ?? 0) : 0, ref: r.deal?.ref ?? null, state: r.kind === "REQUEST" ? r.deal?.state ?? null : null, stateLabel: r.kind !== "REQUEST" ? null : r.deal ? BI_STATES[r.deal.state] : i?.state === "SKIPPED" ? "Set aside" : i?.state === "FAILED" ? "Not usable yet" : i ? "Waits for transfer" : null, elsewhere: r.kind === "REQUEST" && mineNow === false, href: r.open ? `/rfqs/${r.rfqId}` : r.kind === "CLIENT" && r.companyId && companies.has(r.companyId) && can(h.u, "clients") ? `/clients/${r.companyId}` : null };
    });
  }

  /** For the report: the same figures and every single entry. */
  async table(h: Hub, ids: string[]) { const l = (await this.rows(h, ids)).filter((r) => inside(r.day, h.span)); return { total: this.sum(h, l), people: ids.map((id) => ({ id, name: h.owner.get(id)?.name ?? "Unknown", ...this.sum(h, l.filter((r) => r.ownerId === id)) })).filter((p) => p.total), items: l }; }
}
