import { blockedTime, DELAY_CAUSES, DUTIES, judge, joinBlocks, workTime, type DelayCause, type PerfFigures, type PerfSpan, type Scorecard } from "@sampbidx/core";
import type { Employee } from "../work/work.service";
import type { Deal, Facts } from "./facts";
import type { Dates, PerfRules, ProductivityService } from "./productivity.service";

export interface BidPart {
  id: string; ref: string; title: string; client: string | null; stage: string; points: number; roles: string[]; state: "OPEN" | "DONE" | "MOVED" | "DROPPED" | "HELPED"; delay: "NONE" | "EXTERNAL" | "OWN"; lateMinutes: number; netMinutes: number | null; waitedMinutes: number; explained: boolean;
  assignedAt: Date | null; dueAt: Date | null; startedAt: Date | null; quoteStart: Date | null; quoteReady: Date | null; approved: Date | null; sent: Date | null; doneAt: Date | null; team: number;
}
export interface Cause { cause: DelayCause; label: string; external: boolean; tasks: number; minutes: number }
/** Everything about one person in one period, as it is shown, exported and kept. */
export interface Snapshot { person: { name: string; title: string | null; code: string | null; role: string; team: string | null; managers: string[] }; range: { kind: string; first: string; last: string; label: string }; figures: PerfFigures; score: Scorecard; bids: BidPart[]; causes: Cause[]; complete: boolean }

