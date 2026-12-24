"use client";
import type { Seats } from "@/lib/people";
import { cx } from "@/lib/format";

/** The one capacity rule, in numbers: every active account uses one place, whatever its role, also before the person has set a password. */
export function SeatsLine({ seats }: { seats: Seats }) {
  const share = seats.capacity ? Math.min(100, (seats.active / seats.capacity) * 100) : 100;
  const others: [string, number | undefined][] = [["Waiting to activate", seats.pending], ["Inactive", seats.inactive], ["Archived", seats.archived]];
  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div><div className="text-xs font-semibold muted">Active users</div><div className="text-2xl font-extrabold tabular-nums">{seats.active}<span className="text-base font-semibold muted"> / {seats.capacity}</span></div></div>
        <div className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
          <div><div className="text-xs muted">Available</div><b className={cx("tabular-nums", !seats.available && "text-(--bad)")}>{seats.available}</b></div>
          {others.map(([l, n]) => n !== undefined && <div key={l}><div className="text-xs muted">{l}</div><b className="tabular-nums">{n}</b></div>)}
        </div>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-(--surface-2)"><div className={cx("h-full rounded-full", seats.available ? "bg-[linear-gradient(90deg,var(--accent),var(--accent-2))]" : "bg-(--bad)")} style={{ width: `${share}%` }} /></div>
      <p className="mt-2 text-xs muted">{seats.overCapacity ? "More people are active than your plan allows. Nobody is signed out, but you can add someone only after you deactivate others or get a larger plan." : seats.available ? "Super Admins, Admins and Members share one number. Someone you add uses a place from the start; inactive and archived people use none." : "Every place is in use. Deactivate or archive someone, or ask for a larger plan, to add another person."}</p>
    </div>
  );
}
