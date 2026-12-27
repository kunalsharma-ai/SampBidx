import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { isMoney, metricDef, partnerGroups, quietDays, rankOf, type PartnerRow, type PartnerSide } from "@sampbidx/core";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import type { Known, Snapshot } from "./partners.service";

const DAY = 86400_000;
const csv = z.string().max(8000).transform((v) => v.split(",").map((x) => x.trim()).filter(Boolean)).optional();
const amount = z.coerce.number().min(0).max(1e13).optional(); const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();
export const FILTER = z.object({
  q: z.string().trim().max(200).optional(), class: csv, group: z.string().max(30).optional(), owner: csv, country: csv, region: csv, industry: csv, category: csv, service: csv, status: z.enum(["ACTIVE", "INACTIVE"]).optional(), ids: csv,
  minRequests: amount, maxRequests: amount, minValue: amount, maxValue: amount, minScore: amount, maxScore: amount, /** Business inside these dates */ from: DATE, to: DATE,
  sort: z.string().max(40).optional(), dir: z.enum(["asc", "desc"]).optional(), page: z.coerce.number().int().min(1).max(100_000).default(1), pageSize: z.coerce.number().int().min(1).max(200).default(25),
});
export type PartnerFilter = z.infer<typeof FILTER>;
export const readFilter = (q: Record<string, unknown>) => parse(FILTER, Object.fromEntries(Object.entries(q ?? {}).filter(([, v]) => v !== "" && v !== undefined)));

export const seesPartners = (u: AuthUser, s: PartnerSide) => (s === "CLIENT" ? can(u, "clients") && can(u, "client_intelligence") : can(u, "vendors") && can(u, "vendor_performance"));
export const seesMoney = (u: AuthUser, s: PartnerSide) => (s === "CLIENT" ? can(u, "client_value") && can(u, "view_selling") : can(u, "view_costs"));

/** Requests, orders or awards inside a range of dates, for filters and exports. */
export function inRange(k: Known, side: PartnerSide, from: Date | null, to: Date | null) {
  const inn = (d: Date | null | undefined) => !!d && (!from || d >= from) && (!to || d < to);
  if (side === "VENDOR") return { requests: k.records?.requests.filter((r) => inn(r.sentAt)).length ?? 0, won: k.records?.orders.filter((r) => inn(r.at)).length ?? 0, value: k.records?.orders.filter((r) => inn(r.at) && !r.cancelledAt).reduce((a, r) => a + (r.value ?? 0), 0) ?? 0 };
  const w = k.cases.filter((c) => c.result === "won" && inn(c.decidedAt ?? c.closedAt)); return { requests: k.cases.filter((c) => inn(c.receivedAt)).length, won: w.length, value: w.reduce((a, c) => a + (c.awarded ?? 0), 0) };
}

/** Shared by the lists, the dashboards and the exports: the same filter always finds the same records. */
export function selectPartners(snap: Snapshot, s: PartnerSide, f: PartnerFilter, money: boolean): Known[] {
  const g = f.group ? partnerGroups(s).find((x) => x.key === f.group) : undefined; if (f.group && !g) throw new BadRequestException("This group does not exist"); const quiet = quietDays(snap.rules[s]);
  if (!money && (f.minValue !== undefined || f.maxValue !== undefined)) throw new ForbiddenException("You cannot filter by value"); const q = f.q?.toLowerCase(); const from = f.from ? new Date(`${f.from}T00:00:00Z`) : null, to = f.to ? new Date(+new Date(`${f.to}T00:00:00Z`) + DAY) : null; const value = s === "CLIENT" ? "awardedValue" : "businessValue";
  const l = [...snap[s].values()].filter((k) => {
    const p = k.partner, x = k.figures, t = k.standing;
    if (f.ids?.length && !f.ids.includes(p.id)) return false; if (q && ![p.name, p.code, p.website, p.city, p.contact?.name, p.contact?.email].some((v) => v?.toLowerCase().includes(q))) return false;
    if (f.class?.length && !f.class.includes(t.classKey ?? "none")) return false; if (f.owner?.length && !f.owner.includes(p.ownerId ?? "none")) return false; if (f.country?.length && !f.country.includes(p.country ?? "")) return false; if (f.region?.length && !f.region.includes(p.region ?? "")) return false;
    if (f.industry?.length && !f.industry.includes(p.industry ?? "")) return false; if (f.category?.length && !f.category.includes(p.category ?? "")) return false; if (f.service?.length && !f.service.some((v) => p.services.includes(v))) return false; if (f.status && p.status !== f.status) return false;
    if ((f.minRequests !== undefined && (x.requests ?? 0) < f.minRequests) || (f.maxRequests !== undefined && (x.requests ?? 0) > f.maxRequests)) return false; if ((f.minValue !== undefined && (x[value] ?? 0) < f.minValue) || (f.maxValue !== undefined && (x[value] ?? 0) > f.maxValue)) return false;
    if ((f.minScore !== undefined && (t.score === null || t.score < f.minScore)) || (f.maxScore !== undefined && (t.score === null || t.score > f.maxScore))) return false; if (g && !g.test(partnerRow(k, s, snap), quiet)) return false;
    if (from || to) { const r = inRange(k, s, from, to); if (!r.requests && !r.won) return false; } return true;
  });
  const key = f.sort ?? (s === "CLIENT" ? "class" : "score"); const def = metricDef(s, key); if (def && isMoney(def) && !money) throw new ForbiddenException("You cannot sort by value"); if (!def && !["name", "class", "since", "last", "owner"].includes(key)) throw new BadRequestException("This list cannot be sorted like that");
  const of = (k: Known): string | number | null => (key === "name" ? k.partner.name.toLowerCase() : key === "class" ? rankOf(snap.rules[s], k.standing.classKey) : key === "since" ? +k.standing.since : key === "owner" ? k.partner.ownerId : key === "last" ? (k.figures.daysSinceActivity === null ? null : -(k.figures.daysSinceActivity ?? 0)) : key === "score" ? k.standing.score : k.figures[key] ?? null); const d = (f.dir ?? (key === "name" ? "asc" : "desc")) === "asc" ? 1 : -1;
  // Records without a value come last, whichever way the list is sorted.
  return l.sort((a, b) => { const x = of(a), y = of(b); if (x === null || y === null) { if (x !== y) return x === null ? 1 : -1; } else if (x !== y) return (x < y ? -1 : 1) * d; return (b.figures.won ?? b.figures.completed ?? 0) - (a.figures.won ?? a.figures.completed ?? 0) || (b.figures.requests ?? 0) - (a.figures.requests ?? 0) || a.partner.name.localeCompare(b.partner.name); });
}
export function partnerRow(k: Known, s: PartnerSide, snap: Snapshot): PartnerRow { return { side: s, classKey: k.standing.classKey, rank: rankOf(snap.rules[s], k.standing.classKey), score: k.standing.score, figures: k.figures, status: k.partner.status, verified: !!k.partner.verifiedAt }; }
