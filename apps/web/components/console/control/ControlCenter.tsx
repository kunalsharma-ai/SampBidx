"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { BadgeAlert, Database, Eye, FormInput, History, LayoutGrid, Link2, ListPlus, ListTree, PanelsTopLeft, Plug, Search, ShieldBan, Sparkles, type LucideIcon } from "lucide-react";
import { Button, Input, PageHeader, Skeleton, Tabs } from "@/components/ui";
import { post } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cx, fmtNumber } from "@/lib/format";
import { ChangeProvider, EVERYONE, ScopeBar, useControlRefresh, type NodeItem, type Scope } from "./kit";
import { Parts } from "./Parts";
import { Detail } from "./Detail";
import { Entries, HistoryTab, OwnFields, Preview, Rules } from "./Tabs";

interface Summary { kinds: Record<string, number>; total: number; fresh: number; people: number; companies: number; off: number; locked: number; limited: number; changed: number; timed: number; rules: number }
type Tab = "features" | "menu" | "forms" | "own" | "master" | "integrations" | "dashboards" | "api" | "new" | "rules" | "history";
const TABS: { key: Tab; label: string; Icon: LucideIcon; text: string; count?: (s: Summary) => number | undefined }[] = [
  { key: "features", label: "Features", Icon: LayoutGrid, text: "Every module and feature, with the companies that have it.", count: (s) => s.kinds.feature },
  { key: "menu", label: "Menu and pages", Icon: ListTree, text: "Hide, show, rename, move or lock every section, entry and page.", count: (s) => (s.kinds.section ?? 0) + (s.kinds.entry ?? 0) + (s.kinds.page ?? 0) },
  { key: "forms", label: "Forms and fields", Icon: FormInput, text: "Hide, lock, rename or require every field, with rules and usual values.", count: (s) => (s.kinds.form ?? 0) + (s.kinds.field ?? 0) },
  { key: "own", label: "Fields of your own", Icon: ListPlus, text: "New fields for clients, vendors, bids and contact persons." },
  { key: "master", label: "Master Data", Icon: Database, text: "Every list behind the dropdowns and its entries.", count: (s) => s.kinds.list },
  { key: "integrations", label: "Integrations", Icon: Plug, text: "E-mail, chat, other applications, shared forms, keys and everything that connects from outside." },
  { key: "dashboards", label: "Dashboard parts", Icon: PanelsTopLeft, text: "What people find on their first page.", count: (s) => s.kinds.widget },
  { key: "api", label: "API addresses", Icon: Link2, text: "Every single action of the server. For special cases; features and pages close theirs by themselves.", count: (s) => s.kinds.operation },
  { key: "new", label: "New parts", Icon: Sparkles, text: "What the last version brought. It is listed here by itself.", count: (s) => s.fresh },
  { key: "rules", label: "Restrictions", Icon: ShieldBan, text: "Everything that differs from the way it was built, for whom, and since when.", count: (s) => s.rules },
  { key: "history", label: "History", Icon: History, text: "Who changed what, for whom and why. It cannot be altered." },
];
const BOARD: Record<string, string> = { SuperHome: "Super Admin", AdminHome: "Admin", MemberHome: "Member" };

