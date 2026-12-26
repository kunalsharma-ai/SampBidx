"use client";
import { PRESENCE_COLOR, PRESENCE_LABEL, type PresenceStatus } from "@sampbidx/core";
import { cx } from "@/lib/format";
import { pictureUrl, useFaces } from "@/lib/presence";

const HUES = ["#4f46e5", "#0e7490", "#a21caf", "#b45309", "#047857", "#be123c", "#1d4ed8", "#7c3aed"];
export const hue = (s: string) => HUES[[...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % HUES.length];
export const initialsOf = (name: string) => name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join("").toUpperCase() || "?";

/** Initials on a colour that stays the same for the same name. */
export const Initials = ({ name, square, className }: { name: string; square?: boolean; className?: string }) => <span aria-hidden data-no-translate className={cx("grid size-7 shrink-0 place-items-center text-[0.65rem] font-extrabold text-white", square ? "rounded-lg" : "rounded-full", className)} style={{ background: `linear-gradient(140deg, ${hue(name)}, color-mix(in oklab, ${hue(name)} 65%, #1e1b4b))` }}>{initialsOf(name)}</span>;

/** The shape differs as well as the colour, so the status can be read without seeing colours. */
export function StatusDot({ status, size = 12, className, live }: { status: PresenceStatus; size?: number; className?: string; /** Breathes while online */ live?: boolean }) {
  const c = PRESENCE_COLOR[status];
  return (
    <span role="img" aria-label={PRESENCE_LABEL[status]} title={PRESENCE_LABEL[status]} className={cx("relative inline-block shrink-0", className)} style={{ width: size, height: size }}>
      {live && status === "ONLINE" && <span aria-hidden className="status-ping absolute inset-0 rounded-full" style={{ background: c }} />}
      <svg viewBox="0 0 12 12" className="relative block size-full" aria-hidden>
        {status === "OFFLINE" ? <circle cx="6" cy="6" r="4.6" fill="var(--surface-solid)" stroke={c} strokeWidth="2.4" /> : <circle cx="6" cy="6" r="6" fill={c} />}
        {status === "DND" && <rect x="2.8" y="5" width="6.4" height="2" rx="1" fill="#fff" />}
        {status === "AWAY" && <path d="M6 3.2V6.3L8 7.5" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" fill="none" />}
        {status === "MEETING" && <path d="M3 4.3h3.8v3.4H3zM7.3 5.6 9.2 4.4v3.2L7.3 6.4z" fill="#fff" />}
        {status === "BUSY" && <circle cx="6" cy="6" r="2" fill="#fff" />}
      </svg>
    </span>
  );
}

/**
 * A person, the same way everywhere: their picture, otherwise initials, with the live status on the corner. Give the id
 * and it keeps itself current; with `find` the name is looked up among the colleagues; otherwise it shows the initials.
 */
export function Avatar({ id, find, name, photo, status, size = 36, hideStatus, className, ring }: { id?: string | null; find?: boolean; name: string; photo?: string | null; status?: PresenceStatus; size?: number; hideStatus?: boolean; className?: string; ring?: string }) {
  const own = photo !== undefined; const { byId, byName } = useFaces((!!id || !!find) && !(own && (status || hideStatus)));
  const f = id ? byId.get(id) : find ? byName.get(name) : undefined; const src = own ? photo : f?.photo; const s = status ?? f?.status; const dot = Math.min(22, Math.max(9, Math.round(size * 0.27)));
  return (
    <span className={cx("relative inline-grid shrink-0", className)} style={{ width: size, height: size }}>
      <span className="grid size-full place-items-center overflow-hidden rounded-full" style={ring ? { boxShadow: `0 0 0 3px ${ring}` } : undefined}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {src ? <img src={pictureUrl(src)} alt="" loading="lazy" decoding="async" className="size-full object-cover" /> : <span aria-hidden data-no-translate className="grid size-full place-items-center font-extrabold text-white" style={{ fontSize: size * 0.36, background: `linear-gradient(140deg, ${hue(name)}, color-mix(in oklab, ${hue(name)} 65%, #1e1b4b))` }}>{initialsOf(name)}</span>}
      </span>
      {s && !hideStatus && <span className="absolute -bottom-0.5 -end-0.5 grid place-items-center rounded-full bg-(--surface-solid) p-[2px]"><StatusDot status={s} size={dot} /></span>}
    </span>
  );
}

/** Picture and name in one line, for lists. */
export const Who = ({ id, name, size = 24, className }: { id?: string | null; name: string | null | undefined; size?: number; className?: string }) => !name ? <span className={className}>—</span> : <span className={cx("inline-flex min-w-0 items-center gap-2 align-middle", className)}><Avatar id={id} find={!id} name={name} size={size} /><span className="min-w-0 truncate" data-no-translate>{name}</span></span>;
