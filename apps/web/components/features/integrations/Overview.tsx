"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Mail, PlugZap, RefreshCw, ScrollText, Settings2, ShieldCheck, Unplug } from "lucide-react";
import { AnimatedNumber, Button, Empty, Item, Modal, PageHeader, Skeleton, Stagger, errorText, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { cx, timeAgo } from "@/lib/format";
import { useAction } from "@/components/features/hub/shared";
import type { Integration } from "@/components/features/Integrations";
import { ConnectFlow } from "./ConnectFlow";
import { AppName, AppWordmark, glowOf } from "@/components/brand/AppBrand";
import { sampApp } from "@/lib/apps";
import { ABOUT, AppFamily, AppLogo, Explain, FlowBoard, HUB, Metric, OnTop, StateBadge, hrefOf, useOverview, type Card, type OverviewData } from "./kit";

interface SyncResult { created?: number; updated?: number; waiting?: number; failed?: number }
/** The buttons every application has. All of them do real work and say how it went. */
export function useConnection(card: Card | undefined, changed: () => void) {
  const toast = useToast(), { busy, run } = useAction(), key = card?.key ?? "", name = card?.name ?? "";
  const test = () => run("test", async () => { const r = await post<Integration>(`/integrations/${key}/test`); toast(r.status === "CONNECTED" ? { tone: "ok", text: `${name} answered. The connection works.` } : { tone: "bad", text: r.lastError ?? `${name} did not answer the test` }); changed(); });
  const sync = () => run("sync", async () => {
    if (key === "sampforce") { const r = await post<SyncResult>("/integrations/sampforce/sync"); toast({ tone: r.failed ? "bad" : "ok", text: `Synchronized: ${r.created ?? 0} new, ${r.updated ?? 0} updated, ${r.waiting ?? 0} waiting, ${r.failed ?? 0} failed` }); }
    else if (key === "samptrek") { await post("/desk/projects/sync"); toast({ tone: "ok", text: "The projects were read from SampTrek" }); }
    else { await post("/integrations/sampconnect/sync-users"); toast({ tone: "ok", text: "Your people were sent to SampConnect" }); }
    changed();
  });
  const disconnect = () => run("off", async () => { await post(`/integrations/${key}/disconnect`); changed(); }, "Disconnected. Everything you received stays.");
  return { busy, test, sync, disconnect };
}

export function ConnectButton({ provider, label = "Connect Application", variant = "primary", size = "sm", onChanged }: { provider: string; label?: string; variant?: "primary" | "soft"; size?: "sm" | "md"; onChanged: () => void }) {
  const [open, setOpen] = useState(false), { data: i, mutate } = useApi<Integration>(open ? `/integrations/${provider}` : null);
  return <><Button size={size} variant={variant} icon={<PlugZap className="size-4" />} loading={open && !i} onClick={() => setOpen(true)}>{label}</Button>{i && <OnTop><ConnectFlow i={i} open={open} onClose={() => setOpen(false)} onChanged={() => { void mutate(); onChanged(); }} /></OnTop>}</>;
}
export function DisconnectButton({ c, a, size = "sm" }: { c: Card; a: ReturnType<typeof useConnection>; size?: "sm" | "md" }) {
  const [ask, setAsk] = useState(false);
  return <><Button size={size} variant="ghost" icon={<Unplug className="size-4" />} onClick={() => setAsk(true)}>Disconnect</Button>
    <OnTop><Modal open={ask} onClose={() => setAsk(false)} title={`Disconnect ${c.name}?`} footer={<><Button variant="soft" onClick={() => setAsk(false)}>Cancel</Button><Button variant="danger" loading={a.busy === "off"} onClick={async () => { if (await a.disconnect()) setAsk(false); }}>Disconnect</Button></>}><p className="text-sm">The stored key and the signing secret are deleted and nothing more is exchanged. Clients, bids, projects and logs stay in SampBidx.</p></Modal></OnTop></>;
}

function AppCard({ c, changed, full }: { c: Card; changed: () => void; full?: boolean }) {
  const a = useConnection(c, changed), app = c.kind === "app", on = ["CONNECTED", "SYNCED", "SYNCING", "ATTENTION"].includes(c.state), brand = sampApp(c.key);
  return (
    <article className={cx("card ih-card flex h-full flex-col p-5", brand && "app-stage")} style={brand ? glowOf(brand) : undefined} data-app={c.key} data-state={c.state}>
      {brand ? <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2"><h2 className="min-w-0"><Link href={hrefOf(c.key)} className="block"><AppWordmark app={brand} height={full ? 66 : 58} /></Link></h2><StateBadge state={c.state} /></div>
        : <div className="flex items-start gap-3"><AppLogo app={c.key} size={52} /><div className="min-w-0 flex-1"><h2 className="font-bold leading-tight"><Link href={hrefOf(c.key)} className="hover:underline">{c.name}</Link></h2><div className="mt-1.5"><StateBadge state={c.state} /></div></div></div>}
      {!full && <p className="mt-3 text-sm muted">{ABOUT[c.key].purpose}</p>}
      {full && <div className="mt-4 border-t pt-4"><Explain app={c.key} /></div>}
      {c.sandbox && on && <p className="mt-2 text-xs font-semibold text-(--warn)">This is a test environment, not the live data.</p>}
      {c.lastError && !on && c.state !== "NOT_CONNECTED" && c.state !== "DISCONNECTED" && <p className="mt-3 break-words rounded-(--radius-sm) bg-(--surface-2) p-2.5 text-xs" data-no-translate>{c.lastError}</p>}
      <div className="mt-4 grid grid-cols-2 gap-2 min-[400px]:grid-cols-4 rounded-(--radius-sm) bg-(--surface-2) p-3"><Metric label="Received" value={c.received} /><Metric label="Transferred" value={c.synced} /><Metric label="Waiting" value={c.pending} tone={c.pending ? "warn" : undefined} /><Metric label="Failed" value={c.failed} tone={c.failed ? "bad" : undefined} /></div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs muted"><span><span>Last success:</span> {c.lastSuccessAt ? timeAgo(c.lastSuccessAt) : <span>never</span>}</span>{c.lastFailureAt && <span><span>Last failure:</span> {timeAgo(c.lastFailureAt)}</span>}</div>
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
        {app && c.canConfigure && !on && <ConnectButton provider={c.key} label={c.configured && c.state !== "DISCONNECTED" ? "Connect again" : "Connect Application"} onChanged={changed} />}
        {!app && c.canConfigure && !c.configured && <Link href={hrefOf(c.key)}><Button size="sm" icon={<PlugZap className="size-4" />}>{c.key === "api" ? "Create a key" : "Connect the form"}</Button></Link>}
        {app && on && c.canSync && <Button size="sm" loading={a.busy === "sync" || c.state === "SYNCING"} icon={<RefreshCw className="size-4" />} onClick={a.sync}>Sync now</Button>}
        {app && c.configured && c.canConfigure && c.state !== "DISCONNECTED" && <Button size="sm" variant="soft" loading={a.busy === "test"} icon={<ShieldCheck className="size-4" />} onClick={a.test}>Test</Button>}
        {(c.configured || !c.canConfigure) && <Link href={hrefOf(c.key)}><Button size="sm" variant="soft" icon={<Settings2 className="size-4" />}>{c.canConfigure ? "Configure" : "Open"}</Button></Link>}
        <Link href={`${HUB}/logs?app=${c.key}`}><Button size="sm" variant="ghost" icon={<ScrollText className="size-4" />}>Logs</Button></Link>
        {app && c.configured && c.canConfigure && !c.prepared && c.state !== "DISCONNECTED" && <DisconnectButton c={c} a={a} />}
      </div>
    </article>
  );
}

function useCards() { const r = useOverview(); return { ...r, changed: () => void r.mutate() }; }
function Loading() { return <div className="space-y-5"><Skeleton className="h-80" /><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[1, 2, 3].map((k) => <Skeleton key={k} className="h-64" />)}</div></div>; }

