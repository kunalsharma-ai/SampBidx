"use client";
import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { Building2, Crown, LayoutGrid, Radio, Rows3, Search, Settings2, ShieldCheck, Smile, Users, WifiOff, X } from "lucide-react";
import { PRESENCE, PRESENCE_COLOR, PRESENCE_LABEL, PRESENCE_ORDER, type PresenceSettings, type PresenceStatus } from "@sampbidx/core";
import { AnimatedNumber, Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, errorText, useToast } from "@/components/ui";
import { Avatar, StatusDot } from "@/components/ui/Avatar";
import { ChatWith } from "@/components/features/sampconnect/ChatWith";
import { Failed } from "@/components/features/ops/Work";
import { put } from "@/lib/api";
import { useApi, useMe } from "@/lib/hooks";
import { cx, timeAgo } from "@/lib/format";
import { BOARD, CONSOLE_BOARD } from "@/lib/presence";
import { useConnection } from "@/lib/realtime";
import { ROLE_LABEL, ROLE_TONE, type Role } from "@/lib/people";
import { Banner } from "./Banner";
import { MoodLine, StatusDialog, StatusPill, statusInk } from "./Status";

export interface Person { id: string; name: string; fullName: string; title: string | null; role: Role | "CONSOLE"; team: { id: string; name: string } | null; workspace: string | null; photo: string | null; banner: string | null; look: { theme: string; banner: string }; headline: string; status: PresenceStatus; since: string | null; mood: string | null; message: string | null; lastActiveAt: string | null }
interface Board { at: string; people: Person[]; settings: PresenceSettings; limits: Record<"timeoutSeconds" | "awayMinutes", [number, number]>; mayChange: boolean; profiles: boolean }
interface ConsoleBoard { at: string; people: Person[]; organisations: { id: string; name: string; total: number; live: number; roles: Record<string, { total: number; live: number }> }[] }

