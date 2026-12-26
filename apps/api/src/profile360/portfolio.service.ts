import { Injectable } from "@nestjs/common";
import { concentration, countryByCode, SERVICE_NAMES, type PartnerSide } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import type { AuthUser } from "../common/context";
import { PartnersService, type Known } from "../partners/partners.service";
import { rights360 } from "./facts";

const DAY = 86400_000; const who = (k: Known) => ({ id: k.partner.id, code: k.partner.code, name: k.partner.name, logoUrl: k.partner.logoUrl });
interface Need { kind: "country" | "service"; key: string; label: string; orders: number; vendors: number; top: ReturnType<typeof who>; share: number; alternatives: (ReturnType<typeof who> & { score: number | null; orders: number })[] }

/** Client opportunities and concentration, and how much depends on single vendors. Built from the same figures as the classes. */
@Injectable()
export class Portfolio360 {
  constructor(private prisma: PrismaService, private partners: PartnersService) {}
  async read(u: AuthUser, side: PartnerSide) {
    const tenantId = u.tenantId as string, money = rights360(u, side).money, snap = await this.partners.snapshot(tenantId), all = [...snap[side].values()]; const key = side === "CLIENT" ? "awardedValue" : "businessValue", n = side === "CLIENT" ? "won" : "orders"; const worth = (k: Known) => k.figures[key] ?? 0;
    const by = money ? worth : (k: Known) => k.figures[n] ?? 0; const total = all.reduce((a, k) => a + Math.max(0, by(k)), 0); const shares = [...all].filter((k) => by(k) > 0).sort((a, b) => by(b) - by(a)).slice(0, 10).map((k) => ({ ...who(k), value: money ? by(k) : null, count: k.figures[n] ?? 0, share: Math.round((by(k) / total) * 1000) / 10 }));
    const base = { side, currency: snap.base, money, measure: money ? "value" : "count", missing: money ? snap.missing : [], concentration: concentration(all.map(by)), shares, companies: all.length, active: all.filter((k) => by(k) > 0).length };
    if (side === "CLIENT") {
      const moved = all.filter((k) => k.figures.growth !== null && k.figures.growth !== undefined && k.figures.growth !== 0).map((k) => ({ ...who(k), change: k.figures.growth!, requests: k.figures.requests ?? 0 }));
      const open = all.flatMap((k) => { const l = k.cases.filter((c) => !c.result && c.submittedAt); if (!l.length) return []; const known = l.filter((c) => c.quoted !== null), value = known.reduce((a, c) => a + c.quoted!, 0), rate = k.figures.winRate ?? null; return [{ ...who(k), open: l.length, value: money && known.length ? Math.round(value) : null, winRate: rate, expected: money && known.length && rate !== null ? Math.round((value * rate) / 100) : null, oldestDays: Math.floor((+snap.now - Math.min(...l.map((c) => +c.submittedAt!))) / DAY) }]; }).sort((a, b) => (b.expected ?? b.value ?? 0) - (a.expected ?? a.value ?? 0) || b.open - a.open);
      const quiet = all.filter((k) => (k.figures.won ?? 0) > 0 && (k.figures.daysSinceRequest ?? 0) >= 60).map((k) => ({ ...who(k), days: k.figures.daysSinceRequest!, won: k.figures.won ?? 0 })).sort((a, b) => b.won - a.won || b.days - a.days);
      return { ...base, growing: moved.filter((m) => m.change > 0).sort((a, b) => b.change - a.change).slice(0, 8), declining: moved.filter((m) => m.change < 0).sort((a, b) => a.change - b.change).slice(0, 8), open: open.slice(0, 12), openTotals: { clients: open.length, bids: open.reduce((a, o) => a + o.open, 0), value: money ? open.reduce((a, o) => a + (o.value ?? 0), 0) : null, expected: money ? open.reduce((a, o) => a + (o.expected ?? 0), 0) : null }, quiet: quiet.slice(0, 8) };
    }
    return { ...base, needs: await this.needs(tenantId, snap.VENDOR, new Date(+snap.now - 730 * DAY)) };
  }
  /** For every country and service that was ordered: how much goes to the largest vendor, and who else could do it. */
  private async needs(tenantId: string, vendors: Map<string, Known>, since: Date): Promise<Need[]> {
    const orders = await this.prisma.purchaseOrder.findMany({ where: { tenantId, archivedAt: null, status: { notIn: ["CANCELLED", "DECLINED"] }, issuedAt: { gte: since }, bidId: { not: null } }, select: { vendorId: true, bidId: true } });
    const bids = new Map((await this.prisma.bid.findMany({ where: { tenantId, id: { in: [...new Set(orders.map((o) => o.bidId!))] } }, select: { id: true, category: true, countries: { select: { country: true } }, rfq: { select: { countries: true } } } })).map((b) => [b.id, b])); const groups = new Map<string, Map<string, number>>();
    for (const o of orders) { const b = bids.get(o.bidId!); if (!b || !vendors.has(o.vendorId)) continue; const lands = b.rfq?.countries.length ? b.rfq.countries : b.countries.map((c) => c.country); for (const k of [...new Set(lands.map((c) => `country|${c}`)), ...(b.category ? [`service|${b.category}`] : [])]) { const m = groups.get(k) ?? new Map<string, number>(); m.set(o.vendorId, (m.get(o.vendorId) ?? 0) + 1); groups.set(k, m); } }
    return [...groups].map(([k, m]): Need => {
      const [kind, key] = k.split("|") as ["country" | "service", string]; const l = [...m].sort((a, b) => b[1] - a[1]), all = l.reduce((a, [, n]) => a + n, 0), top = vendors.get(l[0][0])!; const label = kind === "country" ? countryByCode(key)?.name ?? key : SERVICE_NAMES[key] ?? key;
      const can = (v: Known) => m.has(v.partner.id) || (kind === "country" ? v.partner.countriesCovered.includes(key) || v.partner.country === key : v.partner.services.some((s) => s.toLowerCase().includes(label.toLowerCase().split("-")[0])));
      const alternatives = [...vendors.values()].filter((v) => v.partner.id !== top.partner.id && v.partner.status === "ACTIVE" && can(v)).map((v) => ({ ...who(v), score: v.standing.score, orders: m.get(v.partner.id) ?? 0 })).sort((a, b) => b.orders - a.orders || (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name)).slice(0, 4);
      return { kind, key, label, orders: all, vendors: l.length, top: who(top), share: Math.round((l[0][1] / all) * 100), alternatives };
    }).sort((a, b) => b.share - a.share || b.orders - a.orders).slice(0, 40);
  }
}
