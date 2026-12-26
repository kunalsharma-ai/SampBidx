"use client";
import { Fragment, ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AlarmClock, Check, ChevronDown, ChevronLeft, ChevronRight, Download, Eye, FileText, Lock, Pencil, Plus, Search, SlidersHorizontal, Trash2, Upload, X } from "lucide-react";
import { Badge, Button, Field, Input, Modal, Select, Textarea, errorText, useToast } from "@/components/ui";
import { AnimatedNumber } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { del, post } from "@/lib/api";
import { cx, fmtDateTime } from "@/lib/format";
import { fileUrl, fmtSize, uploadFiles } from "@/lib/upload";
import { COUNTRIES, countryByCode, PRIORITY_LABELS } from "@sampbidx/core";
import { masterLook } from "../MasterLook";

/* ---------------------------------------------------------------- Shared shapes */
export interface FileMeta { id: string; name: string; mime: string; size: number }
export interface Person { id: string; name: string; title: string | null; department: string | null; workspaceId: string | null; workspace?: string; level?: string; projectCategories: string[] }
export interface Lookups {
  projectCategories: string[]; departments: string[]; industries: string[]; stages: { key: string; label: string }[]; clients: { id: string; name: string }[]; people: Person[];
  vendors: { id: string; name: string; currency: string; contacts: { name: string; email: string | null }[] }[];
}
export interface Page<T> { total: number; page: number; pageSize: number; items: T[] }
export const useLookups = () => useApi<Lookups>("/ops/lookups", { dedupingInterval: 60_000 });