export function ControlCenter() { return <ChangeProvider><Center /></ChangeProvider>; }
function Center() {
  const router = useRouter(), params = useSearchParams(); const tab = (TABS.find((t) => t.key === params.get("tab"))?.key ?? "features") as Tab; const node = params.get("part");
  const { data: s } = useApi<Summary>("/console/control/summary"); const [scope, setScope] = useState<Scope>(EVERYONE); const [q, setQ] = useState(""); const [all, setAll] = useState(""); const [seen, setSeen] = useState(false); const [entries, setEntries] = useState<"lists" | "entries">("lists"); const refresh = useControlRefresh();
  useEffect(() => { const t = setTimeout(() => setAll(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const to = (p: { tab?: Tab; part?: string | null }) => { const x = new URLSearchParams(params); if (p.tab) { x.set("tab", p.tab); x.delete("part"); setQ(""); setAll(""); } if (p.part !== undefined) { if (p.part) x.set("part", p.part); else x.delete("part"); } router.replace(`/console/control?${x}`, { scroll: false }); };
  const open = (key: string) => to({ part: key }), cur = TABS.find((t) => t.key === tab)!; const scoped = !["own", "rules", "history"].includes(tab) || !!all;
  const cards = useMemo(() => (s ? [{ l: "Parts under control", n: s.total, t: "features" as Tab }, { l: "Off for everyone", n: s.off, t: "rules" as Tab }, { l: "Limited for some", n: s.limited, t: "rules" as Tab }, { l: "Renamed or with own rules", n: s.changed, t: "rules" as Tab }, { l: "For a time", n: s.timed, t: "rules" as Tab }, { l: "New parts", n: s.fresh, t: "new" as Tab }] : null), [s]);
  const first = (n: NodeItem) => n.path[0]?.name ?? "General";
  return (
    <div className={cx(node && "ctl-with-panel")}>
      <PageHeader title="Control Center" subtitle="Everything in SampBidx, in one place. What you decide here holds on the server at once, for every company, role and person." actions={<Button variant="outline" icon={<Eye className="size-4" />} onClick={() => setSeen(true)}>As a person sees it</Button>} />
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">{cards ? cards.map((c) => <button key={c.l} type="button" onClick={() => to({ tab: c.t })} className="card px-4 py-3 text-start transition hover:-translate-y-0.5 hover:border-(--accent)!"><span className="block text-2xl font-extrabold tabular-nums">{fmtNumber(c.n)}</span><span className="text-xs font-semibold muted">{c.l}</span></button>) : [1, 2, 3, 4, 5, 6].map((i) => <Skeleton key={i} className="h-18" />)}</div>
      <div className="relative mb-5"><Search aria-hidden className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-(--accent)" /><Input aria-label="Search everything" className="h-13! rounded-2xl! ps-12 text-base!" placeholder="Search everything: features, menu, forms, fields, integrations…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label="Areas" className="card scroll-none flex gap-1 overflow-x-auto p-2 xl:sticky xl:top-20 xl:flex-col">{TABS.map((t) => { const on = !all && t.key === tab, n = s && t.count?.(s); return (
          <button key={t.key} type="button" aria-current={on ? "page" : undefined} onClick={() => to({ tab: t.key })} className={cx("flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 text-start text-sm font-semibold transition", t.key === "new" && "xl:mt-2 xl:border-t xl:rounded-t-none", on ? "bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-(--accent-ink)" : "hover:bg-(--surface-2)")}><t.Icon className="size-4 shrink-0" /><span className="flex-1 whitespace-nowrap">{t.label}</span>{!!n && <span className={cx("text-xs tabular-nums", !on && "muted")}>{fmtNumber(n)}</span>}</button>); })}</nav>
        <div className="min-w-0 space-y-4">
          {!all && <div><h2 className="flex items-center gap-2 text-lg font-extrabold"><cur.Icon className="size-5 text-(--accent)" />{cur.label}</h2><p className="text-sm muted">{cur.text}</p></div>}
          {scoped && <div className="card flex flex-wrap items-center gap-3 px-4 py-3"><ScopeBar value={scope} onChange={setScope} /></div>}
          {all ? <Parts key="all" query={{}} search={all} scope={scope} open={open} path />
            : tab === "features" ? <Parts key={tab} query={{ kind: "feature" }} scope={scope} open={open} size={200} group={first} />
            : tab === "menu" ? <Parts key={tab} query={{ kind: "section,entry,page" }} tree={{ kind: "section" }} scope={scope} open={open} size={100} />
            : tab === "forms" ? <Parts key={tab} query={{ kind: "form,field" }} tree={{ kind: "form" }} scope={scope} open={open} path />
            : tab === "own" ? <OwnFields />
            : tab === "master" ? <><Tabs value={entries} onChange={setEntries} tabs={[{ key: "lists", label: "Whole lists" }, { key: "entries", label: "Single entries" }]} />{entries === "lists" ? <Parts key={tab} query={{ kind: "list" }} scope={scope} open={open} size={100} /> : <Entries scope={scope} />}</>
            : tab === "integrations" ? <><Parts key={tab} query={{ kind: "feature", integration: "1" }} scope={scope} open={open} size={100} group={first} /><h3 className="pt-4 text-base font-extrabold">Addresses that work from outside</h3><p className="text-sm muted">Used by other applications, shared links and the sign-in.</p><Parts key="outside" query={{ kind: "operation", integration: "1" }} scope={scope} open={open} size={25} /></>
            : tab === "dashboards" ? <Parts key={tab} query={{ kind: "widget" }} scope={scope} open={open} size={100} group={(n) => BOARD[String(n.data.board)] ?? String(n.data.board)} />
            : tab === "api" ? <Parts key={tab} query={{ kind: "operation" }} scope={scope} open={open} group={(n) => n.path[n.path.length - 1]?.name ?? String(n.data.area ?? "General")} />
            : tab === "new" ? <Parts key={tab} query={{ fresh: "1" }} scope={scope} open={open} path head={!!s?.fresh && <Button variant="outline" icon={<BadgeAlert className="size-4" />} onClick={async () => { await post("/console/control/reviewed"); await refresh(); }}>I have seen them all</Button>} />
            : tab === "rules" ? <Rules open={open} /> : <HistoryTab open={open} />}
        </div>
      </div>
      <Detail node={node} scope={scope} onClose={() => to({ part: null })} onOpen={open} />
      {seen && <Preview onClose={() => setSeen(false)} />}
    </div>
  );
}
