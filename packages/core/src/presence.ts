/**
 * Live availability. A person is connected while at least one of their sessions keeps sending heartbeats; the newest
 * activity of those sessions decides between Online and Away. A status chosen by hand always wins over the automatic
 * one while the person is connected. Without a connection everybody is Offline, whatever was chosen.
 */
export const PRESENCE = ["ONLINE", "BUSY", "AWAY", "DND", "MEETING", "OFFLINE"] as const;
export type PresenceStatus = (typeof PRESENCE)[number];
export const PRESENCE_LABEL: Record<PresenceStatus, string> = { ONLINE: "Online", BUSY: "Busy", AWAY: "Away", DND: "Do not disturb", MEETING: "In a meeting", OFFLINE: "Offline" };
export const PRESENCE_COLOR: Record<PresenceStatus, string> = { ONLINE: "#16a34a", BUSY: "#dc2626", AWAY: "#f59e0b", DND: "#7c3aed", MEETING: "#2563eb", OFFLINE: "#94a3b8" };

/** Who sees whom under Team Status: everyone in the organisation, or only the people of one's own teams and the Super Admins. */
export type PresenceScope = "ORG" | "TEAMS";
export interface PresenceSettings { /** No heartbeat for this long: Offline */ timeoutSeconds: number; /** No activity for this long: Away */ awayMinutes: number; scope: PresenceScope }
export const DEFAULT_PRESENCE: PresenceSettings = { timeoutSeconds: 120, awayMinutes: 10, scope: "ORG" };
export const PRESENCE_LIMITS = { timeoutSeconds: [90, 900], awayMinutes: [1, 240] } as const;
/** Browsers slow the timers of hidden tabs down to one a minute, so two beats always fit into the shortest timeout. */
export const BEAT_SECONDS = 40;
/** A page that is closed or reloaded has this long to come back before the person counts as gone. */
export const LEAVE_SECONDS = 8;

export function sanitizePresenceSettings(raw: unknown): PresenceSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<PresenceSettings>;
  const num = (v: unknown, [lo, hi]: readonly [number, number], d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d);
  return { timeoutSeconds: num(r.timeoutSeconds, PRESENCE_LIMITS.timeoutSeconds, DEFAULT_PRESENCE.timeoutSeconds), awayMinutes: num(r.awayMinutes, PRESENCE_LIMITS.awayMinutes, DEFAULT_PRESENCE.awayMinutes), scope: r.scope === "TEAMS" ? "TEAMS" : "ORG" };
}

export interface PresenceSession { beatAt: Date | null; activeAt: Date | null }
export interface ManualStatus { status: PresenceStatus | null; until: Date | null }

export const isConnected = (s: PresenceSession, now: Date, cfg: Pick<PresenceSettings, "timeoutSeconds">) => !!s.beatAt && now.getTime() - s.beatAt.getTime() < cfg.timeoutSeconds * 1000;

export function resolvePresence(sessions: PresenceSession[], manual: ManualStatus, cfg: PresenceSettings, now = new Date()): PresenceStatus {
  const live = sessions.filter((s) => isConnected(s, now, cfg));
  if (!live.length) return "OFFLINE";
  if (manual.status && !(manual.until && manual.until <= now)) return manual.status;
  const last = Math.max(...live.map((s) => s.activeAt?.getTime() ?? 0));
  return now.getTime() - last < cfg.awayMinutes * 60_000 ? "ONLINE" : "AWAY";
}

/** Order in lists sorted by availability: whoever can be reached comes first. */
export const PRESENCE_ORDER: Record<PresenceStatus, number> = { ONLINE: 0, BUSY: 1, MEETING: 2, DND: 3, AWAY: 4, OFFLINE: 5 };

export const MOODS = [
  { key: "happy", emoji: "😊", label: "Happy" }, { key: "focused", emoji: "🎯", label: "Focused" }, { key: "busy", emoji: "💼", label: "Busy" }, { key: "creative", emoji: "🎨", label: "Creative" },
  { key: "available", emoji: "🤝", label: "Available" }, { key: "learning", emoji: "📚", label: "Learning" }, { key: "away", emoji: "🌴", label: "Away" }, { key: "grateful", emoji: "🙏", label: "Grateful" },
  { key: "energetic", emoji: "⚡", label: "Energetic" }, { key: "celebrating", emoji: "🎉", label: "Celebrating" }, { key: "thoughtful", emoji: "💡", label: "Full of ideas" }, { key: "tired", emoji: "☕", label: "Needs coffee" },
] as const;
export type MoodKey = (typeof MOODS)[number]["key"];
export const moodOf = (key: string | null | undefined) => MOODS.find((m) => m.key === key) ?? null;
export const STATUS_MESSAGES = ["Working on an important project", "Available for discussion", "On a client call", "Completing assigned bids", "Out for lunch", "Back shortly"];
/** Who may read the mood and the status message. */
export const STATUS_AUDIENCES = ["ORG", "TEAM", "PEOPLE", "ME"] as const;
export type StatusAudience = (typeof STATUS_AUDIENCES)[number];