/** Counts up once a second, so "3 s ago" stays true. */
function useNow(ms: number) { const [now, setNow] = useState(() => Date.now()); useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]); return now; }
const span = (from: string | null, now: number) => { if (!from) return null; const m = Math.floor((now - new Date(from).getTime()) / 60_000); return m < 1 ? "just now" : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} d`; };

/** "3s ago" in the language of the page. */
const ago = (s: number) => new Intl.RelativeTimeFormat(`${document.documentElement.lang || "en"}-u-nu-latn`, { style: "narrow" }).format(-s, "second");

/** Says plainly whether the figures are live, and how old they are when they are not. */
function LiveSign({ at, failed }: { at: number; failed: boolean }) {
  const c = useConnection(); const now = useNow(1000); const s = Math.max(0, Math.round((now - at) / 1000)); const live = c.live && !failed && s < 90;
  const age = s < 60 ? ago(s) : timeAgo(new Date(at));
  return (
    <span role="status" className={cx("inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-bold", !live && "border-(--warn)")}>
      {live ? <StatusDot status="ONLINE" size={9} live /> : <WifiOff className="size-3.5 text-(--warn)" />}<span>{live ? "Live" : "Not live, reconnecting"}</span><span className="font-medium muted tabular-nums" aria-hidden><span>updated</span> <span>{age}</span></span>
    </span>
  );
}

function Tile({ on, onClick, tone, label, value, children, title }: { on: boolean; onClick: () => void; tone: string; label: string; value: number; children?: ReactNode; title?: string }) {
  return (
    <motion.button type="button" title={title} aria-pressed={on} onClick={onClick} whileTap={{ scale: 0.97 }} className="card group relative min-w-0 overflow-hidden p-4 text-start transition hover:-translate-y-0.5" style={on ? { borderColor: tone, boxShadow: `0 0 0 2px color-mix(in oklab, ${tone} 45%, transparent)` } : undefined}>
      <span aria-hidden className="absolute -end-5 -top-5 size-20 rounded-full opacity-15 blur-xl transition group-hover:opacity-35" style={{ background: tone }} />
      <span className="relative flex items-center gap-2 text-xs font-semibold leading-tight">{children}<span className="min-w-0">{label}</span></span><AnimatedNumber value={value} className="relative mt-1 block text-2xl font-extrabold" />
    </motion.button>
  );
}

function Hero({ people }: { people: Person[] }) {
  const total = people.length, live = people.filter((p) => p.status !== "OFFLINE").length, online = people.filter((p) => p.status === "ONLINE").length; const r = 52, c = 2 * Math.PI * r;
  const parts = PRESENCE.map((s) => ({ s, n: people.filter((p) => p.status === s).length })).filter((x) => x.n);
  const faces = people.filter((p) => p.status !== "OFFLINE").slice(0, 9);
  return (
    <section className="card relative overflow-hidden p-5 md:p-7">
      <span aria-hidden className="banner-glow absolute -start-20 -top-24 size-64 rounded-full bg-emerald-500/15 blur-3xl" /><span aria-hidden className="banner-glow absolute -bottom-28 end-0 size-72 rounded-full bg-(--accent)/15 blur-3xl" style={{ animationDelay: "-6s" }} />
      <div className="relative flex flex-wrap items-center gap-x-8 gap-y-5">
        <div className="relative grid size-32 shrink-0 place-items-center">
          <svg viewBox="0 0 120 120" className="absolute inset-0 -rotate-90" aria-hidden><circle cx="60" cy="60" r={r} fill="none" strokeWidth="9" stroke="color-mix(in oklab, currentColor 12%, transparent)" /><motion.circle cx="60" cy="60" r={r} fill="none" strokeWidth="9" strokeLinecap="round" stroke={PRESENCE_COLOR.ONLINE} strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - (total ? live / total : 0)), opacity: live ? 1 : 0 }} transition={{ type: "spring", stiffness: 60, damping: 18 }} /></svg>
          <span className="text-center"><AnimatedNumber value={live} className="block text-4xl font-extrabold leading-none" /><span className="text-xs muted"><span>of</span> <span className="tabular-nums">{total}</span></span></span>
        </div>
        <div className="min-w-0 flex-1 basis-72">
          <h2 className="text-lg font-extrabold">Here right now</h2>
          <p className="text-sm muted"><b className="tabular-nums" style={{ color: statusInk("ONLINE") }}>{online}</b> <span>Online out of</span> <b className="tabular-nums text-(--text)">{total}</b></p>
          <div className="mt-4 flex h-3 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={parts.map((p) => `${PRESENCE_LABEL[p.s]}: ${p.n}`).join(", ")}>{parts.map((p) => <motion.span key={p.s} layout className="h-full first:rounded-s-full last:rounded-e-full" style={{ flexGrow: p.n, flexBasis: 0, background: PRESENCE_COLOR[p.s] }} transition={{ type: "spring", stiffness: 120, damping: 22 }} />)}</div>
          <div className="mt-4 flex min-h-10 items-center"><AnimatePresence initial={false}>{faces.map((p) => <motion.span key={p.id} layout initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0 }} className="-me-2" title={p.name}><Avatar name={p.name} photo={p.photo} status={p.status} size={38} ring="var(--surface-solid)" /></motion.span>)}</AnimatePresence>{live > faces.length && <span className="ms-4 text-xs font-bold muted">+{live - faces.length}</span>}{!live && <span className="text-sm muted">Nobody is here at the moment.</span>}</div>
        </div>
      </div>
    </section>
  );
}

const RoleBadge = ({ role }: { role: Person["role"] }) => (role === "CONSOLE" ? <Badge tone="accent">Console Admin</Badge> : <Badge tone={ROLE_TONE[role]}>{ROLE_LABEL[role]}</Badge>);
function Seen({ p, now }: { p: Person; now: number }) { return p.status === "OFFLINE" && p.lastActiveAt ? <span className="text-xs muted"><span>Last active</span> <span>{span(p.lastActiveAt, now) === "just now" ? "just now" : timeAgo(p.lastActiveAt)}</span></span> : null; }

function PersonCard({ p, href, me, now }: { p: Person; href: string | null; me: boolean; now: number }) {
  const body = (
    <>
      <Banner look={p.look} photo={p.banner} className="h-20 shrink-0"><span className="absolute end-2.5 top-2.5 rounded-full bg-(--surface-solid)"><StatusPill status={p.status} note={p.status === "OFFLINE" ? null : span(p.since, now)} /></span></Banner>
      <div className="relative -mt-8 flex flex-1 flex-col px-4 pb-4">
        <Avatar name={p.name} photo={p.photo} status={p.status} size={64} ring="var(--surface-solid)" />
        <div className="mt-2 flex items-center gap-1.5"><b className="truncate text-base group-hover:text-(--accent)" data-no-translate title={p.fullName}>{p.name}</b>{me && <Badge>You</Badge>}</div>
        <div className="truncate text-sm muted" data-no-translate>{p.title || "\u00a0"}</div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5"><RoleBadge role={p.role} />{p.team && <Badge><span data-no-translate>{p.team.name}</span></Badge>}</div>
        {p.headline && <p className="mt-3 line-clamp-2 text-sm" data-no-translate>{p.headline}</p>}
        <div className="mt-auto space-y-2 pt-3"><MoodLine mood={p.mood} message={p.message} className="rounded-xl bg-(--surface-2) px-3 py-2 text-xs" /><Seen p={p} now={now} /></div>
      </div>
    </>
  );
  const c = "person-card card group flex h-full min-w-0 flex-col overflow-hidden"; const style = { "--tone": PRESENCE_COLOR[p.status] } as React.CSSProperties;
  return (
    <div className="relative h-full">
      {href ? <Link href={href} className={c} style={style}>{body}</Link> : <div className={c} style={style}>{body}</div>}
      {/* Beside the picture, where the card is empty; a button cannot be inside the link */}
      <span className="absolute end-4 top-22" data-layout-ok><ChatWith person={{ id: p.id, name: p.name }} /></span>
    </div>
  );
}
function PersonRow({ p, href, me, now }: { p: Person; href: string | null; me: boolean; now: number }) {
  const body = (
    <><Avatar name={p.name} photo={p.photo} status={p.status} size={42} />
      <span className="min-w-0 flex-1 basis-40"><span className="flex items-center gap-1.5"><b className="truncate" data-no-translate>{p.name}</b>{me && <Badge>You</Badge>}</span><span className="block truncate text-xs muted" data-no-translate>{[p.title, p.team?.name].filter(Boolean).join(" · ") || "\u00a0"}</span></span>
      <span className="hidden w-28 md:block"><RoleBadge role={p.role} /></span>
      <span className="hidden min-w-0 flex-1 text-sm lg:block"><MoodLine mood={p.mood} message={p.message} /></span>
      <span className="flex shrink-0 flex-col items-end gap-0.5"><StatusPill status={p.status} note={p.status === "OFFLINE" ? null : span(p.since, now)} /><Seen p={p} now={now} /></span></>
  );
  const c = "flex min-w-0 flex-1 items-center gap-3 py-3 ps-4";
  return <div className="flex items-center gap-2 pe-4 transition hover:bg-(--surface-2)">{href ? <Link href={href} className={c}>{body}</Link> : <div className={c}>{body}</div>}<ChatWith compact person={{ id: p.id, name: p.name }} /></div>;
}

const VIEW = "sbx-team-view"; const PAGE = 60;
function Directory({ people, link, teams, status, setStatus, role, setRole }: { people: Person[]; link: ((p: Person) => string) | null; teams: boolean; status: string; setStatus: (s: string) => void; role: string; setRole: (r: string) => void }) {
  const { data: me } = useMe(); const now = useNow(20_000); const [q, setQ] = useState(""); const text = useDeferredValue(q.trim().toLowerCase()); const [team, setTeam] = useState(""); const [sort, setSort] = useState("status"); const [view, setView] = useState("cards"); const [max, setMax] = useState(PAGE);
  useEffect(() => { try { const v = localStorage.getItem(VIEW); if (v === "list") setView(v); } catch { /* private window */ } }, []);
  const show = (v: string) => { setView(v); try { localStorage.setItem(VIEW, v); } catch { /* private window */ } };
  const teamList = useMemo(() => [...new Map(people.flatMap((p) => (p.team ? [[p.team.id, p.team.name] as const] : []))).entries()].sort((a, b) => a[1].localeCompare(b[1])), [people]);
  const rows = useMemo(() => people.filter((p) => (!status || p.status === status || (status === "LIVE" && p.status !== "OFFLINE")) && (!role || p.role === role) && (!team || (team === "-" ? !p.team : p.team?.id === team)) && (!text || `${p.name} ${p.fullName} ${p.title ?? ""} ${p.headline} ${p.team?.name ?? ""}`.toLowerCase().includes(text)))
    .sort((a, b) => (sort === "status" ? PRESENCE_ORDER[a.status] - PRESENCE_ORDER[b.status] : 0) || a.name.localeCompare(b.name)), [people, status, role, team, text, sort]);
  const filtered = !!(status || role || team || text); const clear = () => { setStatus(""); setRole(""); setTeam(""); setQ(""); };
  const cell = "h-10! w-full sm:w-auto!";
  return (
    <section aria-label="Directory">
      <div className="card mb-4 flex flex-wrap items-center gap-2 p-3">
        <label className="flex h-10 min-w-0 flex-1 basis-56 items-center gap-2 rounded-(--radius-sm) border bg-(--surface-solid) px-3 focus-within:border-(--accent)"><Search className="size-4 shrink-0 muted" /><input value={q} onChange={(e) => { setQ(e.target.value); setMax(PAGE); }} placeholder="Search by name, designation or team" aria-label="Search people" className="bare min-w-0 flex-1 bg-transparent text-sm" /></label>
        {teams && <Select aria-label="Role" className={cell} value={role} onChange={(e) => setRole(e.target.value)}><option value="">All roles</option>{(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select>}
        {teams && teamList.length > 0 && <Select aria-label="Team" className={cell} value={team} onChange={(e) => setTeam(e.target.value)}><option value="">All teams</option>{teamList.map(([k, n]) => <option key={k} value={k} data-no-translate>{n}</option>)}<option value="-">Without a team</option></Select>}
        <Select aria-label="Availability" className={cell} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Any availability</option><option value="LIVE">Everyone who is here</option>{PRESENCE.map((s) => <option key={s} value={s}>{PRESENCE_LABEL[s]}</option>)}</Select>
        <Select aria-label="Sort by" className={cell} value={sort} onChange={(e) => setSort(e.target.value)}><option value="status">Available first</option><option value="name">Name A to Z</option></Select>
        <div role="group" aria-label="View" className="flex rounded-(--radius-sm) border p-0.5">{([["cards", "Cards", LayoutGrid], ["list", "Compact list", Rows3]] as const).map(([k, l, I]) => <button key={k} type="button" aria-pressed={view === k} aria-label={l} title={l} onClick={() => show(k)} className={cx("grid size-9 place-items-center rounded-[calc(var(--radius-sm)-4px)]", view === k ? "bg-(--accent) text-(--accent-ink)" : "muted")}><I className="size-4" /></button>)}</div>
      </div>
      <div className="mb-3 flex min-h-7 items-center gap-3 text-sm muted"><span><b className="tabular-nums text-(--text)">{rows.length}</b> <span>{rows.length === 1 ? "person" : "people"}</span></span>{filtered && <button type="button" onClick={clear} className="flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold hover:border-(--accent) hover:text-(--accent)"><X className="size-3" /><span>Clear filters</span></button>}</div>
      {!rows.length ? <div className="card"><Empty icon={<Users className="size-7" />} title="Nobody matches" text={filtered ? "Change the search or the filters to see more people." : "People appear here once their account is active."} action={filtered && <Button variant="outline" onClick={clear}>Clear filters</Button>} /></div>
        : view === "cards" ? <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">{rows.slice(0, max).map((p) => <motion.li key={p.id} layout="position" className="min-w-0" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", stiffness: 260, damping: 28 }}><PersonCard p={p} me={p.id === me?.id} now={now} href={link?.(p) ?? null} /></motion.li>)}</ul>
          : <ul className="card divide-y overflow-hidden">{rows.slice(0, max).map((p) => <motion.li key={p.id} layout="position"><PersonRow p={p} me={p.id === me?.id} now={now} href={link?.(p) ?? null} /></motion.li>)}</ul>}
      {rows.length > max && <div className="mt-5 text-center"><Button variant="outline" onClick={() => setMax(max + PAGE)}>Show more</Button></div>}
    </section>
  );
}

const ROLES: [Role, string, typeof Crown, string][] = [["SUPER_ADMIN", "Super Admins", Crown, "#a16207"], ["ADMIN", "Admins", ShieldCheck, "#0369a1"], ["MEMBER", "Members", Users, "#7c3aed"]];
function StatusTiles({ people, status, setStatus }: { people: Person[]; status: string; setStatus: (s: string) => void }) {
  return <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">{PRESENCE.map((s) => <Tile key={s} on={status === s} tone={PRESENCE_COLOR[s]} label={PRESENCE_LABEL[s]} value={people.filter((p) => p.status === s).length} onClick={() => setStatus(status === s ? "" : s)}><StatusDot status={s} live /></Tile>)}</div>;
}

/** Everyone of the organisation the viewer may see, with their status at this moment. */
export function TeamStatus({ base }: { base: string }) {
  const [failed, setFailed] = useState(false); const [at, setAt] = useState(() => Date.now()); const [status, setStatus] = useState(""); const [role, setRole] = useState(""); const [mine, setMine] = useState(false); const [rules, setRules] = useState(false);
  const { data: d, error, mutate } = useApi<Board>(BOARD, { refreshInterval: 60_000, onSuccess: () => { setAt(Date.now()); setFailed(false); }, onError: () => setFailed(true) });
  useEffect(() => { if (d) setAt(Date.now()); }, [d]);
  if (error && !d) return <Failed e={error} />;
  return (
    <div className="space-y-5">
      <PageHeader title="Team Status" subtitle="Who is here right now, taken from the pages people have open." actions={<>{d && <LiveSign at={at} failed={failed} />}{d?.mayChange && <Button variant="outline" icon={<Settings2 className="size-4" />} onClick={() => setRules(true)}>Rules</Button>}<Button icon={<Smile className="size-4" />} onClick={() => setMine(true)}>Set my status</Button></>} />
      {!d ? <><Skeleton className="h-48" /><Skeleton className="h-96" /></> : <>
        <div className="grid gap-4 xl:grid-cols-[1.35fr_1fr]">
          <Hero people={d.people} />
          <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-1">{ROLES.map(([r, label, Icon, tone]) => { const all = d.people.filter((p) => p.role === r), live = all.filter((p) => p.status !== "OFFLINE").length, on = role === r; return (
            <motion.button key={r} type="button" aria-pressed={on} whileTap={{ scale: 0.98 }} onClick={() => setRole(on ? "" : r)} className="card flex items-center gap-4 p-4 text-start transition hover:-translate-y-0.5" style={on ? { borderColor: tone, boxShadow: `0 0 0 2px color-mix(in oklab, ${tone} 45%, transparent)` } : undefined}>
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl text-white" style={{ background: `linear-gradient(135deg, ${tone}, color-mix(in oklab, ${tone} 60%, #111827))` }}><Icon className="size-5" /></span>
              <span className="min-w-0 flex-1"><span className="block text-sm font-bold">{label}</span><span className="block text-xs muted"><span className="tabular-nums">{live}</span> <span>here now</span></span></span><AnimatedNumber value={all.length} className="text-2xl font-extrabold" />
            </motion.button>); })}</div>
        </div>
        <StatusTiles people={d.people} status={status} setStatus={setStatus} />
        <Directory people={d.people} teams link={d.profiles ? (p) => `${base}/profile/${p.id}` : null} status={status} setStatus={setStatus} role={role} setRole={setRole} />
      </>}
      <StatusDialog open={mine} onClose={() => setMine(false)} />
      {rules && d && <Rules d={d} onClose={() => setRules(false)} onSaved={() => void mutate()} />}
    </div>
  );
}

