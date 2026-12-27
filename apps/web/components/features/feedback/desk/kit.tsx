"use client";
import { ReactNode, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChartNoAxesCombined, ChartPie, Download, Inbox, ListChecks, Settings2, type LucideIcon } from "lucide-react";
import type { FeedbackCategory, FeedbackConfig, FeedbackPart, FeedbackPriority, FeedbackStatus } from "@sampbidx/core";
import { useApi } from "@/lib/hooks";
import { fmtNumber, cx } from "@/lib/format";
import { Button, PageHeader } from "@/components/ui";

/** The same pages for the Console and for people of a company who look after feedback. The server decides what each of them gets. */
export interface Where { api: string; home: string; console: boolean }
export const CONSOLE: Where = { api: "/console/feedback", home: "/console/feedback", console: true };
export const COMPANY: Where = { api: "/feedback-desk", home: "/app/feedback/desk", console: false };
export interface Options {
  side: "TEAM" | "COMPANY"; categories: FeedbackCategory[]; statuses: FeedbackStatus[]; priorities: FeedbackPriority[]; parts: FeedbackPart[] | null; dashboard: boolean; labels: string[]; files: FeedbackConfig["files"] | null; modules: string[]; companies: { id: string; name: string }[]; topics: { id: string; title: string; kind: string; state: string }[]; assignees: { key: string; name: string }[];
  may: { answer: boolean; change: boolean; assign: boolean; export: boolean; archive: boolean; purge: boolean };
}
export const useOptions = (w: Where) => useApi<Options>(`${w.api}/options`);
export interface Row { id: string; ref: string; title: string; subject: string | null; category: string; kind: string; module: string | null; priority: string | null; rating: number | null; status: string; anonymous: boolean; author: { name: string; email: string; role: string } | null; company: { id: string; name: string }; workspace: string | null; assignee: { key: string; name: string } | null; topic: { id: string; title: string } | null; createdAt: string; updatedAt: string; resolvedAt: string | null; closedAt: string | null; firstResponseAt: string | null; archivedAt: string | null; reopened: number; version: number }

const PAGES: { path: string; label: string; Icon: LucideIcon; console?: boolean; figures?: boolean }[] = [{ path: "", label: "Dashboard", Icon: ChartNoAxesCombined, figures: true }, { path: "/items", label: "Submissions", Icon: Inbox }, { path: "/insights", label: "Insights", Icon: ChartPie, figures: true }, { path: "/work", label: "Planned work", Icon: ListChecks, console: true }, { path: "/settings", label: "Settings", Icon: Settings2, console: true }];
/** Title and links of the pages for people who work on feedback. */
export function Frame({ w, title, subtitle, actions, children }: { w: Where; title: string; subtitle: string; actions?: ReactNode; children: ReactNode }) {
  const path = usePathname(); const { data: o } = useOptions(w);
  return <div className="fb"><PageHeader title={title} subtitle={subtitle} actions={actions} /><nav aria-label="Feedback" className="fb-filters mb-6">{PAGES.filter((p) => (w.console || !p.console) && (!p.figures || o?.dashboard !== false)).map((p) => <Link key={p.path} href={w.home + p.path} aria-current={path === w.home + p.path ? "page" : undefined}><p.Icon aria-hidden className="size-4" />{p.label}</Link>)}</nav>{children}</div>;
}
/** Hours as people say them. */
export const span = (h: number | null | undefined) => (h === null || h === undefined ? "–" : h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${fmtNumber(Math.round(h * 10) / 10)} h` : `${fmtNumber(Math.round((h / 24) * 10) / 10)} days`);
export function Card({ title, text, children, className, aside }: { title: string; text?: string; children: ReactNode; className?: string; aside?: ReactNode }) { return <section className={cx("card min-w-0 p-5 sm:p-6", className)}><div className="mb-4 flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h2 className="font-extrabold">{title}</h2>{text && <p className="mt-0.5 text-xs muted">{text}</p>}</div>{aside}</div>{children}</section>; }
export const NoData = ({ children = "No submissions in this period yet." }: { children?: ReactNode }) => <p className="rounded-2xl border border-dashed px-4 py-8 text-center text-sm muted">{children}</p>;
export function Legend({ items }: { items: { label: string; color: string }[] }) { return <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold">{items.map((i) => <span key={i.label} className="flex items-center gap-1.5"><i aria-hidden className="size-2.5 rounded-full" style={{ background: i.color }} />{i.label}</span>)}</div>; }
/** Excel, PDF or CSV with the filters of the page. */
export function Downloads({ href, query, csv }: { href: string; query: string; csv?: boolean }) {
  const [busy, setBusy] = useState(""), [bad, setBad] = useState("");
  const go = async (format: string) => { setBusy(format); setBad(""); try { const r = await fetch(`/api${href}?format=${format}${query ? `&${query}` : ""}`, { credentials: "same-origin", headers: { "x-sbx-csrf": "1", "x-sbx-portal": href.startsWith("/console") ? "console" : "app" } }); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message ?? "The file could not be made"); const url = URL.createObjectURL(await r.blob()); const a = document.createElement("a"); a.href = url; a.download = r.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1] ?? `feedback.${format}`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000); } catch (e) { setBad((e as Error).message); } finally { setBusy(""); } };
  return <div className="flex flex-wrap items-center gap-2">{[["xlsx", "Excel"], ["pdf", "PDF"], ...(csv ? [["csv", "CSV"]] : [])].map(([k, l]) => <Button key={k} type="button" variant="outline" size="sm" loading={busy === k} disabled={!!busy} icon={<Download className="size-3.5" />} onClick={() => void go(k)}>{l}</Button>)}{bad && <span role="alert" className="text-xs font-semibold text-(--bad)">{bad}</span>}</div>;
}
export const KIND_NAME: Record<string, string> = { IMPROVEMENT: "Planned improvement", FIX: "Bug-fix task", GROUP: "Similar feedback" };
export const STATE_NAME: Record<string, string> = { OPEN: "Open", PLANNED: "Planned", IN_PROGRESS: "In progress", DONE: "Done", DROPPED: "Dropped" };
export const STATE_TONE: Record<string, string> = { OPEN: "#2563eb", PLANNED: "#7c3aed", IN_PROGRESS: "#c2410c", DONE: "#15803d", DROPPED: "#64748b" };
export const COLOURS = ["#6d28d9", "#db2777", "#0891b2", "#ea580c", "#15803d", "#2563eb", "#b45309", "#475569", "#be123c"];