function Summary({ t }: { t: OverviewData["totals"] }) {
  const list: [string, number, string?][] = [["Connected", t.connected, "ok"], ["Awaiting connection", t.awaiting], ["Need attention", t.errors, t.errors ? "bad" : undefined], ["Records received", t.received], ["Transferred", t.synced], ["Waiting", t.pending, t.pending ? "warn" : undefined], ["Failed", t.failed, t.failed ? "bad" : undefined]];
  return (
    <div className="card grid grid-cols-2 gap-px overflow-hidden bg-(--border)! p-0! sm:grid-cols-4">
      {list.map(([l, n, tone]) => <div key={l} className="bg-(--surface-solid) p-4"><div className="text-2xl font-extrabold" style={{ color: tone ? `var(--${tone})` : undefined }}><AnimatedNumber value={n} /></div><div className="text-xs muted">{l}</div></div>)}
      <div className="bg-(--surface-solid) p-4"><div className="text-lg font-extrabold leading-8">{t.lastSuccessAt ? timeAgo(t.lastSuccessAt) : "—"}</div><div className="text-xs muted">Last synchronization</div></div>
    </div>
  );
}

export function IntegrationOverview() {
  const { data, error, changed } = useCards();
  return (
    <div className="space-y-6">
      <PageHeader title="Integrations & Connected Applications" subtitle="See what is connected, what arrives and what needs you. Connected always means that a real test passed." />
      {error ? <Empty title="The overview could not be loaded" text={errorText(error)} /> : !data ? <Loading /> : !data.cards.length ? <div className="card"><Empty icon={<PlugZap className="size-6" />} title="No applications available" text="Your organisation has not been given an application yet." /></div> : <>
        <FlowBoard cards={data.cards} />
        <Summary t={data.totals} />
        <Stagger className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{data.cards.map((c) => <Item key={c.key} className="h-full"><AppCard c={c} changed={changed} /></Item>)}</Stagger>
        <AppFamily cards={data.cards} />
        <DataOwners />
      </>}
    </div>
  );
}