function Rules({ d, onClose, onSaved }: { d: Board; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState(d.settings); const [busy, setBusy] = useState(false); const toast = useToast(); const L = d.limits;
  const bad = (k: "timeoutSeconds" | "awayMinutes") => (Number.isInteger(f[k]) && f[k] >= L[k][0] && f[k] <= L[k][1] ? undefined : `Between ${L[k][0]} and ${L[k][1]}`);
  const save = async () => { setBusy(true); try { await put("/team-status/settings", f); onSaved(); toast({ tone: "ok", text: "Rules saved" }); onClose(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); };
  return (
    <Modal open onClose={onClose} title="Rules of Team Status" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!!bad("timeoutSeconds") || !!bad("awayMinutes")} onClick={save}>Save rules</Button></>}>
      <div className="space-y-5">
        <Field label="Away after (minutes without activity)" error={bad("awayMinutes")}><Input type="number" min={L.awayMinutes[0]} max={L.awayMinutes[1]} value={f.awayMinutes || ""} onChange={(e) => setF({ ...f, awayMinutes: Number(e.target.value) })} /></Field>
        <Field label="Offline after (seconds without a sign of life)" hint="Longer forgives a weak connection, shorter notices sooner when someone has gone." error={bad("timeoutSeconds")}><Input type="number" min={L.timeoutSeconds[0]} max={L.timeoutSeconds[1]} step={10} value={f.timeoutSeconds || ""} onChange={(e) => setF({ ...f, timeoutSeconds: Number(e.target.value) })} /></Field>
        <Field label="Who sees whom" hint="Super Admins always see everyone. Nobody ever sees another organisation."><Select value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value as PresenceSettings["scope"] })}><option value="ORG">Everyone in the organisation</option><option value="TEAMS">Only their own teams, their Admins and the Super Admins</option></Select></Field>
        <p className="text-xs muted">Who may open Team Status and the profiles of colleagues is set under Roles and access.</p>
      </div>
    </Modal>
  );
}

