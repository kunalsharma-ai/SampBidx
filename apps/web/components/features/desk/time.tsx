"use client";
import { useSyncExternalStore } from "react";
import { AlarmClock, CheckCircle2, CircleSlash, Flame, Hourglass, TimerOff } from "lucide-react";
import { formatMinutes, tatClock, TAT_STATES, type TatCalendar, type TatState } from "@sampbidx/core";
import { cx, fmtDateTime } from "@/lib/format";

/** What the server sends about one clock. */
export type Clock = { startedAt: string; deadline: string; endedAt?: string | null; cancelled?: boolean; basis?: string | null; minutes?: number | null; rule?: string | null; manual?: boolean };
/** For clocks that always run in real time, such as a vendor's. */
export const REAL_TIME: TatCalendar = { timezone: "UTC", workingDays: [0, 1, 2, 3, 4, 5, 6], start: "00:00", end: "23:59", holidays: [] };

/* One second hand for the whole page, however many countdowns it shows. */
let now = Date.now(); let timer: ReturnType<typeof setInterval> | null = null; const ears = new Set<() => void>();
const listen = (f: () => void) => { ears.add(f); if (!timer) timer = setInterval(() => { now = Date.now(); ears.forEach((e) => e()); }, 1000); return () => { ears.delete(f); if (!ears.size && timer) { clearInterval(timer); timer = null; } }; };
export const useNow = () => useSyncExternalStore(listen, () => now, () => 0);

const ICON: Record<TatState, typeof AlarmClock> = { sufficient: Hourglass, progressing: Hourglass, approaching: AlarmClock, critical: Flame, breached: TimerOff, met: CheckCircle2, missed: TimerOff, stopped: CircleSlash };
export function useClock(clock: Clock, calendar: TatCalendar) {
  const t = useNow(); const c = tatClock(clock, calendar, new Date(t || +new Date(clock.startedAt)));
  // Dark red is a surface, never a text colour: on a dark page nobody could read it.
  const solid = c.state === "breached" || c.state === "missed";
  const text = c.running ? (c.remainingMinutes < 0 ? `${formatMinutes(-c.remainingMinutes)} over` : `${formatMinutes(c.remainingMinutes, c.remainingMinutes < 60)} left`) : TAT_STATES[c.state].label;
  return { ...c, color: TAT_STATES[c.state].color, ink: solid ? "var(--tat-bad)" : TAT_STATES[c.state].color, label: TAT_STATES[c.state].label, solid, text, Icon: ICON[c.state] };
}

/** Time left with its colour, a word and a bar, so nobody depends on the colour alone. */
export function TatChip({ clock, calendar, wide }: { clock: Clock | null | undefined; calendar: TatCalendar; wide?: boolean }) {
  if (!clock) return <span className="text-xs muted">No TAT</span>;
  return <Chip clock={clock} calendar={calendar} wide={wide} />;
}
function Chip({ clock, calendar, wide }: { clock: Clock; calendar: TatCalendar; wide?: boolean }) {
  const c = useClock(clock, calendar);
  return (
    <div className={cx("min-w-32", wide && "w-full")} title={`Deadline ${fmtDateTime(clock.deadline)}`}>
      <div className="flex items-center gap-1.5 whitespace-nowrap text-xs font-bold tabular-nums" style={{ color: c.ink }}><c.Icon className={cx("size-3.5 shrink-0", c.running && c.solid && "desk-late")} /><span>{c.text}</span></div>
      {c.running ? <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-(--surface-2)"><div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${Math.min(100, c.percent)}%`, background: c.color }} /></div> : null}
      {c.running && <div className="mt-0.5 text-[0.65rem] muted">{c.label}, {c.percent}% used</div>}
    </div>
  );
}

/** The large animated countdown. */
export function TatRing({ clock, calendar, size = 132 }: { clock: Clock; calendar: TatCalendar; size?: number }) {
  const c = useClock(clock, calendar); const w = Math.max(7, size / 14), r = (size - w) / 2 - 2, len = 2 * Math.PI * r; const left = Math.max(0, 100 - c.percent);
  const [big, small] = c.running ? c.text.split(/ (?=left|over)/) : [`${c.percent}%`, "of the time"];
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="timer" aria-label={`${c.label}: ${c.text}`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-2)" strokeWidth={w} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={c.color} strokeWidth={w} strokeLinecap="round" strokeDasharray={len} strokeDashoffset={c.running && c.remainingMinutes >= 0 ? len * (1 - left / 100) : 0} className={cx("transition-[stroke-dashoffset] duration-1000", c.running && c.solid && "desk-late")} />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center"><div><c.Icon className="mx-auto mb-0.5 size-4" style={{ color: c.ink }} /><div className="font-extrabold leading-tight tabular-nums" style={{ fontSize: Math.max(12, size / 8.5) }}>{big}</div><div className="text-[0.65rem] muted">{small}</div></div></div>
    </div>
  );
}
