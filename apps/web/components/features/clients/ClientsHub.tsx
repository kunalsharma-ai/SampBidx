"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { ArrowRight, Archive, Building2, CalendarPlus, ChartNoAxesCombined, CheckCircle2, ChevronLeft, ChevronRight, ClipboardSignature, Cloud, FileSpreadsheet, LayoutGrid, Mail, MapPin, Plus, RefreshCw, RotateCcw, Rows3, Search, SlidersHorizontal, UserX, X } from "lucide-react";
import { CLIENT_SOURCES, clientSourceLabel, countryByCode, type ClientSource } from "@sampbidx/core";
import { AnimatedNumber, Badge, Button, Empty, Item, PageHeader, Skeleton, Stagger, errorText, useToast } from "@/components/ui";
import { patch, post } from "@/lib/api";
import { canUse, canDo, useApi, useMe } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { cx, timeAgo, numLocale } from "@/lib/format";
import { CompanyDetail } from "../Companies";
import { Flag } from "../PhoneInput";
import { One, useAct, type Page } from "../ops/bits";
import type { Q, SetQ } from "../desk/kit";
import { ExportButton } from "../partners/ExportDialog";
import { FilterChips, FilterFields, filterQuery, useChoices } from "../partners/filters";
import { ClassBadge, shortMoney } from "../partners/look";
import { AppMark } from "@/components/brand/AppBrand";
import { Avatar, RELATIONS, SOURCE_LOOK, SourceBadge, SourceIcon, relationLabel, tint, toneOf } from "./bits";
import { ArchivedList, BulkRemove, mayRemove } from "../records";
import { CompanyMark } from "@/components/features/logos/Mark";
import { LogosButton } from "../logos/LogosDialog";

type Row = { id: string; code: string; type: string; name: string; website: string | null; logoUrl: string | null; industry: string | null; country: string | null; city: string | null; currency: string; sources: string[]; createdAt: string; archivedAt: string | null; sampforceArchived: boolean; contacts: number; bids: number; contact: { name: string; email: string | null; designation: string | null } | null; facts: { requests: number | null; won: number | null; awardedValue: number | null; lastAt: string | null } | null; owner: { id: string; name: string } | null };
type Waiting = { id: string; ref: string; name: string; contactName: string | null; email: string | null; country: string | null; status: string; source: string; receivedAt: string; known: boolean };
export type Overview = {
  total: number; addedThisMonth: number; noContact: number; archived: number; bySource: Record<ClientSource, number>; industries: { value: string; count: number }[]; countries: { value: string; count: number }[];
  sampforce: { status: string; lastSyncAt: string | null; lastError: string | null; autoSync: boolean; sandbox: boolean; organisation: string | null; canSync: boolean; canSetUp: boolean } | null;
  form: { open: boolean; canShare: boolean; waiting: number; canAdd: boolean; records: Waiting[] } | null; lastImport: { createdAt: string; added: number } | null;
};
type SyncResult = { created: number; updated: number; duplicates: number; conflicts: number; unchanged: number; failed: number };
export const useOverview = () => useApi<Overview>("/clients/overview");

/** Reads clients from SampForce and says in one sentence what changed. */
export function useSampforceSync(done: () => unknown) {
  const { busy, act } = useAct(); const toast = useToast();
  return { busy: busy === "sync", sync: () => act("sync", async () => {
    const r = await post<SyncResult>("/integrations/sampforce/sync", { what: ["clients", "profiles"] });
    toast({ tone: r.failed ? "bad" : "ok", text: r.failed ? `${r.failed} records from SampForce could not be saved. See the log of the connection.` : r.created + r.updated + r.duplicates ? `SampForce: ${r.created} added, ${r.updated + r.duplicates} updated or linked` : "Everything from SampForce is up to date" }); await done();
  }) };
}
/** "Connected" only after a real test has passed; the server decides. */
export const sampforceState = (s: string): [string, "ok" | "warn" | "bad" | "neutral"] => (s === "CONNECTED" ? ["Connected", "ok"] : s === "CONNECTION_ERROR" ? ["Connection problem", "bad"] : s === "CONFIGURATION_REQUIRED" ? ["Not tested yet", "warn"] : ["Not connected", "neutral"]);

