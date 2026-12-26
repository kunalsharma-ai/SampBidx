"use client";
import Link from "next/link";
import { ReactNode, useEffect, useMemo, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { ArrowDown, ArrowUp, CircleAlert, Minus, Printer, Sparkles } from "lucide-react";
import { BI_STATES, biFormat, type BiKpi, type Drill, type TargetState } from "@sampbidx/core";
import { AnimatedNumber, Button, Field, Input, Modal, Skeleton, Textarea } from "@/components/ui";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { cx, fmtDay } from "@/lib/format";
import { useQuery, type Option } from "../ops/bits";
import { Chips, ExportMenu, Filters, SavedViews, type Q, type SetQ } from "../desk/kit";
import { PeriodButton } from "../bi/BiView";
import { HeroKpi } from "../bi/blocks";
import { Failed } from "../ops/Work";
import { HubArt } from "./Art";

export const BASE = `${APP}/performance`;
export const PERIODS: [string, string][] = [["today", "Today"], ["this_week", "This week"], ["this_month", "This month"], ["last_month", "Previous month"], ["this_quarter", "This quarter"], ["last_quarter", "Previous quarter"], ["financial_year", "This financial year"], ["last_financial_year", "Previous financial year"], ["all", "All time"]];
export type HubContext = { currency: string; today: string; me: { id: string; name: string } | null; see: { company: boolean; people: boolean; portfolio: boolean; earnings: boolean; money: boolean }; rankings: { on: boolean; published: boolean; compare: boolean }; owners: Option[]; clients: Option[]; categories: Option[]; industries: Option[]; teams: Option[]; executives: Option[]; missingOwner: number; currencies: string[]; reports: { key: string; name: string; text: string; money: boolean; one: boolean }[] };
export const useHub = () => useApi<HubContext>("/performance/context", { dedupingInterval: 30_000 });
const RANGE = "sbx-rp-range";
/** What stands in the address narrows the page. The usual period is the running financial year. */
export const hubQuery = (q: Q, drop: string[] = []) => new URLSearchParams(Object.entries({ period: "financial_year", ...q }).filter(([k, v]) => v && !["tab", "page", ...drop].includes(k))).toString();

/** Dates and filters for every page of the hub. The dates stay while moving from page to page. */
export function useHubQuery() {
  const { q, set: put, replace } = useQuery(); const [ready, setReady] = useState(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/set-state-in-effect
  useEffect(() => { let kept: Q = {}; try { kept = JSON.parse(sessionStorage.getItem(RANGE) ?? "{}"); } catch { /* none kept */ } if (!q.period && kept.period) put(kept); setReady(true); }, []);
  const set: SetQ = (n, k) => { if ("period" in n) try { sessionStorage.setItem(RANGE, JSON.stringify(Object.fromEntries(Object.entries({ period: n.period, from: n.from, to: n.to }).filter(([, v]) => v)))); } catch { /* private mode */ } put(n, k); };
  return { q, set, replace, ready };
}

export function Hero({ area, title, text, line, kpis, currency, loading, open, children }: { area: string; title: ReactNode; text: string; line?: ReactNode; kpis?: BiKpi[]; currency?: string; loading?: boolean; open?: (d: Drill) => void; children?: ReactNode }) {
  const calm = useReducedMotion(); const n = kpis?.length ?? 0;
  return <header className="bi-hero hub-hero px-5 py-6 sm:px-8 sm:py-8"><HubArt area={area} className="absolute end-4 top-2 -z-10 hidden h-52 md:block lg:end-10 lg:h-60" /><div className="md:max-w-[56%] lg:max-w-[62%]"><h1 className="text-3xl font-extrabold leading-tight tracking-tight text-balance md:text-[2.5rem]">{title}</h1><p className="mt-2 max-w-xl text-sm leading-relaxed text-white/80 md:text-base">{text}</p>{line && <div className="mt-3 text-sm font-semibold text-white/90">{line}</div>}</div>{children}
    {(n > 0 || loading) && <div className={cx("mt-7 grid grid-cols-2 gap-3 md:grid-cols-3", n > 3 && "xl:grid-cols-5", n === 4 && "xl:grid-cols-4")}>{loading && !n ? Array.from({ length: 5 }, (_, i) => <div key={i} className="bi-tile h-36 animate-pulse" />) : kpis!.map((k, i) => <motion.div key={k.key} className={cx("min-w-0", i === n - 1 && n % 2 === 1 && "max-md:col-span-2")} initial={calm ? false : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06, duration: 0.4 }}><HeroKpi k={k} currency={currency ?? ""} open={open ?? (() => {})} /></motion.div>)}</div>}</header>;
}
/** Heading of the chosen dates below the title. */
export const RangeLine = ({ label, range, currency }: { label: string; range?: { from: string | null; to: string | null }; currency?: string }) => <>{label}{range?.from && range.to && <span className="font-normal text-white/70"> · {fmtDay(range.from)} to {fmtDay(range.to)}</span>}{currency && <span className="font-normal text-white/70"> · Amounts in {currency}</span>}</>;

/** One page of the hub: its own colours, the header, dates, filters and downloads. */
/** The Analytics page about the same subject, seen from the other side */
const ANALYTICS: Partial<Record<string, [string, string, string, string]>> = { people: ["bi_people", "Here a bid counts for the person who brought it. Workload and results of the people who worked on it are under", `${APP}/analytics/employees`, "Employee Performance in Analytics"], revenue: ["bi_revenue", "The way of all bids from quoted to collected is under", `${APP}/analytics/revenue`, "Revenue in Analytics"] };
export function HubPage({ area, view, hero, children, h, exportPath, exportQuery, actions, filters = "all", error, ready }: { area: string; /** Name for saved views */ view: string; hero: ReactNode; children?: ReactNode; h: ReturnType<typeof useHubQuery>; exportPath?: string; exportQuery?: string; actions?: ReactNode; filters?: "all" | "dates" | "people" | "none"; error?: unknown; ready: boolean }) {
  const { data: c } = useHub(); const { data: me } = useMe(); const { q, set, replace } = h;
  const items = useMemo(() => [{ k: "ownerId", label: "Relationship Owner", options: c?.owners ?? [] }, ...(filters === "all" ? [{ k: "clientId", label: "Client", options: c?.clients ?? [] }, { k: "category", label: "Business category", options: c?.categories ?? [] }, { k: "industry", label: "Industry", options: c?.industries ?? [] }, { k: "state", label: "Status", options: Object.entries(BI_STATES).map(([value, label]) => ({ value, label })) }, ...(c?.teams.length ? [{ k: "teamId", label: "Workspace", options: c.teams }] : []), ...(c?.executives.length ? [{ k: "executiveId", label: "Bid Executive", options: c.executives }] : [])] : [])].filter((i) => i.options.length > 1 || q[i.k]), [c, filters, q]);
  const chips = items.filter((i) => q[i.k]).map((i) => ({ key: i.k, text: `${i.label}: ${q[i.k].split(",").map((v) => i.options.find((x) => x.value === v)?.label ?? v).join(", ")}`, off: () => set({ [i.k]: undefined }) }));
  return <div className={cx("bi hub space-y-6", `hub-${area}`)}>{hero}
    {(filters !== "none" || actions || exportPath) && <div className="no-print flex flex-wrap items-center gap-2">{filters !== "none" && <><PeriodButton key={`${q.period}${q.from}${q.to}`} q={q} set={set} periods={PERIODS} usual="financial_year" />{filters !== "dates" && items.length > 0 && <Filters q={q} set={set} items={items} />}</>}<span className="flex-1" />{actions}{filters === "all" && <SavedViews view={`rp-${view}`} q={q} apply={replace} />}{exportPath && <><Button variant="outline" aria-label="Print" title="Print" icon={<Printer className="size-4" />} onClick={() => window.print()} /><ExportMenu right="rp_export" path={exportPath} query={exportQuery ?? hubQuery(q)} disabled={!ready} /></>}</div>}
    {chips.length > 0 && <Chips items={chips} />}
    {canUse(me, "rp_ownership", "edit") && !!c?.missingOwner && ["overview", "ownership"].includes(area) && <Notice tone="warn" text={`${c.missingOwner} ${c.missingOwner === 1 ? "bid has" : "bids have"} no Business Relationship Owner yet, so nobody gets the credit.`} href={`${BASE}/ownership?tab=missing`} link="Assign them now" />}
    {ANALYTICS[view] && canUse(me, ANALYTICS[view]![0]) && <p className="no-print text-sm muted">{ANALYTICS[view]![1]} <Link href={ANALYTICS[view]![2]} className="font-semibold text-(--d1)">{ANALYTICS[view]![3]}</Link></p>}
    {error && !ready ? <Failed e={error as Error} /> : !ready ? <div className="grid gap-4 lg:grid-cols-12"><Skeleton className="h-72 lg:col-span-5" /><Skeleton className="h-72 lg:col-span-7" /></div> : children}</div>;
}
export function Notice({ text, href, link, tone = "info", children }: { text: ReactNode; href?: string; link?: string; tone?: "info" | "warn"; children?: ReactNode }) {
  return <div className={cx("desk-panel flex flex-wrap items-center gap-3 p-4 text-sm", tone === "warn" && "border-(--warn)!")}>{tone === "warn" ? <CircleAlert className="size-5 shrink-0 text-(--warn)" /> : <Sparkles className="size-5 shrink-0 text-(--d1)" />}<span className="min-w-0 flex-1">{text}</span>{href && <Link href={href} className="font-bold text-(--d1) hover:underline">{link}</Link>}{children}</div>;
}
export function Part({ title, note, actions, children, id }: { title: ReactNode; note?: ReactNode; actions?: ReactNode; children: ReactNode; id?: string }) {
  return <section id={id} className="min-w-0 scroll-mt-24"><div className="mb-4 flex flex-wrap items-start gap-3"><span aria-hidden className="mt-1 h-6 w-1.5 shrink-0 rounded-full bg-(--d1)" /><div className="min-w-0 flex-1"><h2 className="text-xl font-extrabold leading-tight tracking-tight">{title}</h2>{note && <p className="mt-0.5 text-sm muted">{note}</p>}</div>{actions && <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>}</div>{children}</section>;
}
/** An empty page is an invitation: what will be here, and the next step. */
export function Nothing({ area, title, text, action }: { area: string; title: string; text: string; action?: ReactNode }) {
  return <div className="desk-panel grid place-items-center gap-1 px-6 py-10 text-center"><div className="rounded-3xl bg-[linear-gradient(118deg,var(--ink1),var(--ink2))] px-8 py-4"><HubArt area={area} className="h-32" /></div><h3 className="mt-4 text-lg font-extrabold">{title}</h3><p className="max-w-md text-sm muted">{text}</p>{action && <div className="mt-4">{action}</div>}</div>;
}

const TINTS = ["#1d4ed8", "#0e7490", "#0f766e", "#6d28d9", "#047857", "#334b8f", "#a21caf", "#0369a1"];
export function Face({ name, photo, size = 44, metal, className }: { name: string; photo?: string | null; size?: number; metal?: "gold" | "silver" | "bronze"; className?: string }) {
  const c = TINTS[[...name].reduce((a, x) => a + x.charCodeAt(0), 0) % TINTS.length]; const inner = photo ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={photo} alt="" className="size-full rounded-full object-cover" /> : <span aria-hidden data-no-translate className="grid size-full place-items-center rounded-full font-extrabold text-white" style={{ background: `linear-gradient(140deg, color-mix(in oklab, ${c} 78%, white), ${c} 60%)`, fontSize: size * 0.36 }}>{name.split(/\s+/).map((x) => x[0]).slice(0, 2).join("").toUpperCase()}</span>;
  return <span className={cx("inline-block shrink-0 rounded-full", metal && `hub-ring hub-${metal} p-[4px] shadow-lg`, className)} style={{ width: size, height: size }}>{metal ? <span className="block size-full rounded-full border-2 border-white">{inner}</span> : inner}</span>;
}
export const metalOf = (rank: number | null) => (rank === 1 ? "gold" : rank === 2 ? "silver" : rank === 3 ? "bronze" : undefined);
export function RankMark({ rank, size = 34 }: { rank: number | null; size?: number }) { const m = metalOf(rank); return <span className={cx("grid shrink-0 place-items-center rounded-full font-extrabold tabular-nums", m ? `hub-step hub-${m} rounded-full! before:hidden text-(--mt)` : "border bg-(--surface-2)")} style={{ width: size, height: size, fontSize: size * (rank !== null && rank > 99 ? 0.32 : 0.42) }}>{rank ?? "–"}</span>; }
export type RankMove = { by: number; text: string; tone: "up" | "down" | "same" | "new" };
export function Move({ m, light }: { m: RankMove | null; light?: boolean }) {
  if (!m) return null; const I = { up: ArrowUp, down: ArrowDown, same: Minus, new: Sparkles }[m.tone];
  return <span className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold", light ? "bg-white/15 text-white" : m.tone === "down" ? "bg-(--loss)/12 text-(--loss)" : m.tone === "same" ? "bg-(--surface-2) muted" : "bg-(--win)/14 text-(--win)")}><I className="size-3.5" />{m.text}</span>;
}
export const money = (v: number | string | null | undefined, c: string) => (v === null || v === undefined ? "–" : biFormat(Number(v), "money", c)); export const exact = (v: number | string | null | undefined, c = "") => (v === null || v === undefined ? "–" : `${c ? `${c} ` : ""}${Number(v).toLocaleString("en-US", { minimumFractionDigits: Number(v) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`);
export const figure = (v: number | null | undefined, unit: string, c: string) => (v === null || v === undefined ? "–" : biFormat(v, unit as never, unit === "money" ? c : ""));

/** Money at the top of a page. Whole amounts, counted up once. */
export function Tile({ label, value, unit = "count", currency, note, tone = "var(--d1)", icon }: { label: string; value: number | null; unit?: string; currency?: string; note?: ReactNode; tone?: string; icon?: ReactNode }) {
  return <div className="desk-panel hub-card min-w-0 p-4"><div className="flex items-start justify-between gap-2 text-[0.8rem] font-semibold leading-tight muted"><span>{label}</span>{icon && <span style={{ color: tone }}>{icon}</span>}</div><div className="mt-2 text-2xl font-extrabold leading-tight tracking-tight tabular-nums" title={unit === "money" ? exact(value, currency) : undefined}>{value === null ? "–" : unit === "count" && value % 1 === 0 && value < 1e4 ? <AnimatedNumber value={value} /> : biFormat(value, unit as never, unit === "money" ? currency : "", true)}</div>{note && <div className="mt-1 text-xs muted">{note}</div>}</div>;
}
export const TileRow = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-[repeat(auto-fit,minmax(10.5rem,1fr))]">{children}</div>;

/** Progress to a goal with its milestones. */
export function Progress({ percent, marks = [25, 50, 75, 100], tone = "var(--d1)", label, thin }: { percent: number; marks?: number[]; tone?: string; label: string; thin?: boolean }) {
  const p = Math.max(0, Math.min(100, percent)); return <div role="progressbar" aria-label={label} aria-valuenow={Math.round(percent)} aria-valuemin={0} aria-valuemax={100} className={cx("relative w-full rounded-full bg-(--surface-2)", thin ? "h-1.5" : "h-3")}><div className="hub-grow h-full rounded-full" style={{ width: `${p}%`, background: `linear-gradient(90deg, color-mix(in oklab, ${tone} 70%, white), ${tone})` }} />{!thin && marks.map((m) => <span key={m} aria-hidden className={cx("absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-(--surface-solid)", m >= 100 && "-ms-1.5")} style={{ insetInlineStart: `${m}%`, background: p >= m ? tone : "var(--border)" }} />)}</div>;
}
export const TARGET_TONE: Record<TargetState, string> = { ACHIEVED: "var(--win)", ON_TRACK: "var(--v1)", AT_RISK: "var(--v4)", MISSED: "var(--loss)", UPCOMING: "var(--v0)" };
const PAY: Record<string, [string, string]> = { PENDING: ["Waiting for approval", "var(--v4)"], APPROVED: ["Approved", "var(--v1)"], PAID: ["Paid", "var(--win)"], REJECTED: ["Rejected", "var(--loss)"], REVOKED: ["Revoked", "var(--loss)"] };
export function Pill({ text, tone }: { text: string; tone: string }) { return <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold text-(--text)" style={{ background: `color-mix(in oklab, ${tone} 16%, transparent)` }}><span aria-hidden className="size-2 rounded-full" style={{ background: tone }} />{text}</span>; }
export const PayPill = ({ s }: { s: string }) => <Pill text={PAY[s]?.[0] ?? s} tone={PAY[s]?.[1] ?? "var(--v0)"} />;

/** Tabs as buttons in the colour of the area. */
export function Segments<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: { key: T; label: ReactNode; count?: number }[]; label: string }) {
  return <div role="tablist" aria-label={label} className="scroll-thin flex max-w-full gap-1 overflow-x-auto rounded-2xl border bg-(--surface-solid) p-1">{items.map((i) => <button key={i.key} type="button" role="tab" aria-selected={i.key === value} onClick={() => onChange(i.key)} className={cx("flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-bold transition", i.key === value ? "bg-(--d1) text-(--surface-solid) shadow-sm" : "muted hover:bg-(--surface-2) hover:text-(--text)")}>{i.label}{!!i.count && <span className={cx("rounded-full px-1.5 text-xs tabular-nums", i.key === value ? "bg-(--surface-solid)/25" : "bg-(--surface-2)")}>{i.count}</span>}</button>)}</div>;
}
/** A step that needs a reason, sometimes an amount and a day. */
export function AskModal({ title, text, confirm, danger, need = true, amount, day, onClose, onSave }: { title: string; text?: ReactNode; confirm: string; danger?: boolean; /** The reason is a must */ need?: boolean; amount?: { label: string; hint?: string; value?: string; signed?: boolean }; day?: { label: string; value: string }; onClose: () => void; onSave: (v: { reason: string; amount: string; day: string }) => Promise<unknown> }) {
  const [reason, setReason] = useState(""); const [a, setA] = useState(amount?.value ?? ""); const [d, setD] = useState(day?.value ?? ""); const [busy, setBusy] = useState(false); const ok = (!need || reason.trim().length > 2) && (!amount || (a !== "" && !Number.isNaN(Number(a)) && Number(a) !== 0)) && (!day || !!d);
  return <Modal open onClose={onClose} title={title} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant={danger ? "danger" : "primary"} disabled={!ok} loading={busy} onClick={async () => { setBusy(true); await onSave({ reason: reason.trim(), amount: a, day: d }); setBusy(false); }}>{confirm}</Button></>}><div className="space-y-4">{text && <p className="text-sm">{text}</p>}{amount && <Field label={amount.label} hint={amount.hint}><Input inputMode="decimal" value={a} onChange={(e) => setA(e.target.value.replace(amount.signed ? /[^\d.-]/g : /[^\d.]/g, ""))} /></Field>}{day && <Field label={day.label}><Input type="date" value={d} onChange={(e) => setD(e.target.value)} /></Field>}<Field label={need ? "Reason" : "Note (optional)"} hint={need ? "Kept in the history together with your name." : undefined}><Textarea value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} /></Field></div></Modal>;
}
export const can = canUse;
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
