import { judge, PERF_ALERT_KEYS, workTime, blockedTime, type PerfAlert, type PerfTask, type ProductivityPolicy, type TatCalendar } from "@sampbidx/core";
import { finishedAt, holders, type Deal, type Facts } from "./facts";

export interface Found { kind: PerfAlert; userId: string; targetId: string; dealId: string | null; /** Working hours, or how often */ value: number; /** Not the doing of the person */ external: boolean }
const h = (minutes: number) => Math.round((minutes / 60) * 10) / 10;

/** Delays and risks at this moment. Nothing is reported while somebody waits for others or is on leave. */
export function findAlerts(f: Facts, p: ProductivityPolicy, cal: TatCalendar, now: Date): Found[] {
  const out: Found[] = []; const on = (k: PerfAlert) => p.alerts[k].on, limit = (k: PerfAlert) => p.alerts[k].after; if (!PERF_ALERT_KEYS.some(on)) return out;
  const add = (kind: PerfAlert, userId: string, targetId: string, dealId: string | null, value: number, external = false) => { if (on(kind) && value >= limit(kind)) out.push({ kind, userId, targetId, dealId, value, external }); };
  const net = (t: PerfTask, from: Date) => h(Math.max(0, workTime(from, now, cal) - blockedTime(t.blocks, from, now, cal))); const waits = (t: PerfTask) => t.blocks.some((b) => b.from <= now && (!b.to || b.to > now));
  const owners = new Map<string, PerfTask>();
  for (const t of f.tasks) {
    const j = judge(t, now, cal); if (j.state !== "OPEN") continue; const d = t.dealId ? f.deals.get(t.dealId) : undefined; if (t.kind === "BID" && d) owners.set(d.id, t);
    if (t.kind === "BID" && !t.startedAt && !waits(t)) add("not_started", t.uid, t.id, t.dealId, net(t, t.assignedAt));
    if (on("due_soon") && t.dueAt && t.dueAt > now) { const left = h(workTime(now, t.dueAt, cal)); if (left <= limit("due_soon")) out.push({ kind: "due_soon", userId: t.uid, targetId: t.id, dealId: t.dealId, value: left, external: false }); }
    if (t.kind === "FOLLOW_UP" && j.delay === "OWN") add("followup_overdue", t.uid, t.id, t.dealId, h(j.lateMinutes)); if (t.kind !== "FOLLOW_UP" && j.delay === "OWN" && !t.explained) add("unexplained", t.uid, t.id, t.dealId, h(j.lateMinutes));
  }
  for (const [id, t] of owners) {
    const d = f.deals.get(id) as Deal, m = d.moments; if (finishedAt(d) || m.closed) continue; const pending = d.approvals.find((a) => a.status === "PENDING");
    if (pending) add("approval_pending", pending.byId, id, id, h(workTime(pending.at, now, cal)), true); if (m.quoteStart && m.quoteStartBy && !m.quoteReady && !waits(t)) add("quote_slow", m.quoteStartBy, id, id, net(t, m.quoteStart)); if (m.approved && !pending && !waits(t)) add("ready_not_sent", t.uid, id, id, net(t, m.approved));
    const moved = holders(d).length - 1; if (moved > 0) add("reassigned", t.uid, id, id, moved, true); const last = [t.assignedAt, ...d.steps.map((s) => s.last), ...d.waits.map((w) => w.to).filter((x): x is Date => !!x)].reduce((a, b) => (b > a ? b : a)); if (t.startedAt && !waits(t)) add("inactive", t.uid, id, id, net(t, last));
  }
  return out;
}