const inside = (d: Date | null, s: PerfSpan): d is Date => !!d && d >= s.from && d < s.to && d <= s.asOf;
const seen = (d: Date | null, s: PerfSpan) => (d && d <= s.asOf ? d : null);
/** Looked up once per person, so laid out once per set of facts. */
const indexes = new WeakMap<Facts, { parts: Map<string, Facts["parts"]>; explained: Deal[] }>();
function indexOf(f: Facts) {
  let x = indexes.get(f); if (x) return x; x = { parts: new Map(), explained: [...f.deals.values()].filter((d) => d.reasons.length) };
  for (const p of f.parts) { const l = x.parts.get(p.uid); if (l) l.push(p); else x.parts.set(p.uid, [p]); } indexes.set(f, x); return x;
}
/** The bids behind the figures of a person: open at the end of the period, or finished, moved or supported in it. */
export function bidsOf(f: Facts, uid: string, span: PerfSpan, r: PerfRules): BidPart[] {
  const out = new Map<string, BidPart>(); const times = (d: Deal) => ({ quoteStart: seen(d.moments.quoteStart, span), quoteReady: seen(d.moments.quoteReady, span), approved: seen(d.moments.approved, span), sent: seen(d.moments.sent, span), team: new Set(d.steps.map((s) => s.uid)).size });
  const base = (d: Deal) => ({ id: d.id, ref: d.ref, title: d.title, client: d.client, stage: d.stage, points: d.points, ...times(d) });
  for (const t of f.byUser.get(uid) ?? []) {
    if (t.kind === "FOLLOW_UP" || !t.dealId || t.assignedAt > span.asOf || t.assignedAt >= span.to) continue; const d = f.deals.get(t.dealId); if (!d) continue; const j = judge(t, span.asOf, r.cal);
    if (j.state !== "OPEN" && ![t.doneAt, t.endedAt, t.droppedAt].some((x) => inside(x, span)) && !inside(t.assignedAt, span)) continue;
    const role = t.kind === "BID" ? "Execution owner" : DUTIES[t.duty!].label, had = out.get(d.id);
    if (had) { if (!had.roles.includes(role)) had.roles.push(role); if (t.kind !== "BID" || (had.assignedAt && had.assignedAt > t.assignedAt)) continue; }
    out.set(d.id, { ...base(d), roles: had?.roles ?? [role], state: j.state, delay: j.delay, lateMinutes: Math.round(j.lateMinutes), netMinutes: Math.round(j.netMinutes), waitedMinutes: Math.round(j.blockedMinutes), explained: t.explained, assignedAt: t.assignedAt, dueAt: t.dueAt, startedAt: seen(t.startedAt, span), doneAt: seen(t.doneAt, span) });
  }
  for (const p of indexOf(f).parts.get(uid) ?? []) if (!out.has(p.dealId) && inside(p.workedAt, span)) { const d = f.deals.get(p.dealId); if (d) out.set(d.id, { ...base(d), roles: ["Support"], state: "HELPED", delay: "NONE", lateMinutes: 0, netMinutes: null, waitedMinutes: 0, explained: false, assignedAt: p.from, dueAt: null, startedAt: p.workedAt, doneAt: null }); }
  return [...out.values()].sort((a, b) => +(b.assignedAt ?? 0) - +(a.assignedAt ?? 0));
}
/** What people waited for, and which reasons they gave themselves. */
export function causesOf(f: Facts, ids: string[], span: PerfSpan, r: PerfRules): Cause[] {
  const m = new Map<DelayCause, { tasks: Set<string>; minutes: number }>(); const to = span.asOf; const add = (c: DelayCause, id: string, n: number) => { const x = m.get(c) ?? { tasks: new Set<string>(), minutes: 0 }; x.tasks.add(id); x.minutes += n; m.set(c, x); };
  for (const id of ids) for (const t of f.byUser.get(id) ?? []) { const end = [t.doneAt, t.endedAt, t.droppedAt].filter((x): x is Date => !!x).sort((a, b) => +a - +b)[0] ?? to; const from = t.assignedAt > span.from ? t.assignedAt : span.from, stop = end < to ? end : to; if (stop <= from) continue; for (const c of new Set(t.blocks.map((b) => b.cause))) { const l = t.blocks.filter((b) => b.cause === c); if (joinBlocks(l, from, stop).length) { const n = blockedTime(l, from, stop, r.cal); if (n >= 1) add(c, t.dealId ?? t.id, n); } } }
  const mine = new Set(ids); for (const d of indexOf(f).explained) for (const x of d.reasons) if (mine.has(x.userId) && x.status !== "DECLINED" && !DELAY_CAUSES[x.cause].external && x.fromAt < to && x.createdAt >= span.from) add(x.cause, d.id, workTime(x.fromAt, x.toAt && x.toAt < to ? x.toAt : to, r.cal));
  return [...m].map(([cause, x]) => ({ cause, label: DELAY_CAUSES[cause].label, external: DELAY_CAUSES[cause].external, tasks: x.tasks.size, minutes: Math.round(x.minutes) })).sort((a, b) => b.tasks - a.tasks || b.minutes - a.minutes);
}
export function snapshotOf(svc: ProductivityService, f: Facts, p: Employee, d: Dates, r: PerfRules, pace?: number | null): Snapshot {
  return { person: { name: p.name, title: p.title, code: p.code, role: p.role, team: p.team?.name ?? null, managers: p.managers.map((m) => m.name) }, range: { kind: d.kind, first: d.first, last: d.last, label: d.label }, ...svc.measure(f, p.id, d, r, pace), bids: bidsOf(f, p.id, d, r), causes: causesOf(f, [p.id], d, r), complete: !d.running };
}
/** Titles and clients only of bids the reader may open. The number of the bid stays, so that the list always adds up. */
export function shown(bids: BidPart[], refs: Map<string, { ref: string; title: string; link: string }>): (BidPart & { link: string | null })[] {
  return bids.map((b) => { const x = refs.get(b.id); return x ? { ...b, ref: x.ref, title: x.title, link: x.link } : { ...b, title: "", client: null, link: null }; });
}
/** The same facts, only for the chosen bids. Follow-ups without a bid are left out then. */
export function only(f: Facts, keep: (d: Deal) => boolean): Facts {
  const deals = new Map([...f.deals].filter(([, d]) => keep(d))); const has = (x: { dealId: string | null }) => !!x.dealId && deals.has(x.dealId); const tasks = f.tasks.filter(has); const byUser = new Map<string, typeof tasks>(); for (const t of tasks) { const l = byUser.get(t.uid); if (l) l.push(t); else byUser.set(t.uid, [t]); }
  return { ...f, deals, tasks, byUser, quotes: f.quotes.filter(has), decisions: f.decisions.filter(has), results: f.results.filter(has), parts: f.parts.filter(has) };
}