/** Console: its own people by name, clients only as figures. */
export function ConsoleTeamStatus() {
  const [failed, setFailed] = useState(false); const [at, setAt] = useState(() => Date.now()); const [status, setStatus] = useState(""); const [mine, setMine] = useState(false); const [q, setQ] = useState("");
  const { data: d, error } = useApi<ConsoleBoard>(CONSOLE_BOARD, { refreshInterval: 30_000, onSuccess: () => { setAt(Date.now()); setFailed(false); }, onError: () => setFailed(true) });
  useEffect(() => { if (d) setAt(Date.now()); }, [d]);
  if (error && !d) return <Failed e={error} />;
  const orgs = d?.organisations.filter((o) => o.name.toLowerCase().includes(q.trim().toLowerCase())) ?? []; const sum = (r: Role) => (d?.organisations ?? []).reduce((a, o) => ({ live: a.live + (o.roles[r]?.live ?? 0), total: a.total + (o.roles[r]?.total ?? 0) }), { live: 0, total: 0 });
  return (
    <div className="space-y-6">
      <PageHeader title="Team Status" subtitle="Console Admins by name, organisations as numbers only." actions={<>{d && <LiveSign at={at} failed={failed} />}<Button icon={<Smile className="size-4" />} onClick={() => setMine(true)}>Set my status</Button></>} />
      {!d ? <Skeleton className="h-96" /> : <>
        <Hero people={d.people} /><StatusTiles people={d.people} status={status} setStatus={setStatus} />
        <Directory people={d.people} teams={false} link={(p) => `/console/profile/${p.id}`} status={status} setStatus={setStatus} role="" setRole={() => undefined} />
        <section>
          <div className="mb-3 flex flex-wrap items-center gap-3"><h2 className="text-lg font-bold">Organisations</h2>{ROLES.map(([r, label]) => { const s = sum(r); return <span key={r} className="rounded-full border px-3 py-1 text-xs"><span>{label}</span> <b className="tabular-nums">{s.live} / {s.total}</b></span>; })}<label className="ms-auto flex h-9 items-center gap-2 rounded-(--radius-sm) border px-3"><Search className="size-4 muted" /><input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search organisations" placeholder="Search organisations" className="bare w-40 bg-transparent text-sm" /></label></div>
          {!orgs.length ? <div className="card"><Empty icon={<Building2 className="size-7" />} title="No organisations found" /></div> : <div className="card overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>Organisation</th><th>Here now</th>{ROLES.map(([r, l]) => <th key={r}>{l}</th>)}</tr></thead><tbody>{orgs.map((o) => <tr key={o.id}><td className="font-semibold" data-no-translate>{o.name}</td><td><span className="inline-flex items-center gap-2 font-bold tabular-nums"><Radio className="size-4" style={{ color: o.live ? PRESENCE_COLOR.ONLINE : PRESENCE_COLOR.OFFLINE }} />{o.live} / {o.total}</span></td>{ROLES.map(([r]) => <td key={r} className="tabular-nums">{o.roles[r]?.live ?? 0} / {o.roles[r]?.total ?? 0}</td>)}</tr>)}</tbody></table></div>}
        </section>
      </>}
      <StatusDialog open={mine} onClose={() => setMine(false)} />
    </div>
  );
}
