"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Clock3, LayoutGrid, Plus, Rows3, Search, SlidersHorizontal } from "lucide-react";
import { EXT_STATE_LABEL, type ExtState } from "@sampbidx/core";
import { Button, Empty, Field, Input, Select, Skeleton, errorText } from "@/components/ui";
import { cx, fmtDate, fmtDateTime, timeAgo } from "@/lib/format";
import { canDo, useApi, useMe } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { ExportMenu, listQuery } from "../desk/kit";
import { CompanyMark } from "../logos/Mark";
import { Pager, useQuery } from "../ops/bits";
import { CopyButton, FEATURE_OF, Head, HeadButton, HeadFigure, StateBadge, WORDS, type SideKey } from "./kit";

interface Row { id: string; code: string; name: string; company: { id: string; name: string; code: string; logoUrl: string | null }; countryName: string | null; industry: string | null; contact: string | null; email: string | null; manager: string | null; state: ExtState; people: number; maxUsers: number; expiresAt: string | null; createdAt: string; lastLoginAt: string | null; url: string; work: { requests: number; quotations: number; decided: number; open: number } }
interface Data { total: number; page: number; pageSize: number; states: Record<ExtState, number>; managers: { id: string; name: string }[]; countries: { code: string; name: string }[]; items: Row[] }
const SORTS = { newest: "Newest first", name: "Company, A to Z", active: "Last sign-in", work: "Most requests", state: "Status" };