/** Filters that come from recorded business, also as part of the address: ?class=platinum, ?owner=… */
const FACTS = ["class", "group", "owner", "region", "category", "minRequests", "maxRequests", "minValue", "maxValue", "from", "to"];
export function ClientsHub({ embedded }: { /** Inside the Client Dashboard, which shows the figures, the submissions and the ways in elsewhere */ embedded?: boolean }) {
  const { data: me } = useMe(); const router = useRouter(); const params = useSearchParams();
  const [q, setQ] = useState(""); const [asked, setAsked] = useState(""); const [source, setSource] = useState<ClientSource | "">(""); const [type, setType] = useState(""); const [industry, setIndustry] = useState(""); const [country, setCountry] = useState(""); const [sort, setSort] = useState("name"); const [missing, setMissing] = useState(false); const [archived, setArchived] = useState(false);
  const [facts, setFacts] = useState<Q>(() => Object.fromEntries(FACTS.filter((k) => params.get(k)).map((k) => [k, params.get(k)!]))); const setFact: SetQ = (n) => setFacts((p) => Object.fromEntries(Object.entries({ ...p, ...n }).filter(([, v]) => v)) as Q); const { data: ch } = useChoices("clients", canUse(me, "client_intelligence") || canUse(me, "client_export")); const sees = !!ch?.sees; const factsKey = filterQuery(facts);
  const [page, setPage] = useState(1); const [rows, setRows] = useState(false); const [more, setMore] = useState(false);
  useEffect(() => { try { setRows(localStorage.getItem("sbx-clients-view") === "rows"); } catch { /* private window */ } }, []);
  useEffect(() => { const t = setTimeout(() => setAsked(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  useEffect(() => setPage(1), [asked, source, type, industry, country, sort, missing, archived, factsKey]);
  const find = new URLSearchParams({ page: String(page), pageSize: "24", sort, ...(asked ? { q: asked } : {}), ...(source ? { source } : {}), ...(type ? { type } : {}), ...(industry ? { industry } : {}), ...(country ? { country } : {}), ...(missing ? { missing: "contact" } : {}), ...(archived ? { view: "archived" } : facts) });
  const { data, error, mutate } = useApi<Page<Row> & { base?: string }>(`/clients?${find}`); const goto = (id: string) => router.push(`${APP}/clients/${id}`); const { data: o, mutate: reload } = useOverview();
  // The Onboarding Hub and other pages link to a client with ?open=<id>
  const open = params.get("open"); const show = (id: string | null) => router.replace(`${APP}/dashboards/clients?tab=clients${id ? `&open=${id}` : ""}`, { scroll: false });
  const changed = () => { void mutate(); void reload(); }; const { busy, sync } = useSampforceSync(changed);
  const mayEdit = canDo(me, "clients", "edit") || canDo(me, "clients", "create"), mayImport = canDo(me, "client_import", "import"), filtered = !!(asked || source || type || industry || country || missing || factsKey); const count = [type, industry, country, missing].filter(Boolean).length + Object.keys(facts).length;
  const clear = () => { setQ(""); setAsked(""); setSource(""); setType(""); setIndustry(""); setCountry(""); setMissing(false); setFacts({}); };
  const mayDrop = mayRemove(me, "client"); const [pick, setPick] = useState<string[]>([]); useEffect(() => setPick([]), [find.toString()]); // eslint-disable-line react-hooks/exhaustive-deps
  const flip = mayDrop ? (id: string) => setPick((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id])) : undefined;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  if (error && !data) return <Empty title="Clients are not available" text={errorText(error)} />;
  return (
    <div>
      <PageHeader title="Clients" subtitle="One list for every client, however they reach you." actions={<>{sees && <Link href={`${APP}/clients/intelligence`}><Button variant="outline" tabIndex={-1} icon={<ChartNoAxesCombined className="size-4" />}>Client intelligence</Button></Link>}<LogosButton side="clients" onChanged={changed} /><ExportButton side="clients" q={{ ...facts, ...(asked ? { q: asked } : {}), ...(industry ? { industry } : {}), ...(country ? { country } : {}) }} />{mayImport && <Link href={`${APP}/clients/import`}><Button variant="outline" tabIndex={-1} icon={<FileSpreadsheet className="size-4" />}>Import clients</Button></Link>}{mayEdit && <Link href={`${APP}/clients/new`}><Button icon={<Plus className="size-4" />}>New client</Button></Link>}</>} />
      {!embedded && <><Ways o={o} mayImport={mayImport} mayEdit={mayEdit} busy={busy} sync={sync} source={source} onSource={(s) => setSource(source === s ? "" : s)} />
      {!!o?.form?.waiting && <WaitingForms o={o} onDone={changed} onOpen={show} />}</>}

      <div className="card mb-5 p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <label className="inp flex min-w-52 flex-1 items-center gap-2 focus-within:border-(--accent)!"><Search className="size-4 shrink-0 muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, contact, email, city or number" aria-label="Search clients" className="bare min-w-0 flex-1 bg-transparent" />{q && <button type="button" aria-label="Clear" onClick={() => setQ("")}><X className="size-4 muted" /></button>}</label>
          <Button variant={more || count ? "outline" : "soft"} aria-expanded={more} icon={<SlidersHorizontal className="size-4" />} onClick={() => setMore(!more)}>Filters{!!count && <span className="grid size-5 place-items-center rounded-full bg-(--accent) text-[0.7rem] text-(--accent-ink)">{count}</span>}</Button>
          <One label="Sort" clearable={false} className="w-44" options={[{ value: "name", label: "Name A to Z" }, { value: "newest", label: "Newest first" }, { value: "bids", label: "Most bids" }, ...(sees ? [{ value: "class", label: "Best class first" }, { value: "requests", label: "Most requests" }, { value: "won", label: "Most awards" }, ...(ch?.money ? [{ value: "awardedValue", label: "Highest awarded value" }] : []), { value: "last", label: "Latest activity" }] : [])]} value={sort} onChange={setSort} />
          <div className="flex rounded-(--radius-sm) border p-1 max-sm:hidden" role="group" aria-label="View">{([[false, LayoutGrid, "Cards"], [true, Rows3, "List"]] as const).map(([v, Icon, l]) => <button key={l} type="button" aria-label={l} title={l} aria-pressed={rows === v} onClick={() => { setRows(v); try { localStorage.setItem("sbx-clients-view", v ? "rows" : "cards"); } catch { /* private window */ } }} className={cx("grid size-8 place-items-center rounded-lg", rows === v ? "bg-(--accent) text-(--accent-ink)" : "muted")}><Icon className="size-4" /></button>)}</div>
        </div>
        {more && <div className="mt-3 grid gap-3 border-t pt-3 sm:grid-cols-3">
          <One label="Relationship" placeholder="Every relationship" options={RELATIONS.map((r) => ({ value: r.key, label: r.label }))} value={type} onChange={setType} />
          <One label="Industry" placeholder="Every industry" options={(o?.industries ?? []).map((x) => ({ value: x.value, label: x.value, hint: String(x.count) }))} value={industry} onChange={setIndustry} />
          <One label="Country" placeholder="Every country" options={(o?.countries ?? []).map((x) => ({ value: x.value, label: countryByCode(x.value)?.name ?? x.value, hint: String(x.count) }))} value={country} onChange={setCountry} />
          {sees && !archived && <div className="sm:col-span-3"><FilterFields side="clients" q={facts} set={setFact} c={ch} skip={["country", "industry"]} /></div>}
        </div>}
        {!!factsKey && !archived && <div className="mt-3"><FilterChips side="clients" q={facts} set={setFact} c={ch} /></div>}
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <Chip on={!source && !missing && !archived} onClick={() => { setSource(""); setMissing(false); setArchived(false); }}>All<Count n={o?.total} /></Chip>
          {CLIENT_SOURCES.filter((s) => o?.bySource[s.key] || source === s.key).map((s) => { const l = SOURCE_LOOK[s.key]; return <Chip key={s.key} tone={l.tone} on={source === s.key} onClick={() => { setArchived(false); setSource(source === s.key ? "" : s.key); }}><SourceIcon source={s.key} /><span>{s.label}</span><Count n={o?.bySource[s.key]} /></Chip>; })}
          {(!!o?.noContact || missing) && <Chip tone="#d97706" on={missing} onClick={() => setMissing(!missing)}><UserX className="size-3.5" /><span>No contact yet</span><Count n={o?.noContact} /></Chip>}
          {(!!o?.archived || archived || mayDrop) && <Chip tone="#64748b" on={archived} onClick={() => setArchived(!archived)}><Archive className="size-3.5" /><span>Archived</span><Count n={o?.archived} /></Chip>}
          {filtered && <button type="button" onClick={clear} className="ms-auto text-xs font-semibold text-(--accent) hover:underline">Clear filters</button>}
        </div>
      </div>

      {pick.length > 0 && !archived && <div className="card stick-top mb-4 flex flex-wrap items-center gap-2 bg-(--surface-solid)! px-4 py-2.5 text-sm"><b className="tabular-nums">{pick.length}</b><span className="me-2 font-bold">selected</span><BulkRemove kind="client" ids={pick} onDone={() => { setPick([]); changed(); }} /><Button size="sm" variant="ghost" onClick={() => setPick([])}>Clear</Button></div>}
      {archived ? <ArchivedList kind="client" onChanged={changed} onOpen={(r) => show(r.id)} /> : !data ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{[1, 2, 3, 4, 5, 6].map((i) => <Skeleton key={i} className="h-44" />)}</div>
        : !data.items.length ? <div className="card">{filtered ? <Empty icon={<Search className="size-7" />} title="No client matches" text="Try another word or remove a filter." action={<Button variant="soft" onClick={() => { clear(); setArchived(false); }}>Show all clients</Button>} /> : <Empty icon={<Building2 className="size-7" />} title="Your client list starts here" text="Connect SampForce, import a file, share your client form, or add the first one yourself." action={mayEdit && <Link href={`${APP}/clients/new`}><Button icon={<Plus className="size-4" />}>Add the first client</Button></Link>} />}</div>
        : <>
          {rows ? <List items={data.items} base={data.base} sees={sees} onOpen={goto} pick={pick} flip={flip} /> : <Stagger key={`${find}`} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{data.items.map((c) => <Item key={c.id}><div className="relative h-full"><Card c={c} base={data.base} onOpen={() => goto(c.id)} />{flip && <input type="checkbox" aria-label={`Select ${c.name}`} className="absolute bottom-5 end-5 size-4 cursor-pointer accent-(--accent)" checked={pick.includes(c.id)} onChange={() => flip(c.id)} />}</div></Item>)}</Stagger>}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-sm muted"><span><b className="tabular-nums text-(--text)">{(data.page - 1) * data.pageSize + 1}–{Math.min(data.total, data.page * data.pageSize)}</b> <span>of</span> <b className="tabular-nums text-(--text)">{data.total.toLocaleString(numLocale())}</b></span>
            {pages > 1 && <div className="flex items-center gap-1"><Button size="sm" variant="soft" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="size-4 rtl:rotate-180" /></Button><span className="px-2 tabular-nums">{page} / {pages}</span><Button size="sm" variant="soft" aria-label="Next page" disabled={page >= pages} onClick={() => setPage(page + 1)}><ChevronRight className="size-4 rtl:rotate-180" /></Button></div>}
          </div>
        </>}
      {open && <CompanyDetail id={open} base={APP} onClose={() => show(null)} onChanged={changed} />}
    </div>
  );
}

/** The ways clients arrive, as a part of another page. */
export function ClientWays({ onPick, onSources }: { onPick: () => void; onSources: () => void }) {
  const { data: me } = useMe(); const { data: o, mutate } = useOverview(); const { busy, sync } = useSampforceSync(() => mutate());
  return <Ways o={o} mayImport={canDo(me, "client_import", "import")} mayEdit={canDo(me, "clients", "edit") || canDo(me, "clients", "create")} busy={busy} sync={sync} source="" onSource={(s) => (s === "MANUAL" ? onPick : onSources)()} />;
}
/** Submissions of the client form that wait for somebody. Nothing when there are none. */
export function ClientWaiting({ onDone }: { onDone: () => void }) {
  const router = useRouter(); const { data: o, mutate } = useOverview(); if (!o?.form?.waiting) return null; return <WaitingForms o={o} onDone={() => { void mutate(); onDone(); }} onOpen={(id) => router.push(`${APP}/clients/${id}`)} />;
}
const Count = ({ n }: { n?: number }) => <span className="text-xs tabular-nums opacity-75">{(n ?? 0).toLocaleString(numLocale())}</span>;
function Chip({ on, tone = "var(--accent)", onClick, children }: { on: boolean; tone?: string; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-pressed={on} onClick={onClick} style={tint(tone)} className={cx("inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[0.8rem] font-semibold transition", on ? "pick-solid border-transparent!" : "bg-(--surface-solid) hover:border-(--pick)!")}>{children}</button>;
}

/** The three ways a client arrives by itself, each with its real state. */
function Ways({ o, mayImport, mayEdit, busy, sync, source, onSource }: { o?: Overview; mayImport: boolean; mayEdit: boolean; busy: boolean; sync: () => unknown; source: string; onSource: (s: ClientSource) => void }) {
  if (!o) return <div className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-44" />)}</div>;
  const s = o.sampforce, on = s?.status === "CONNECTED", [label, tone] = sampforceState(s?.status ?? "");
  return (
    <Stagger className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      <Item><div className="relative flex h-full min-h-44 flex-col overflow-hidden rounded-(--radius) bg-[linear-gradient(140deg,var(--accent),var(--accent-2))] p-5 text-(--accent-ink) shadow-xl">
        <span aria-hidden className="blob -end-8 -top-10 size-36 bg-white/40" /><span className="relative text-sm font-bold opacity-90">All clients</span><AnimatedNumber value={o.total} className="relative mt-1 text-5xl font-extrabold tracking-tight" />
        <span className="relative mt-auto flex items-center gap-1.5 text-sm font-semibold"><CalendarPlus className="size-4" /><b className="tabular-nums">{o.addedThisMonth}</b><span>new this month</span></span>
      </div></Item>
      {s && <Way k="SAMPFORCE" Icon={Cloud} n={o.bySource.SAMPFORCE} on={source === "SAMPFORCE"} pick={onSource} state={<Badge tone={tone}>{on && s.sandbox ? "Test connection" : label}</Badge>}
        text={on ? (s.lastSyncAt ? <><span>Last read</span> <span>{timeAgo(s.lastSyncAt)}</span></> : <span>Ready for the first read</span>) : <span>Clients won in SampForce arrive here by themselves.</span>}
        action={on ? s.canSync && <button type="button" disabled={busy} onClick={sync} className="way-go"><RefreshCw className={cx("size-4", busy && "animate-spin")} />Read now</button> : <Link href={`${APP}/clients/sources`} className="way-go">{s.canSetUp ? "Set up" : "See how"}<ArrowRight className="size-4 rtl:rotate-180" /></Link>} />}
      <Way k="IMPORT" Icon={FileSpreadsheet} n={o.bySource.IMPORT} on={source === "IMPORT"} pick={onSource} state={<Badge>Excel or CSV</Badge>}
        text={o.lastImport ? <><span>Last file</span> <span>{timeAgo(o.lastImport.createdAt)}</span></> : <span>Bring a whole list at once, checked before it is saved.</span>} action={mayImport && <Link href={`${APP}/clients/import`} className="way-go">Import a file<ArrowRight className="size-4 rtl:rotate-180" /></Link>} />
      {o.form && <Way k="FORM" Icon={ClipboardSignature} n={o.bySource.FORM} on={source === "FORM"} pick={onSource} state={<Badge tone={o.form.open ? "ok" : "neutral"}>{o.form.open ? "Form is open" : "Form is closed"}</Badge>}
        text={o.form.waiting ? <><b className="tabular-nums text-(--text)">{o.form.waiting}</b> <span>waiting for your review</span></> : <span>Clients fill in their own details. You approve them.</span>} action={<Link href={`${APP}/clients/sources`} className="way-go">{o.form.canShare ? "Share the form" : "Open"}<ArrowRight className="size-4 rtl:rotate-180" /></Link>} />}
    </Stagger>
  );
}
function Way({ k, Icon, n, on, pick, state, text, action }: { k: ClientSource; Icon: typeof Cloud; n: number; on: boolean; pick: (s: ClientSource) => void; state: React.ReactNode; text: React.ReactNode; action: React.ReactNode }) {
  return (
    <Item className="h-full"><motion.div whileHover={{ y: -3 }} style={tint(SOURCE_LOOK[k].tone)} className={cx("card relative flex h-full min-h-44 flex-col overflow-hidden p-5", on && "border-(--pick)! ring-2 ring-(--pick)")}>
      <span aria-hidden className="absolute -end-6 -top-8 size-28 rounded-full bg-(--pick) opacity-10" />
      <div className="relative flex items-start justify-between gap-2">{k === "SAMPFORCE" ? <AppMark app="sampforce" size={52} tile /> : <span className="pick-solid grid size-11 place-items-center rounded-2xl shadow-md"><Icon className="size-5" /></span>}{state}</div>
      <button type="button" aria-pressed={on} onClick={() => pick(k)} className="relative mt-3 flex items-baseline gap-2 text-start"><AnimatedNumber value={n} className="text-2xl font-extrabold" /><b className="text-sm">{clientSourceLabel(k)}</b></button>
      <p className="relative mb-3 mt-0.5 text-xs leading-relaxed muted">{text}</p><div className="relative mt-auto">{action}</div>
    </motion.div></Item>
  );
}

/** What people sent through the client form. It joins the list only after somebody approved it. */
function WaitingForms({ o, onDone, onOpen }: { o: Overview; onDone: () => void; onOpen: (id: string) => void }) {
  const f = o.form!; const { busy, act } = useAct(); const toast = useToast();
  const add = (r: Waiting) => act(r.id, async () => {
    if (r.status !== "APPROVED") await patch(`/onboarding/clients/submissions/${r.id}`, { status: "APPROVED" });
    const x = await post<{ companyId?: string; id?: string }>(`/onboarding/clients/submissions/${r.id}/add`, {}); toast({ tone: "ok", text: r.known ? `${r.name} was linked to the client you had` : `${r.name} is in your client list` }); onDone(); if (x.companyId) onOpen(x.companyId);
  });
  return (
    <section className="card mb-6 overflow-hidden" style={tint(SOURCE_LOOK.FORM.tone)}>
      <header className="pick-head flex flex-wrap items-center gap-3 px-5 py-3.5"><span className="pick-solid grid size-9 place-items-center rounded-xl"><ClipboardSignature className="size-[18px]" /></span><div className="min-w-0 flex-1"><h2 className="font-extrabold">New from your client form</h2><p className="text-xs opacity-80">Read the details, then approve. Only then they join your list.</p></div>{f.waiting > f.records.length && <Link href={`${APP}/onboarding/clients`} className="text-sm font-bold hover:underline">See all</Link>}</header>
      <ul className="divide-y">{f.records.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-3"><Avatar name={r.name} className="size-10 text-xs" /><div className="min-w-40 flex-1"><div className="flex flex-wrap items-center gap-2"><b className="break-words" data-no-translate>{r.name}</b>{r.known && <Badge tone="info">Already a client</Badge>}</div><div className="text-xs break-words muted"><span data-no-translate>{[r.contactName, r.email, countryByCode(r.country ?? "")?.name ?? r.country].filter(Boolean).join(" · ")}</span> · <span>{timeAgo(r.receivedAt)}</span></div></div>
          <div className="flex flex-wrap gap-2"><Link href={`${APP}/onboarding/clients/${r.id}`}><Button size="sm" variant="soft">Read details</Button></Link>{f.canAdd && <Button size="sm" loading={busy === r.id} icon={<CheckCircle2 className="size-3.5" />} onClick={() => add(r)}>{r.known ? "Approve and link" : "Approve and add"}</Button>}</div></li>
      ))}</ul>
    </section>
  );
}

const place = (c: Row) => [c.city, c.country ? countryByCode(c.country)?.name ?? c.country : null].filter(Boolean).join(", ");
function Card({ c, base, onOpen }: { c: Row; base?: string; onOpen: () => void }) {
  const [a, b] = toneOf(c.name);
  return (
    <button type="button" onClick={onOpen} className="card group relative flex h-full w-full flex-col overflow-hidden p-5 text-start transition hover:-translate-y-1 hover:shadow-xl">
      <span aria-hidden className="absolute inset-x-0 top-0 h-1.5 origin-left scale-x-50 transition-transform duration-300 group-hover:scale-x-100 rtl:origin-right" style={{ background: `linear-gradient(90deg, ${a}, ${b})` }} />
      <span className="flex items-start gap-3"><CompanyMark id={c.id} name={c.name} logo={c.logoUrl} className="size-12 rounded-xl! text-base" /><span className="min-w-0 flex-1"><b className="line-clamp-2 leading-snug break-words" data-no-translate>{c.name}</b><span className="mt-0.5 block truncate text-xs muted"><span data-no-translate>{c.code}</span>{c.industry && <> · <span>{c.industry}</span></>}</span></span>
        <span className="flex shrink-0 gap-1">{c.sources.map((s) => <SourceBadge key={s} source={s} small />)}</span></span>
      <span className="mt-3 block empty:hidden"><ClassBadge inside side="clients" id={c.id} currency={base} /></span>
      <span className="mt-3 block space-y-1.5 text-sm">
        <span className="flex items-center gap-2">{c.country ? <Flag code={c.country} /> : <MapPin className="size-4 w-[21px] muted" />}{place(c) ? <span className="truncate" data-no-translate>{place(c)}</span> : <span className="muted">No location yet</span>}</span>
        <span className="flex items-center gap-2"><Mail className="size-4 w-[21px] shrink-0 muted" />{c.contact ? <span className="truncate" data-no-translate>{c.contact.name}{c.contact.email && c.contact.email !== c.contact.name ? ` · ${c.contact.email}` : ""}</span> : <span className="text-(--warn)">No contact yet</span>}</span>
      </span>
      {c.facts && <span className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-(--surface-2) p-2.5 text-center">{([["Requests", c.facts.requests ?? 0], ["Awarded", c.facts.won ?? 0], c.facts.awardedValue !== null ? ["Value", shortMoney(c.facts.awardedValue, base)] : ["Last activity", c.facts.lastAt ? timeAgo(c.facts.lastAt) : "–"]] as [string, string | number][]).map(([l, v]) => <span key={l} className="min-w-0"><b className="block truncate text-sm tabular-nums">{v}</b><span className="block truncate text-[0.68rem] muted">{l}</span></span>)}</span>}
      <span className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 pt-4 text-xs muted"><span><b className="tabular-nums text-(--text)">{c.contacts}</b> <span>{c.contacts === 1 ? "contact" : "contacts"}</span></span><span><b className="tabular-nums text-(--text)">{c.bids}</b> <span>{c.bids === 1 ? "bid" : "bids"}</span></span><span data-no-translate>{c.currency}</span>{c.type !== "CLIENT" && <Badge tone="accent">{relationLabel(c.type)}</Badge>}{c.sampforceArchived && <Badge tone="warn">Archived in SampForce</Badge>}{c.archivedAt && <Badge><RotateCcw className="size-3" />Archived</Badge>}</span>
    </button>
  );
}
function List({ items, base, sees, onOpen, pick, flip }: { items: Row[]; base?: string; sees: boolean; onOpen: (id: string) => void; pick: string[]; flip?: (id: string) => void }) {
  return (
    <div className="card overflow-hidden"><div className="scroll-thin overflow-x-auto"><table className="tbl text-sm"><thead><tr>{flip && <th className="w-8" />}<th>Client</th>{sees && <><th>Classification</th><th>Requests</th><th>Awarded</th><th>Relationship Owner</th></>}<th>Source</th><th>Industry</th><th>Location</th><th>Contact</th><th>Bids</th></tr></thead><tbody>
      {items.map((c) => <tr key={c.id} className="cursor-pointer" onClick={() => onOpen(c.id)}>
        {flip && <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Select ${c.name}`} className="size-4 accent-(--accent)" checked={pick.includes(c.id)} onChange={() => flip(c.id)} /></td>}
        <td><button type="button" className="flex items-center gap-3 text-start" onClick={(e) => { e.stopPropagation(); onOpen(c.id); }}><CompanyMark id={c.id} name={c.name} logo={c.logoUrl} className="size-9 text-xs" /><span className="min-w-0"><b className="block max-w-64 truncate" data-no-translate>{c.name}</b><span className="text-xs muted" data-no-translate>{c.code}</span></span></button></td>
        {sees && <><td><ClassBadge side="clients" id={c.id} currency={base} size="sm" /></td><td className="tabular-nums">{c.facts?.requests ?? "–"}</td><td className="whitespace-nowrap tabular-nums">{c.facts?.won ?? "–"}{!!c.facts?.awardedValue && <span className="block text-xs muted">{shortMoney(c.facts.awardedValue, base)}</span>}</td><td className="whitespace-nowrap" data-no-translate>{c.owner?.name ?? "–"}</td></>}
        <td><span className="flex gap-1">{c.sources.map((s) => <SourceBadge key={s} source={s} small />)}</span></td><td>{c.industry ?? <span className="muted">—</span>}</td><td className="whitespace-nowrap"><span className="flex items-center gap-2" data-no-translate>{c.country && <Flag code={c.country} />}{place(c) || "—"}</span></td>
        <td>{c.contact ? <span className="block max-w-56" data-no-translate><span className="block truncate">{c.contact.name}</span><span className="block truncate text-xs muted">{c.contact.email}</span></span> : <span className="text-xs text-(--warn)">No contact yet</span>}</td><td className="tabular-nums">{c.bids}</td></tr>)}
    </tbody></table></div></div>
  );
}
