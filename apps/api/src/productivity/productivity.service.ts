import { Injectable, NotFoundException } from "@nestjs/common";
import { productivityPolicy, scorePeriod, SCORE_PERIODS, usualPace, performanceOf, type PerfSpan, type PerfTask, type PersonFacts, type ProductivityPolicy, type ScorePeriod } from "@sampbidx/core";
import type { AuthUser } from "../common/context";
import { PrismaService } from "../common/prisma.service";
import { bidWhere, rfqWhere } from "../common/scope";
import { WorkService, type Employee, type Filter, type Rules } from "../work/work.service";
import { loadFacts, type Facts } from "./facts";

/** Reading an organisation takes a moment, so people who look at the same time share the answer. */
/** How long read facts are used again. Large organisations take longer to read, so theirs are kept a little longer. */
const FRESH_MS = 20_000, MOST_FRESH_MS = 60_000;
export interface PerfRules extends Rules { policy: ProductivityPolicy }
export interface When { kind: ScorePeriod | "CUSTOM"; day?: string; from?: string; to?: string }
export interface Dates extends PerfSpan { kind: ScorePeriod | "CUSTOM"; first: string; last: string; label: string; running: boolean }
const shift = (d: string, n: number) => new Date(+new Date(`${d}T12:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
const EMPTY = (f: Facts): PersonFacts => ({ tasks: [], quotes: [], decisions: [], results: [], parts: [], alone: f.alone, sent: f.sent });

@Injectable()
export class ProductivityService {
  private cache = new Map<string, { at: number; keep: number; v: Promise<Facts> }>();
  private split = new WeakMap<Facts, Map<string, PersonFacts>>();
  constructor(private prisma: PrismaService, private work: WorkService) {}

  /** The rules of the Console, with the changes made for this organisation and the alert limits of its Super Admins. */
  async rules(tenantId: string): Promise<PerfRules> {
    const [r, sys, t] = await Promise.all([this.work.rules(tenantId), this.prisma.systemState.findUnique({ where: { id: 1 }, select: { settings: true } }), this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } })]);
    const all = productivityPolicy((sys?.settings as { productivity?: unknown } | null)?.productivity), own = t.settings as { productivity?: unknown; performanceAlerts?: unknown }; const p = productivityPolicy(own.productivity, all);
    return { ...r, policy: p.ownAlerts && own.performanceAlerts ? productivityPolicy({ alerts: own.performanceAlerts }, p) : p };
  }
  dates(r: Rules, w: When): Dates {
    const p = w.kind === "CUSTOM" ? { first: w.from as string, last: w.to as string, label: `${w.from} to ${w.to}` } : scorePeriod(w.kind, w.day ?? r.today, r.fyStart);
    const s = this.work.dayRange(p.first, p.last, r.tz); return { kind: w.kind, first: p.first, last: p.last, label: p.label, from: s.from, to: s.to, asOf: new Date(Math.min(+r.now, +s.to)), running: r.now < s.to };
  }
  /** The period before. While a period still runs, only the same part of the earlier one is compared. */
  before(r: Rules, d: Dates): Dates {
    const last = shift(d.first, -1); const p = d.kind === "CUSTOM" ? this.dates(r, { kind: "CUSTOM", from: shift(d.first, -Math.round((+new Date(d.last) - +new Date(d.first)) / 86400_000) - 1), to: last }) : this.dates(r, { kind: d.kind, day: last });
    return d.running ? { ...p, asOf: new Date(Math.min(+p.to, +p.from + (+d.asOf - +d.from))) } : p;
  }

  facts(tenantId: string, since: Date, r: PerfRules): Promise<Facts> {
    // Whoever needs less can use what somebody else has just read.
    const key = `${tenantId}:${since.toISOString()}`; if (process.env.NODE_ENV !== "test") { for (const [k, x] of this.cache) if (k.startsWith(`${tenantId}:`) && Date.now() - x.at < x.keep && new Date(k.slice(tenantId.length + 1)) <= since) return x.v; }
    if (this.cache.size > 60) this.cache.clear(); const v = loadFacts(this.prisma, { tenantId, since, policy: r.policy, cal: r.cal, now: r.now }); const started = Date.now(), entry = { at: started, keep: FRESH_MS, v }; this.cache.set(key, entry); v.then(() => { entry.keep = Math.min(MOST_FRESH_MS, FRESH_MS + (Date.now() - started) * 8); }, () => {}); v.catch(() => this.cache.delete(key)); return v;
  }
  forget(tenantId: string) { for (const k of this.cache.keys()) if (k.startsWith(`${tenantId}:`)) this.cache.delete(k); }

  /** Everything recorded about one person. */
  of(f: Facts, uid: string): PersonFacts {
    let m = this.split.get(f);
    if (!m) {
      m = new Map(); const map = m; const get = (id: string) => { let x = map.get(id); if (!x) map.set(id, (x = EMPTY(f))); return x; }; const held = new Map<string, Set<string>>();
      for (const [id, tasks] of f.byUser) { get(id).tasks = tasks; for (const t of tasks) if (t.kind === "BID" && t.dealId) { const h = held.get(t.dealId) ?? new Set<string>(); h.add(id); held.set(t.dealId, h); } }
      for (const q of f.quotes) get(q.uid).quotes.push(q); for (const d of f.decisions) get(d.uid).decisions.push(d); for (const p of f.parts) get(p.uid).parts.push(p); for (const r of f.results) for (const id of new Set([...r.people, ...(held.get(r.dealId) ?? [])])) get(id).results.push(r);
      this.split.set(f, m);
    }
    return m.get(uid) ?? EMPTY(f);
  }
  /** Several people as one. A bid that went through two of them is one bid here. */
  group(f: Facts, ids: string[]): PersonFacts {
    const me = "group", mine = new Set(ids); const as = <T extends { uid: string }>(l: T[]) => l.filter((x) => mine.has(x.uid)).map((x) => ({ ...x, uid: me }));
    return { tasks: ids.flatMap((id) => f.byUser.get(id) ?? []).map((t): PerfTask => ({ ...t, uid: me })), quotes: as(f.quotes), decisions: as(f.decisions), parts: as(f.parts), results: f.results.map((r) => (r.people.some((p) => mine.has(p)) ? { ...r, people: [me] } : { ...r, people: [] })), alone: f.alone, sent: f.sent };
  }
  measure(f: Facts, who: string | string[], span: PerfSpan, r: PerfRules, pace = this.pace(f, span, r)) {
    return typeof who === "string" ? performanceOf(this.of(f, who), who, span, r.policy, r.cal, pace) : performanceOf(this.group(f, who), "group", span, r.policy, r.cal, pace);
  }
  pace(f: Facts, span: PerfSpan, r: PerfRules) { return usualPace(f.tasks, span, r.cal); }

  // ---------------------------------------------------------------- People and bids a person may see
  /** Whether this person sees single colleagues, or only the team as a whole. */
  seesPeople(u: AuthUser, r: PerfRules) { return u.level === "super" || (u.level === "admin" && r.policy.show.managerPeople); }
  seesScore(u: AuthUser, id: string, r: PerfRules) { return u.level !== "member" || (id === u.id && r.policy.show.ownScore); }
  async people(u: AuthUser, r: PerfRules, f: Filter = {}, former = false): Promise<Employee[]> {
    const l = await this.work.employees(u, f, former); return this.seesPeople(u, r) ? l : l.filter((x) => x.id === u.id);
  }
  async person(u: AuthUser, r: PerfRules, id: string): Promise<Employee> { const [p] = await this.people(u, r, { userId: id }, true); if (!p) throw new NotFoundException("You cannot see this person"); return p; }
  /** One person without a reader, for kept results. */
  anyone(tenantId: string, userId: string) { return this.work.employees({ id: "", tenantId, level: "super", isPlatform: false, access: {} } as unknown as AuthUser, { userId }, true); }
  refs(u: AuthUser, ids: string[]) { return this.work.refs(u, ids); }
  /** The bid behind an address, given as a bid or as its request. Only for people who may open it. */
  async deal(u: AuthUser, id: string): Promise<{ id: string; bidIds: string[] }> {
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id }), select: { id: true, rfqId: true } });
    const rfqId = bid ? bid.rfqId : (await this.prisma.rfq.findFirst({ where: await rfqWhere(this.prisma, u, { id }), select: { id: true } }))?.id; if (!bid && !rfqId) throw new NotFoundException("Bid not found");
    if (!rfqId) return { id: bid!.id, bidIds: [bid!.id] }; return { id: rfqId, bidIds: (await this.prisma.bid.findMany({ where: { rfqId }, select: { id: true } })).map((b) => b.id) };
  }
  /** Name and picture of people, also of those who left. */
  async faces(tenantId: string, ids: (string | null | undefined)[]) {
    const l = [...new Set(ids.filter((x): x is string => !!x))]; const rows = l.length ? await this.prisma.user.findMany({ where: { id: { in: l }, tenantId }, select: { id: true, name: true, title: true, role: true, status: true, employeeCode: true, userNo: true, personal: { select: { photoId: true } } } }) : [];
    const m = new Map(rows.map((x) => [x.id, { id: x.id, name: x.name, title: x.title, role: x.role as string, code: x.employeeCode || (x.userNo ? `#${x.userNo}` : null), photo: x.personal?.photoId ?? null, gone: x.status !== "ACTIVE" }]));
    return (id: string | null | undefined) => (id ? m.get(id) ?? null : null);
  }
}
export const PERIOD_KEYS = [...Object.keys(SCORE_PERIODS), "CUSTOM"] as (ScorePeriod | "CUSTOM")[];
export type Face = NonNullable<ReturnType<Awaited<ReturnType<ProductivityService["faces"]>>>>;