export type Option = { value: string; label: string; hint?: string; /** Heading above the first option of each group */ group?: string };
/** Icon and colour of a list, shown on the field and in its dropdown. */
export type PickLook = { icon: ReactNode; tone: string; title: string };
export const COUNTRY_OPTIONS: Option[] = [...COUNTRIES].sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ value: c.code, label: c.name, hint: c.code }));
const COUNTRY_MARK = masterLook("countries");
const COUNTRY_LOOK: PickLook = { icon: <COUNTRY_MARK.Icon className="size-4" />, tone: COUNTRY_MARK.tone, title: "Countries" };
export const PRIORITY_OPTIONS: Option[] = ["URGENT", "HIGH", "NORMAL", "LOW"].map((p) => ({ value: p, label: PRIORITY_LABELS[p] }));
export const countryNames = (codes: string[]) => codes.map((c) => countryByCode(c)?.name ?? c).join(", ");
export const opts = (v: string[]): Option[] => v.map((x) => ({ value: x, label: x }));
export const toLocal = (d?: string | null) => { if (!d) return ""; const x = new Date(d); return new Date(+x - x.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
/** The moment now, the first and the last minute of today, as date fields write them. */
export const nowLocal = () => toLocal(new Date().toISOString());
export const dayStart = () => `${nowLocal().slice(0, 10)}T00:00`;
export const dayEnd = () => `${nowLocal().slice(0, 10)}T23:59`;
/** A day before today. Bids are never dated back. */
export const isPastDay = (v: string) => !!v && v < dayStart();
export const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);
export const hours = (h: number | null | undefined) => (h === null || h === undefined ? "No data yet" : h < 48 ? `${h} h` : `${(h / 24).toFixed(1)} days`);
export const pct = (v: number | null | undefined) => (v === null || v === undefined ? "No decisions yet" : `${v}%`);

/* ---------------------------------------------------------------- Badges */
export function PriorityBadge({ p }: { p: string }) {
  return <Badge tone={p === "URGENT" ? "bad" : p === "HIGH" ? "warn" : p === "NORMAL" ? "info" : "neutral"}>{PRIORITY_LABELS[p] ?? p}</Badge>;
}
const STAGE_TONE: Record<string, "neutral" | "ok" | "warn" | "bad" | "accent" | "info"> = { RECEIVED: "accent", REGISTERED: "accent", UNASSIGNED: "warn", ASSIGNED: "info", AWAITING_APPROVAL: "warn", APPROVED: "ok", WON: "ok", LOST: "bad", CANCELLED: "neutral", NO_BID: "neutral", ON_HOLD: "neutral", CLOSED: "neutral", SUBMITTED: "info" };
export function StageBadge({ stage, label }: { stage: string; label: string }) { return <Badge tone={STAGE_TONE[stage] ?? "info"}>{label}</Badge>; }

/** Time left until a deadline, kept up to date while the page is open. */
export function Countdown({ at, done, compact }: { at: string | null | undefined; done?: boolean; compact?: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  if (!at) return <span className="text-xs muted">{compact ? "None" : "No deadline"}</span>;
  const ms = new Date(at).getTime() - now; const a = Math.abs(ms);
  const d = Math.floor(a / 86400_000), h = Math.floor((a % 86400_000) / 3600_000), m = Math.floor((a % 3600_000) / 60_000);
  const left = d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
  return <span title={fmtDateTime(at)} className={cx("inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold tabular-nums", done ? "muted" : ms < 0 ? "text-(--bad)" : ms < 48 * 3600_000 ? "text-(--warn)" : "muted")}>{!done && ms < 48 * 3600_000 && <AlarmClock className="size-3.5" />}{done ? fmtDateTime(at) : ms < 0 ? `${left} overdue` : `${left} left`}</span>;
}

export function Bar({ percent, tone }: { percent: number; tone?: string }) {
  return <div className="h-2 w-full overflow-hidden rounded-full bg-(--surface-2)"><div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(100, Math.max(0, percent))}%`, background: tone ?? "var(--accent)" }} /></div>;
}
export const LOAD_TONE: Record<string, string> = { over: "var(--bad)", busy: "var(--warn)", balanced: "var(--ok)", light: "var(--accent-3)" };

/** A figure that opens the list it was counted from. */
export function Metric({ label, value, href, tone = "var(--accent)", icon, sub, decimals = 0, suffix, text }: { label: string; value?: number; href?: string; tone?: string; icon?: ReactNode; sub?: ReactNode; decimals?: number; suffix?: string; text?: string }) {
  const body = (
    <div className={cx("card group h-full p-4 transition", href && "hover:-translate-y-0.5 hover:border-(--accent)")} style={{ borderInlineStartWidth: 4, borderInlineStartColor: tone }}>
      <div className="flex items-start justify-between gap-2"><span className="text-[0.74rem] font-semibold leading-tight muted">{label}</span>{icon && <span style={{ color: tone }}>{icon}</span>}</div>
      <div className="mt-1.5 text-2xl font-extrabold tabular-nums tracking-tight">{text ?? <AnimatedNumber value={value ?? 0} decimals={decimals} suffix={suffix} />}</div>
      {sub && <div className="mt-0.5 text-[0.7rem] muted">{sub}</div>}
    </div>
  );
  return href ? <Link href={href} className="block h-full rounded-(--radius) focus-visible:outline-2 focus-visible:outline-(--accent)">{body}</Link> : body;
}

/* ---------------------------------------------------------------- Searchable dropdown */
/** Opens below its button, above everything else, so tables and dialogs never cut it off. */
export function usePopover(open: boolean, close: () => void, minWidth = 256) {
  const anchor = useRef<HTMLDivElement>(null); const pop = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ host: Element; style: React.CSSProperties } | null>(null);
  useEffect(() => {
    if (!open) return;
    const place = () => {
      const r = anchor.current?.getBoundingClientRect(); if (!r) return;
      const w = Math.min(Math.max(r.width, minWidth), window.innerWidth - 16); const below = window.innerHeight - r.bottom; const up = below < 300 && r.top > below;
      setPos({ host: anchor.current?.closest(".ws, .ws-public") ?? document.body, style: { position: "fixed", zIndex: 70, width: w, left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }) } });
    };
    place();
    const away = (e: MouseEvent) => {
      const t = e.target as Element; if (anchor.current?.contains(t) || pop.current?.contains(t)) return;
      // A list opened from inside this popover is drawn after it; choosing there must not close this one.
      const other = t.closest?.("[data-popover]"); if (other && pop.current && pop.current.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING) return;
      close();
    };
    document.addEventListener("mousedown", away); window.addEventListener("scroll", place, true); window.addEventListener("resize", place);
    return () => { document.removeEventListener("mousedown", away); window.removeEventListener("scroll", place, true); window.removeEventListener("resize", place); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const show = (body: ReactNode, className?: string) => (open && pos ? createPortal(<div ref={pop} data-popover style={pos.style} className={cx("card rounded-xl! bg-(--surface-solid)! shadow-xl", className)}>{body}</div>, pos.host) : null);
  return { anchor, show };
}

/** One or many choices from a closed list. Type to filter, arrow keys and Enter to choose. With `onAdd` a missing entry can be added on the spot. With `remote` the server searches and `options` are its answer. */
export function Picker({ options, value, onChange, placeholder = "Choose", multiple, disabled, label, className, clearable = true, onAdd, small, look = options === COUNTRY_OPTIONS ? COUNTRY_LOOK : undefined, remote, addText = "Add new" }: { look?: PickLook; remote?: { search: (q: string | null) => void; busy: boolean; total: number }; addText?: string; options: Option[]; value: string[]; onChange: (v: string[]) => void; placeholder?: string; multiple?: boolean; disabled?: boolean; label?: string; className?: string; clearable?: boolean; onAdd?: (text: string) => Promise<string | null>; small?: boolean }) {
  const [open, setOpen] = useState(false); const [q, setQ] = useState(""); const [at, setAt] = useState(0); const [adding, setAdding] = useState(false); const [ask, setAsk] = useState(false);
  const input = useRef<HTMLInputElement>(null); const id = useId(); const { anchor, show } = usePopover(open, () => setOpen(false), look ? 300 : 256); const list = useRef<HTMLUListElement>(null);
  useEffect(() => { remote?.search(open ? q : null); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open, q]);
  useEffect(() => { if (open) { const t = setTimeout(() => input.current?.focus(), 0); return () => clearTimeout(t); } }, [open]);
  const text = q.trim().replace(/\s+/g, " "); const known = options.some((o) => o.label.toLowerCase() === text.toLowerCase());
  const far = !!remote;
  const shown = useMemo(() => { const s = q.trim().toLowerCase(); if (!s || far) return options.slice(0, 250);
    // "India" comes before "British Indian Ocean Territory". Groups keep their order.
    const groups = [...new Set(options.map((o) => o.group))]; const rank = (o: Option) => { const l = o.label.toLowerCase(); return l === s ? 0 : l.startsWith(s) ? 1 : l.includes(` ${s}`) ? 2 : 3; };
    return options.filter((o) => `${o.label} ${o.hint ?? ""}`.toLowerCase().includes(s)).sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group) || rank(a) - rank(b)).slice(0, 250); }, [options, q, far]);
  const choose = (v: string) => { if (multiple) onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]); else { onChange([v]); setOpen(false); } };
  const add = async () => { if (!onAdd || !text || known) return; setAdding(true); const v = await onAdd(text); setAdding(false); if (v) { setQ(""); choose(v); } };
  const step = (to: number) => { setAt(to); list.current?.querySelector(`[data-i="${to}"]`)?.scrollIntoView({ block: "nearest" }); };
  const total = remote ? remote.total : options.length;
  const names = value.map((v) => options.find((o) => o.value === v)?.label ?? v);
  return (
    <div ref={anchor} className={cx("relative", className)} onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); } }}>
      <button type="button" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} aria-label={label ? `${label}: ${names.join(", ") || placeholder}` : undefined} title={small && names.length ? names.join(", ") : undefined} onClick={(e) => { e.preventDefault(); setQ(""); setAt(0); setAsk(false); setOpen(!open); }} className={cx("inp flex items-center gap-2 text-start disabled:opacity-60", small && "gap-1! px-2! py-1! text-sm!", look && !small && "ps-2!")}>
        {look && !small && <span aria-hidden className="pick-tile grid size-6 shrink-0 place-items-center rounded-lg" style={{ "--pick": look.tone } as React.CSSProperties}>{look.icon}</span>}
        <span className={cx("min-w-0 flex-1 truncate", !names.length && "muted")}>{names.length > 2 ? `${names.slice(0, 2).join(", ")} +${names.length - 2}` : names.join(", ") || placeholder}</span>
        {clearable && !!value.length && !disabled && <span role="button" tabIndex={0} aria-label="Clear" onClick={(e) => { e.preventDefault(); e.stopPropagation(); onChange([]); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); onChange([]); } }}><X className="size-3.5 muted" /></span>}
        <ChevronDown className="size-4 shrink-0 muted" />
      </button>
      {show(<div style={look ? { "--pick": look.tone } as React.CSSProperties : undefined}>
        {look && <div className="pick-head flex items-center gap-2 px-3 py-2"><span aria-hidden className="grid size-4 shrink-0 place-items-center">{look.icon}</span><b className="min-w-0 flex-1 truncate text-sm">{look.title}</b><span className="shrink-0 text-xs font-semibold tabular-nums">{total.toLocaleString("en-US")}</span></div>}
        {/* The search text, the entries and "Add new" start on one line: 0.75rem from the edge, icons and boxes in a column of their own. */}
        <div className="flex items-center gap-2 border-b px-3"><Search className="size-4 shrink-0 muted" /><input ref={input} value={q} aria-label="Search the list" aria-controls={id} onChange={(e) => { setQ(e.target.value); setAt(0); setAsk(false); }} onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); step(Math.min(at + 1, shown.length - 1)); } else if (e.key === "ArrowUp") { e.preventDefault(); step(Math.max(at - 1, 0)); } else if (e.key === "Enter") { e.preventDefault(); if (remote?.busy) return; if (shown[at]) choose(shown[at].value); else void add(); } }} placeholder={ask ? "Type the new name" : onAdd ? "Search or type new" : "Type to search"} className="bare min-w-0 flex-1 bg-transparent py-2.5 text-sm" /></div>
        <ul id={id} ref={list} role="listbox" aria-multiselectable={multiple} className="scroll-thin max-h-56 overflow-y-auto py-1">
          {shown.map((o, i) => <Fragment key={o.value}>{o.group && o.group !== shown[i - 1]?.group && <li role="presentation" className="px-3 pb-1 pt-2 text-[0.7rem] font-bold uppercase tracking-wide muted">{o.group}</li>}<li data-i={i} role="option" aria-selected={value.includes(o.value)} onMouseEnter={() => setAt(i)} onClick={(e) => { e.preventDefault(); choose(o.value); }} className={cx("flex cursor-pointer items-start gap-2 px-3 py-1.5 text-sm leading-5", i === at && "bg-(--surface-2)", value.includes(o.value) && "font-semibold text-(--accent)")}><span className="grid size-4 shrink-0 translate-y-0.5 place-items-center">{multiple ? <input type="checkbox" readOnly tabIndex={-1} className="size-3.5" checked={value.includes(o.value)} /> : value.includes(o.value) && <Check className="size-4" />}</span><span className="min-w-0 flex-1 break-words">{o.label}</span>{o.hint && <span className="max-w-[45%] shrink-0 truncate text-xs leading-5 muted">{o.hint}</span>}</li></Fragment>)}
          {!shown.length && <li className="py-1.5 pe-3 ps-9 text-sm muted">{remote?.busy ? "Searching…" : "Nothing found"}</li>}
          {remote && total > shown.length && shown.length > 0 && <li className="py-1.5 pe-3 ps-9 text-xs muted">Type to find more</li>}
        </ul>
        {onAdd && (known && text ? null : <button type="button" disabled={adding} onClick={() => { if (text) void add(); else { setAsk(true); input.current?.focus(); } }} className={cx("flex w-full items-start gap-2 border-t px-3 py-2.5 text-start text-sm font-semibold leading-5 disabled:opacity-60", look ? "pick-add" : "text-(--accent) hover:bg-(--surface-2)")}><Plus className="size-4 shrink-0 translate-y-0.5" /><span className="min-w-0 flex-1 break-words"><span className="whitespace-nowrap">{addText}</span>{text && <>: <span className="font-normal text-(--text)" data-no-translate>{text}</span></>}</span></button>)}
      </div>, "overflow-hidden")}
    </div>
  );
}
export const One = ({ value, onChange, ...p }: Omit<Parameters<typeof Picker>[0], "value" | "onChange" | "multiple"> & { value: string; onChange: (v: string) => void }) => <Picker {...p} value={value ? [value] : []} onChange={(v) => onChange(v[0] ?? "")} />;

/* ---------------------------------------------------------------- Filters kept in the address, so every view can be linked and reloaded */
export function useQuery() {
  const sp = useSearchParams(); const router = useRouter(); const path = usePathname();
  const q = useMemo(() => Object.fromEntries(sp.entries()) as Record<string, string>, [sp]);
  const set = useCallback((next: Record<string, string | undefined | null>, keepPage = false) => {
    const u = new URLSearchParams(window.location.search); if (!keepPage) u.delete("page");
    for (const [k, v] of Object.entries(next)) if (v) u.set(k, v); else u.delete(k);
    router.replace(`${path}${u.size ? `?${u}` : ""}`, { scroll: false });
  }, [router, path]);
  const replace = useCallback((next: Record<string, string>) => router.replace(`${path}?${new URLSearchParams(next)}`, { scroll: false }), [router, path]);
  return { q, set, replace, search: sp.toString() };
}
export const PERIOD_OPTIONS: [string, string][] = [["all", "All time"], ["today", "Today"], ["yesterday", "Yesterday"], ["last_7_days", "Last 7 days"], ["last_30_days", "Last 30 days"], ["this_month", "This month"], ["last_month", "Last month"], ["this_quarter", "This quarter"], ["custom", "Custom dates"]];
/** Filters that a dashboard hands to the list behind a figure. */
export const FILTER_KEYS = ["period", "from", "to", "executiveId", "department", "projectCategory", "industry", "country", "clientId", "stage", "priority", "dueFrom", "dueTo"];

export function PeriodPicker({ q, set, fallback = "all" }: { q: Record<string, string>; set: (v: Record<string, string | undefined>) => void; fallback?: string }) {
  const p = q.period ?? fallback;
  const [from, setFrom] = useState(q.from ?? ""); const [to, setTo] = useState(q.to ?? ""); const [custom, setCustom] = useState(p === "custom");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select aria-label="Period" className="h-10! w-40" value={custom ? "custom" : p} onChange={(e) => { if (e.target.value === "custom") setCustom(true); else { setCustom(false); set({ period: e.target.value, from: undefined, to: undefined }); } }}>{PERIOD_OPTIONS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
      {custom && <><Input aria-label="From" type="date" className="h-10! w-38" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /><Input aria-label="To" type="date" className="h-10! w-38" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /><Button size="sm" variant="soft" disabled={!from || !to} onClick={() => set({ period: "custom", from, to })}>Show</Button></>}
    </div>
  );
}

export function FilterPanel({ q, set, team = true, stages = true, extra }: { q: Record<string, string>; set: (v: Record<string, string | undefined>) => void; team?: boolean; stages?: boolean; extra?: ReactNode }) {
  const { data: l } = useLookups();
  const keys = ["executiveId", "department", "projectCategory", "industry", "country", "clientId", "stage", "priority", "dueFrom", "dueTo", "receivedFrom", "receivedTo", "minValue", "maxValue", "assigned", "source"];
  const active = keys.filter((k) => q[k]).length;
  const [open, setOpen] = useState(false);
  const multi = (k: string, label: string, options: Option[]) => <Field label={label}><Picker multiple label={label} options={options} value={q[k]?.split(",") ?? []} onChange={(v) => set({ [k]: v.join(",") || undefined })} placeholder="Any" /></Field>;
  return (
    <>
      <Button variant={active ? "soft" : "outline"} icon={<SlidersHorizontal className="size-4" />} aria-expanded={open} onClick={() => setOpen(!open)}>Filters{active > 0 && <Badge tone="accent">{active}</Badge>}</Button>
      {open && l && (
        <div className="card relative z-20 order-last w-full p-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {team && multi("executiveId", "Person", l.people.map((p) => ({ value: p.id, label: p.name, hint: p.workspace })))}
            {team && multi("department", "Department", opts(l.departments))}
            {stages && multi("stage", "Bid status", l.stages.map((s) => ({ value: s.key, label: s.label })))}
            {multi("priority", "Priority", PRIORITY_OPTIONS)}
            {multi("projectCategory", "Project category", opts(l.projectCategories))}
            {multi("industry", "Industry", opts(l.industries))}
            {multi("country", "Country", COUNTRY_OPTIONS)}
            {l.clients.length > 0 && multi("clientId", "Client", l.clients.map((c) => ({ value: c.id, label: c.name })))}
            <Field label="Deadline from"><Input type="date" value={q.dueFrom ?? ""} onChange={(e) => set({ dueFrom: e.target.value || undefined })} /></Field>
            <Field label="Deadline to"><Input type="date" value={q.dueTo ?? ""} onChange={(e) => set({ dueTo: e.target.value || undefined })} /></Field>
            {extra}
          </div>
          <div className="mt-3 flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => set(Object.fromEntries(keys.map((k) => [k, undefined])))}>Clear filters</Button><Button size="sm" variant="soft" onClick={() => setOpen(false)}>Close</Button></div>
        </div>
      )}
    </>
  );
}

export function Pager({ page, pageSize, total, onPage, onSize }: { page: number; pageSize: number; total: number; onPage: (p: number) => void; onSize?: (n: number) => void }) {
  const last = Math.max(1, Math.ceil(total / pageSize));
  if (total <= 10 && page === 1) return <div className="px-4 py-3 text-xs muted">{total} in total</div>;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-xs">
      <span className="muted">{Math.min(total, (page - 1) * pageSize + 1)} to {Math.min(total, page * pageSize)} of {total}</span>
      <div className="flex items-center gap-2">{onSize && <Select aria-label="Rows per page" className="h-8! w-28! py-0! text-xs" value={pageSize} onChange={(e) => onSize(Number(e.target.value))}>{[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n} per page</option>)}</Select>}
        <Button size="sm" variant="ghost" aria-label="Previous page" disabled={page <= 1} icon={<ChevronLeft className="size-4" />} onClick={() => onPage(page - 1)} /><span className="font-semibold">{page} / {last}</span><Button size="sm" variant="ghost" aria-label="Next page" disabled={page >= last} icon={<ChevronRight className="size-4" />} onClick={() => onPage(page + 1)} /></div>
    </div>
  );
}

/* ---------------------------------------------------------------- Files */
const PREVIEW = /^(application\/pdf|image\/(png|jpeg|gif|webp)|text\/plain)/;
export function FileList({ files, onRemove, busy }: { files: FileMeta[]; onRemove?: (id: string) => void; busy?: boolean }) {
  const [view, setView] = useState<FileMeta | null>(null);
  if (!files.length) return null;
  return (
    <>
      <ul className="space-y-1.5">{files.map((f) => (
        <li key={f.id} className="flex items-center gap-2 rounded-xl border bg-(--surface-2) px-3 py-2 text-sm">
          <FileText className="size-4 shrink-0 text-(--accent)" /><span className="min-w-0 flex-1 truncate font-medium" data-no-translate>{f.name}</span><span className="shrink-0 text-xs muted">{fmtSize(f.size)}</span>
          {PREVIEW.test(f.mime) && <button type="button" aria-label={`Preview ${f.name}`} title="Preview" className="rounded-md p-1 hover:bg-(--surface)" onClick={() => setView(f)}><Eye className="size-4" /></button>}
          <a href={fileUrl(f.id)} download aria-label={`Download ${f.name}`} title="Download" className="rounded-md p-1 hover:bg-(--surface)"><Download className="size-4" /></a>
          {onRemove && <button type="button" disabled={busy} aria-label={`Remove ${f.name}`} title="Remove" className="rounded-md p-1 text-(--bad) hover:bg-(--surface)" onClick={() => onRemove(f.id)}><Trash2 className="size-4" /></button>}
        </li>))}</ul>
      <Modal open={!!view} onClose={() => setView(null)} wide title={view?.name ?? ""} footer={view && <a href={fileUrl(view.id)} download><Button variant="soft" icon={<Download className="size-4" />}>Download</Button></a>}>
        {view && (view.mime.startsWith("image/") ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={`${fileUrl(view.id)}?inline=1`} alt={view.name} className="mx-auto max-h-[65vh]" /> : <iframe title={view.name} src={`${fileUrl(view.id)}?inline=1`} className="h-[65vh] w-full rounded-lg border bg-white" />)}
      </Modal>
    </>
  );
}
export function UploadButton({ scope, onDone, label = "Attach files", disabled }: { scope: string; onDone: (f: FileMeta[]) => void | Promise<void>; label?: string; disabled?: boolean }) {
  const ref = useRef<HTMLInputElement>(null); const [busy, setBusy] = useState(false); const toast = useToast();
  return (
    <>
      <input ref={ref} type="file" multiple hidden onChange={async (e) => { const list = e.target.files; if (!list?.length) return; setBusy(true); try { await onDone(await uploadFiles(list, scope)); } catch (x) { toast({ tone: "bad", text: errorText(x) }); } setBusy(false); if (ref.current) ref.current.value = ""; }} />
      <Button type="button" size="sm" variant="soft" loading={busy} disabled={disabled} icon={<Upload className="size-4" />} onClick={() => ref.current?.click()}>{label}</Button>
    </>
  );
}

/* ---------------------------------------------------------------- Small dialogs */
export function ReasonModal({ title, text, label = "Reason", required = true, confirm = "Confirm", danger, onClose, onSave, children }: { title: string; text?: ReactNode; label?: string; required?: boolean; confirm?: string; danger?: boolean; onClose: () => void; onSave: (reason: string) => Promise<void>; children?: ReactNode }) {
  const [v, setV] = useState(""); const [busy, setBusy] = useState(false); const toast = useToast();
  return (
    <Modal open onClose={onClose} title={title} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant={danger ? "danger" : "primary"} loading={busy} disabled={required && v.trim().length < 3} onClick={async () => { setBusy(true); try { await onSave(v.trim()); } catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(false); } }}>{confirm}</Button></>}>
      <div className="space-y-4">{text && <p className="text-sm">{text}</p>}{children}<Field label={label} hint={required ? "Required" : "Optional"}><Textarea className="min-h-20" value={v} onChange={(e) => setV(e.target.value)} /></Field></div>
    </Modal>
  );
}
/** Runs an action with a busy key and a message for success and failure. */
export function useAct() {
  const [busy, setBusy] = useState<string | null>(null); const toast = useToast();
  const act = useCallback(async (key: string, fn: () => Promise<unknown>, ok?: string) => { setBusy(key); try { await fn(); if (ok) toast({ tone: "ok", text: ok }); setBusy(null); return true; } catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(null); return false; } }, [toast]);
  return { busy, act };
}

/* ---------------------------------------------------------------- Editing lock */
interface LockState { mine: boolean; by: string | null; until: string | null }
const IDLE = 10 * 60_000;
/**
 * Keeps one RFQ (with its bid) reserved for one editor. Typing anywhere in the page reserves it; leaving, finishing or
 * ten idle minutes frees it. The server enforces the same rule on every save.
 */
export function useLock(kind: "rfqs" | "bids", id: string, canEdit: boolean) {
  const url = `/ops/${kind}/${id}/lock`; const toast = useToast();
  const { data, mutate } = useApi<LockState>(url, { refreshInterval: 20_000, dedupingInterval: 1000 });
  const mine = useRef(false); const last = useRef(0); const asking = useRef(false);
  const take = useCallback(async () => {
    if (asking.current) return; asking.current = true; last.current = Date.now();
    try { const l = await post<LockState>(url); mine.current = l.mine; await mutate(l, { revalidate: false }); if (!l.mine) toast({ tone: "bad", text: `${l.by} is editing this right now. Your changes cannot be saved until they finish.` }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    asking.current = false;
  }, [url, mutate, toast]);
  const free = useCallback(async () => { if (!mine.current) return; mine.current = false; try { await del(url); } catch { /* it runs out by itself */ } void mutate(); }, [url, mutate]);
  useEffect(() => {
    const beat = setInterval(() => { if (!mine.current) return; if (Date.now() - last.current > IDLE) void free(); else void post<LockState>(url).then((l) => { mine.current = l.mine; void mutate(l, { revalidate: false }); }).catch(() => undefined); }, 60_000);
    const bye = () => { if (mine.current) void fetch(`/api${url}`, { method: "DELETE", keepalive: true, credentials: "same-origin", headers: { "x-sbx-csrf": "1", "content-type": "application/json" } }); mine.current = false; };
    window.addEventListener("pagehide", bye);
    return () => { clearInterval(beat); window.removeEventListener("pagehide", bye); bye(); };
  }, [url, free, mutate]);
  const other = !!data?.by && !data.mine;
  /** Put on the page wrapper: the first keystroke in a form reserves the record. */
  const onInputCapture = (e: { target: EventTarget }) => { if (!canEdit || other || (e.target as HTMLElement).closest("[data-nolock]")) return; last.current = Date.now(); if (!mine.current) void take(); };
  return { state: data, other, take, free, reload: mutate, onInputCapture, taken: (l: LockState) => { mine.current = l.mine; last.current = Date.now(); void mutate(l, { revalidate: false }); }, url };
}
export function LockBanner({ lock, canEdit, canOverride }: { lock: ReturnType<typeof useLock>; canEdit: boolean; canOverride: boolean }) {
  const [over, setOver] = useState(false); const s = lock.state;
  if (!s) return null;
  if (s.mine) return <div role="status" className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-[color-mix(in_oklab,var(--ok)_35%,transparent)] bg-[color-mix(in_oklab,var(--ok)_10%,transparent)] px-4 py-2.5 text-sm"><Pencil className="size-4 text-(--ok)" /><span className="flex-1">You are editing. Others can read this but not change it.</span><Button size="sm" variant="soft" onClick={() => lock.free()}>Finish editing</Button></div>;
  if (s.by) return (
    <div role="status" className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-[color-mix(in_oklab,var(--warn)_40%,transparent)] bg-[color-mix(in_oklab,var(--warn)_12%,transparent)] px-4 py-2.5 text-sm"><Lock className="size-4 text-(--warn)" /><span className="flex-1"><b data-no-translate>{s.by}</b> <span>is editing this right now, so it is read-only for you.</span></span>
      {canOverride && <Button size="sm" variant="outline" onClick={() => setOver(true)}>Take over</Button>}
      {over && <ReasonModal title="Take over editing" text={<>{s.by} loses the right to save and is told about it. Unsaved text on their screen is not saved.</>} confirm="Take over" danger onClose={() => setOver(false)} onSave={async (reason) => { lock.taken(await post<LockState>(`${lock.url}/override`, { reason })); setOver(false); }} />}
    </div>
  );
  return canEdit ? <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border bg-(--surface-2) px-4 py-2 text-sm"><Lock className="size-4 muted" /><span className="flex-1 muted">Nobody is editing. It is reserved for you as soon as you start typing.</span><Button size="sm" variant="soft" icon={<Pencil className="size-3.5" />} onClick={() => lock.take()}>Start editing</Button></div> : null;
}
