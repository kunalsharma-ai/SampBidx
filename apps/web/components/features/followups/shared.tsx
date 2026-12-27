"use client";
import type { FollowUpPriority, FollowUpStatus } from "@sampbidx/core";
import { Badge } from "@/components/ui";
import { useApi } from "@/lib/hooks";

export interface Follow {
  id: string; status: FollowUpStatus; statusLabel: string; type: string; category: string | null; priority: FollowUpPriority; number: number; dueAt: string; action: string; remarks: string | null; outcome: string | null; contactName: string | null; contactEmail: string | null;
  sentAt: string | null; respondedAt: string | null; completedAt: string | null; escalatedAt: string | null; templateId: string | null; assignee: { id: string; name: string | null };
  bid: { id: string; ref: string; title: string; status: string } | null; rfq: { id: string; ref: string } | null; client: { id: string; name: string } | null;
  plan: { id: string; status: string; mode: string; automatic: boolean; done: number; of: number; rule: string | null; purpose: string | null; stopReason: string | null } | null;
  can: Record<"send" | "reschedule" | "pause" | "reassign" | "complete" | "replied", boolean>;
}
export type Counts = Record<"total" | "dueToday" | "upcoming" | "overdue" | "completed" | "responses" | "pending" | "cancelled" | "paused" | "tomorrow" | "week", number>;
export interface Items { counts: Counts; total: number; page: number; pageSize: number; timezone: string; today: string; items: Follow[] }
export interface Options { people: { id: string; name: string }[]; clients: { id: string; name: string }[]; categories: { key: string; name: string; active: boolean }[]; statuses: Record<string, string>; priorities: string[]; replies: { key: string; name: string }[] }
export const useOptions = () => useApi<Options>("/follow-up-center/options", { dedupingInterval: 60_000 });

export const LOOK: Record<FollowUpStatus, { tone: "neutral" | "ok" | "warn" | "bad" | "accent" | "info"; color: string }> = {
  SCHEDULED: { tone: "info", color: "#2563eb" }, DUE_TODAY: { tone: "warn", color: "#d97706" }, OVERDUE: { tone: "bad", color: "#dc2626" }, IN_PROGRESS: { tone: "accent", color: "#7c3aed" }, SENT: { tone: "ok", color: "#059669" }, AWAITING: { tone: "accent", color: "#0891b2" },
  RESPONDED: { tone: "ok", color: "#15803d" }, PAUSED: { tone: "neutral", color: "#64748b" }, CANCELLED: { tone: "neutral", color: "#94a3b8" }, COMPLETED: { tone: "ok", color: "#059669" },
};
export const Status = ({ f }: { f: Pick<Follow, "status" | "statusLabel"> }) => <Badge tone={LOOK[f.status].tone}><span className="size-1.5 rounded-full" style={{ background: LOOK[f.status].color }} />{f.statusLabel}</Badge>;
/** The calendar day in the company's own time zone. */
export const dayIn = (d: string | Date, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(d));
export const timeIn = (d: string | Date, tz: string) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(new Date(d));
export const addDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const composeLink = (f: Pick<Follow, "bid" | "templateId">) => `/app/email/compose?bid=${f.bid?.id}&purpose=FOLLOW_UP${f.templateId ? `&template=${encodeURIComponent(/^FU_/.test(f.templateId) ? `default:${f.templateId}` : f.templateId)}` : ""}`;