export function WorkspaceList({ k }: { k: SideKey }) {
  const w = WORDS[k], { data: me } = useMe(), { q, set } = useQuery(), query = listQuery(q), { data: d, error, mutate } = useApi<Data>(`/external/${k}/workspaces?${query}`, { refreshInterval: 60_000 });
  const [text, setText] = useState(q.q ?? ""), [filters, setFilters] = useState(!!(q.managerId || q.country)), [view, setView] = useState<"cards" | "table">("cards");
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (localStorage.getItem("sbx-ext-view") === "table") setView("table"); }, []);
  useEffect(() => { if (text === (q.q ?? "")) return; const t = setTimeout(() => set({ q: text || undefined }), 350); return () => clearTimeout(t); }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  const look = (v: "cards" | "table") => { setView(v); localStorage.setItem("sbx-ext-view", v); }, create = canDo(me, FEATURE_OF[k], "create"), all = d ? Object.values(d.states).reduce((a, n) => a + n, 0) : 0, open = (r: Row) => `${APP}/external/${k}/${r.id}`, filtered = !!(q.q || q.state || q.managerId || q.country);
  return (
    <div className="space-y-5">
      <Head side={k} title={<span className="flex items-center gap-3"><w.icon aria-hidden className="size-8 shrink-0" /><span className="min-w-0">{w.title}</span></span>} text={w.text} actions={create && <Link href={`${APP}/external/${k}/new`} className="xw-btn xw-solid uppercase"><Plus aria-hidden /><span>{w.create}</span></Link>}>
        {d && <><HeadFigure value={all} label="All" on={!q.state} onClick={() => set({ state: undefined })} />{(Object.keys(EXT_STATE_LABEL) as ExtState[]).filter((s) => d.states[s] || ["ACTIVE", "PENDING", "SUSPENDED"].includes(s)).map((s) => <HeadFigure key={s} value={d.states[s] ?? 0} label={EXT_STATE_LABEL[s]} on={q.state === s} onClick={() => set({ state: q.state === s ? undefined : s })} />)}</>}
      </Head>
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-0 flex-1 basis-60"><Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><Input aria-label="Search workspaces" className="!ps-9" placeholder="Company, workspace, contact or ID" value={text} onChange={(e) => setText(e.target.value)} /></div>
        <div className="w-full sm:w-52"><Select aria-label="Sort by" value={q.sort ?? "newest"} onChange={(e) => set({ sort: e.target.value })}>{Object.entries(SORTS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></div>
        <Button variant={filters ? "soft" : "outline"} aria-expanded={filters} icon={<SlidersHorizontal className="size-4" />} onClick={() => setFilters(!filters)}>Filters</Button>
        <div className="flex gap-1" role="group" aria-label="View"><Button variant={view === "cards" ? "soft" : "ghost"} aria-label="Cards" aria-pressed={view === "cards"} icon={<LayoutGrid className="size-4" />} onClick={() => look("cards")} /><Button variant={view === "table" ? "soft" : "ghost"} aria-label="Table" aria-pressed={view === "table"} icon={<Rows3 className="size-4" />} onClick={() => look("table")} /></div>
        {canDo(me, FEATURE_OF[k], "export") && <ExportMenu path={`/external/${k}/export`} query={query} right={FEATURE_OF[k]} disabled={!d?.total} />}
      </div>
      {filters && d && <div className="xw-panel grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3"><Field label={w.manager}><Select value={q.managerId ?? ""} onChange={(e) => set({ managerId: e.target.value || undefined })}><option value="">Anyone</option>{d.managers.map((m) => <option key={m.id} value={m.id} data-no-translate>{m.name}</option>)}</Select></Field><Field label="Country"><Select value={q.country ?? ""} onChange={(e) => set({ country: e.target.value || undefined })}><option value="">Any country</option>{d.countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</Select></Field></div>}
      {error && !d ? <Empty title="The workspaces could not be loaded" text={errorText(error)} action={<Button onClick={() => void mutate()}>Try again</Button>} /> : !d ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-64" />)}</div>
        : !d.items.length ? <div className="xw-panel p-6">{filtered ? <Empty title="No workspace fits" action={<Button variant="soft" onClick={() => { setText(""); set({ q: undefined, state: undefined, managerId: undefined, country: undefined }); }}>Show all</Button>} /> : <Empty title={k === "clients" ? "No client workspace yet" : "No vendor workspace yet"} text={k === "clients" ? "Open a workspace for a client. The client can then send requests and answer quotations there." : "Open a workspace for a vendor. The vendor can then receive requests and send quotations there."} action={create && <Link href={`${APP}/external/${k}/new`}><Button icon={<Plus className="size-4" />}>{w.create}</Button></Link>} />}</div>
        : view === "cards" ? <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{d.items.map((r) => <li key={r.id} className="xw-panel flex min-w-0 flex-col p-5 transition hover:border-(--accent)">
          <div className="flex items-start gap-3"><CompanyMark id={r.company.id} name={r.company.name} logo={r.company.logoUrl} className="size-11" /><Link href={open(r)} className="min-w-0 flex-1 group"><h2 className="break-words font-extrabold leading-tight group-hover:text-(--accent)" data-no-translate>{r.company.name}</h2><p className="mt-0.5 text-xs muted" data-no-translate>{r.code}, {r.name}</p></Link></div>
          <div className="mt-3 flex flex-wrap items-center gap-2"><StateBadge state={r.state} label={EXT_STATE_LABEL[r.state]} />{r.expiresAt && !["REVOKED"].includes(r.state) && <span className="inline-flex items-center gap-1 text-xs muted"><Clock3 aria-hidden className="size-3.5" /><span>Until {fmtDate(r.expiresAt)}</span></span>}</div>
          <dl className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(5.75rem,1fr))] gap-2 text-sm"><Fact l={k === "clients" ? "RFQs" : "RFQs sent"} v={r.work.requests} /><Fact l="Quotations" v={r.work.quotations} /><Fact l={k === "clients" ? "Accepted" : "Awarded"} v={r.work.decided} /></dl>
          <p className="mt-4 text-xs muted">{r.manager ? <span><span>{w.manager}</span>: <b className="text-(--text)" data-no-translate>{r.manager}</b></span> : <span>{w.manager} not assigned</span>}</p><p className="mt-1 text-xs muted">{r.lastLoginAt ? <span title={fmtDateTime(r.lastLoginAt)}>Last sign-in {timeAgo(r.lastLoginAt)}</span> : "Nobody has signed in yet"}, <span>{r.people === 1 ? "1 account" : `${r.people} accounts`}</span></p>
          <div className="mt-auto flex flex-wrap gap-2 pt-4"><Link href={open(r)}><Button size="sm">Manage</Button></Link><CopyButton text={r.url} what="the login address" /></div></li>)}</ul>
        : <div className="xw-panel scroll-thin overflow-x-auto"><table className="tbl min-w-[64rem]"><thead><tr><th>Company</th><th>Status</th><th>Country</th><th>{w.manager}</th><th className="text-end">RFQs</th><th className="text-end">Quotations</th><th className="text-end">{k === "clients" ? "Accepted" : "Awarded"}</th><th className="text-end">Accounts</th><th>Last sign-in</th><th>Expires</th></tr></thead><tbody>{d.items.map((r) => <tr key={r.id}><td><Link href={open(r)} className="flex items-center gap-2.5 font-bold hover:text-(--accent)"><CompanyMark id={r.company.id} name={r.company.name} logo={r.company.logoUrl} /><span className="min-w-0" data-no-translate>{r.company.name}<span className="block text-xs font-normal muted">{r.code}</span></span></Link></td><td><StateBadge state={r.state} label={EXT_STATE_LABEL[r.state]} /></td><td>{r.countryName ?? "—"}</td><td data-no-translate>{r.manager ?? "—"}</td><td className="text-end tabular-nums">{r.work.requests}</td><td className="text-end tabular-nums">{r.work.quotations}</td><td className="text-end tabular-nums">{r.work.decided}</td><td className="text-end tabular-nums">{r.people}/{r.maxUsers}</td><td>{r.lastLoginAt ? timeAgo(r.lastLoginAt) : "—"}</td><td className={cx(r.state === "EXPIRED" && "text-(--bad)")}>{fmtDate(r.expiresAt)}</td></tr>)}</tbody></table></div>}
      {!!d?.total && <div className="xw-panel"><Pager page={d.page} pageSize={d.pageSize} total={d.total} onPage={(p) => set({ page: String(p) }, true)} onSize={(n) => set({ pageSize: String(n) })} /></div>}
    </div>
  );
}
const Fact = ({ l, v }: { l: string; v: number }) => <div className="min-w-0 rounded-xl bg-(--surface-2) px-3 py-2"><dt className="text-xs muted">{l}</dt><dd className="text-lg font-extrabold tabular-nums">{v}</dd></div>;
