"use client";
import type { ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import { Empty, Item, Skeleton } from "@/components/ui";
import { Panel } from "@/components/features/DashboardBits";
import { Prop, tone } from "@/components/roles";
import type { Note } from "@/components/shells/HeaderTools";
import { post } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { useRealtime } from "@/lib/realtime";
import { homeFor, routeFor } from "@/lib/routing";
import type { Section } from "@/lib/sections";
import type { Level } from "@/lib/types";
import { cx, regional, timeAgo } from "@/lib/format";

/** Figures of the management tiles. The server leaves out every part the person has no right to. */
export interface Hub {
  clients?: { total: number; addedThisMonth: number }; imports?: { last: { createdAt: string; added: number; rows: number; failed: number } | null }; vendors?: { total: number }; requests?: { waiting: number };
  projects?: { active: number; late: number }; masterData?: { lists: number; entries: number }; people?: { active: number; pending: number };
}
export const useHub = (on = true) => useApi<Hub>(on ? "/dashboard/hub" : null, { refreshInterval: 120_000 }).data;

/** The newest notifications of the person, with a click to the record behind each one. */
export function NotesPanel({ level, title = "Notifications", take = 6 }: { level: Level; title?: string; take?: number }) {
  const t = useT(); const router = useRouter(); const { data, mutate } = useApi<{ items: Note[]; unread: number }>(`/notifications?take=${take}`); useRealtime("notification", () => void mutate());
  const open = async (n: Note) => { if (!n.readAt) { await post(`/notifications/${n.id}/read`).catch(() => undefined); void mutate(); } const href = routeFor(level, n.link); if (href) router.push(href); };
  return (
    <Panel title={title} action={<Link href={`${homeFor(level)}/notifications`} className="text-xs font-semibold text-(--accent)">{data?.unread ? <><b className="tabular-nums">{data.unread}</b> <span>unread</span></> : "See all"}</Link>}>
      {!data ? <Skeleton className="h-40" /> : !data.items.length ? <Empty icon={<Bell className="size-6" />} title={t("ntf.empty")} /> : (
        <ul className="-mx-2 space-y-0.5">{data.items.map((n) => (
          <li key={n.id}><button type="button" onClick={() => void open(n)} className="flex w-full gap-3 rounded-xl px-2 py-2 text-start text-sm transition hover:bg-(--surface-2)">
            <span className={cx("mt-1.5 size-2 shrink-0 rounded-full", n.readAt ? "bg-(--border)" : "bg-(--accent)")} />
            <span className="min-w-0 flex-1"><span className={cx("line-clamp-2 leading-snug", !n.readAt && "font-semibold")}>{t(`n.${n.type}`, n.params)}</span><span className="text-xs muted">{timeAgo(n.createdAt)}</span></span>
          </button></li>
        ))}</ul>
      )}
    </Panel>
  );
}

/** One tile of a management hub: what it is, one figure, one line, and the 3D picture of the section. */
export function HubTile({ href, title, value, line, section, className = "hub-tile", stack }: { /** Picture above the title at every width */ stack?: boolean; href: string; title: string; value?: ReactNode; line?: ReactNode; section: Section; className?: string }) {
  return (
    <Item className="h-full"><Link href={href} className={cx(className, "h-full")} style={tone(section.c1, section.c2)}>
      <span className={cx("mb-1.5 flex flex-col items-start justify-between gap-1", !stack && "sm:flex-row sm:gap-2")}><Prop name={section.prop} size={68} fluid className={cx("-ms-1 size-13", stack ? "sm:size-16" : "sm:order-last sm:-me-1.5 sm:-mt-1.5 sm:size-17")} /><span className="min-w-0 max-w-full hyphens-auto text-[0.8rem] font-bold leading-snug min-[375px]:text-sm">{title}</span></span>
      {value !== undefined && <span className="mt-auto block text-2xl font-extrabold tabular-nums tracking-tight">{value}</span>}
      {line && <span className={cx("block hyphens-auto text-xs leading-snug muted", value === undefined && "mt-auto")}>{line}</span>}
    </Link></Item>
  );
}

export const Legend = ({ items }: { items: { name: string; color: string; value?: ReactNode }[] }) => <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs">{items.map((i) => <li key={i.name} className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px]" style={{ background: i.color }} /><span className="muted">{i.name}</span>{i.value !== undefined && <b className="tabular-nums">{i.value}</b>}</li>)}</ul>;

/** Up to seven parts in their own colour, in a fixed order; what is left goes into one grey part. */
export const SERIES = ["var(--v1)", "var(--v2)", "var(--v3)", "var(--v4)", "var(--v5)", "var(--v6)", "var(--v7)", "var(--v8)"];
export function parts<T>(rows: T[], label: (r: T) => string, value: (r: T) => number): { label: string; value: number; color: string }[] {
  const main = rows.length > 8 ? rows.slice(0, 7) : rows; const rest = rows.slice(main.length).reduce((n, r) => n + value(r), 0);
  return [...main.map((r, i) => ({ label: label(r), value: value(r), color: SERIES[i] })), ...(rest ? [{ label: "Other", value: rest, color: "var(--v0)" }] : [])];
}

/** A thin bar of parts in one line, for shares that belong together. */
export const SplitBar = ({ items }: { items: { name: string; value: number; color: string }[] }) => { const sum = items.reduce((n, i) => n + i.value, 0) || 1; return <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-(--surface-2)" role="img" aria-label={items.map((i) => `${i.name}: ${i.value}`).join(", ")}>{items.filter((i) => i.value).map((i) => <span key={i.name} className="h-full transition-[width] duration-700" style={{ width: `${(i.value / sum) * 100}%`, background: i.color }} title={`${i.name}: ${i.value}`} />)}</div>; };

export function greeting() { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; }
export const today = () => new Date().toLocaleDateString(document.documentElement.lang || undefined, { weekday: "long", day: "numeric", month: "long", timeZone: regional()?.timeZone });