export function ConnectedApplications() {
  const { data, error, changed } = useCards(), { data: me } = useMe(), [show, setShow] = useState<"all" | "on" | "off">("all");
  const on = (c: Card) => ["CONNECTED", "SYNCED", "SYNCING", "ATTENTION"].includes(c.state), list = data?.cards.filter((c) => show === "all" || on(c) === (show === "on"));
  return (
    <div className="space-y-6">
      <PageHeader title="Connected Applications" subtitle="What each application does, which data it exchanges and how to connect it." actions={<div role="tablist" className="inline-flex max-w-full flex-wrap rounded-(--radius-sm) border bg-(--surface-2) p-1">{([["all", "All"], ["on", "Connected"], ["off", "Not connected"]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={show === k} onClick={() => setShow(k)} className={cx("rounded-[calc(var(--radius-sm)-4px)] px-3 py-1.5 text-sm font-semibold", show === k ? "bg-(--surface-solid) shadow-sm" : "muted")}>{l}</button>)}</div>} />
      {error ? <Empty title="The applications could not be loaded" text={errorText(error)} /> : !list ? <Loading /> : list.length ? <Stagger className="grid gap-4 lg:grid-cols-2">{list.map((c) => <Item key={c.key} className="h-full"><AppCard c={c} changed={changed} full /></Item>)}</Stagger> : <div className="card"><Empty icon={<PlugZap className="size-6" />} title="Nothing here" text="Choose another filter." /></div>}
      {data && canUse(me, "smtp") && <Link href={`/app/email/${me?.level === "super" ? "connections" : "settings"}`} className="card ih-card flex flex-wrap items-center gap-4 p-5"><span className="ih-logo size-12 rounded-2xl"><Mail className="size-5" /></span><span className="min-w-0 flex-1 basis-52"><b className="block">Email server</b><span className="text-sm muted">Your own mail server for quotations, follow-ups and notifications. It has its own pages under Messages.</span></span><ArrowRight className="size-5 muted" /></Link>}
    </div>
  );
}

interface Owner { data: string; owner: string; direction: string; edit: string; conflict: string; lastSyncAt: string | null }
/** Who owns which data. One owner each, so two applications never overwrite each other. */
export function DataOwners() {
  const { data } = useApi<Owner[]>("/integration-hub/ownership");
  if (!data?.length) return null;
  return (
    <details className="card group overflow-hidden">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-5"><span><b className="block">Who owns which data</b><span className="text-sm muted">One application owns each kind of data, so nothing is overwritten by accident.</span></span><ArrowRight className="size-5 shrink-0 transition-transform group-open:rotate-90" /></summary>
      <div className="overflow-x-auto border-t"><table className="tbl text-sm"><thead><tr>{["Data", "Owner", "Direction", "Who may edit", "If both differ", "Last synchronization"].map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{data.map((o) => <tr key={o.data}><td className="min-w-44 font-semibold">{o.data}</td><td className="whitespace-nowrap"><AppName name={o.owner} /></td><td className="min-w-48">{o.direction}</td><td className="min-w-40">{o.edit}</td><td className="min-w-56">{o.conflict}</td><td className="whitespace-nowrap">{o.lastSyncAt ? timeAgo(o.lastSyncAt) : "—"}</td></tr>)}</tbody></table></div>
    </details>
  );
}
