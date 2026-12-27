"use client";
import Link from "next/link";
import { useState } from "react";
import { Ban, BellRing, ExternalLink, FolderKanban, MessagesSquare, RefreshCw, Send, ShieldCheck, TriangleAlert } from "lucide-react";
import { isLive } from "@sampbidx/core";
import { Badge, Button, Empty, Skeleton, Tabs, Toggle, errorText } from "@/components/ui";
import { post, put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { fmtDateTime, timeAgo } from "@/lib/format";
import { Actions, Config, Prepared, type Integration } from "@/components/features/Integrations";
import { Pager, useAction, type Paged } from "@/components/features/hub/shared";
import { ConnectButton, DisconnectButton, useConnection } from "./Overview";
import { AppLogo, Explain, Head, Metric, StateBadge, Tags, ABOUT, useOverview, type AppKey, type Card } from "./kit";
import { AppWordmark, AppMark, glowOf } from "@/components/brand/AppBrand";
import { sampApp } from "@/lib/apps";
import { SampForceMapping } from "./Mapping";
import { IncomingRequests } from "./Requests";
import { LogTable } from "./Logs";

/** One application: its state and buttons on top, then only the tabs that person can use. */
export function ApplicationPage({ provider }: { provider: "sampforce" | "samptrek" | "sampconnect" }) {
  const { data: all, mutate: again } = useOverview(), { data: i, error, mutate } = useApi<Integration & { prepared?: boolean }>(`/integrations/${provider}`), c = all?.cards.find((x) => x.key === provider);
  const [tab, setTab] = useState(""), changed = () => { void again(); void mutate(); };
  if (error) return <Empty icon={<Ban className="size-6" />} title="Application not available" text="It has not been given to you." />;
  if (!i || !c) return <div className="space-y-4"><Skeleton className="h-44" /><Skeleton className="h-72" /></div>;
  const act = i.access === "edit" || i.access === "full", conf = i.canConfigure && !i.prepared;
  const tabs = [
    ...(provider === "sampforce" ? [["requests", "Incoming requests"]] : provider === "samptrek" ? [["handover", "Won bids"]] : [["chat", "Conversations"]]),
    ["about", "How it works"], ...(provider === "sampforce" && conf ? [["mapping", "Field mapping"]] : []), ...(provider === "sampforce" && act ? [["send", "Synchronize and send"]] : []),
    ...(conf ? [["events", "Messages received"], ["settings", "Settings"]] : []), ["logs", "History"],
  ].map(([key, label]) => ({ key, label })), at = tabs.some((t) => t.key === tab) ? tab : tabs[0].key;
  return (
    <div className="space-y-5">
      <Banner c={c} prepared={i.prepared} changed={changed} />
      <Tabs tabs={tabs} value={at} onChange={setTab} />
      {at === "requests" && <IncomingRequests />}
      {at === "handover" && <Handover />}
      {at === "chat" && (isLive(c.state) ? <div className="space-y-4"><div className="card flex flex-wrap items-center gap-3 p-5 text-sm"><MessagesSquare className="size-5 text-(--accent)" /><p className="min-w-0 flex-1 basis-60">Chats open from a bid, a client or a person. Messages stay in SampConnect, SampBidx only shows that there is something new.</p>{i.config?.baseUrl && <a href={i.config.baseUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-2 rounded-(--radius-sm) border px-3 font-semibold hover:border-(--accent)"><ExternalLink className="size-4" /><span>Open in SampConnect</span></a>}</div>{act && <Actions i={i} base="/app" reload={changed} />}</div> : <NotYet c={c} changed={changed} />)}
      {at === "about" && <About app={provider} />}
      {at === "mapping" && <div className="space-y-5"><SampForceMapping kind="rfq" /><SampForceMapping kind="client" /></div>}
      {at === "send" && (isLive(c.state) ? <Actions i={i} base="/app" reload={changed} /> : <NotYet c={c} changed={changed} />)}
      {at === "events" && <Events provider={provider} />}
      {at === "settings" && (i.prepared ? <Prepared i={i} reload={changed} /> : <Config i={i} reload={changed} />)}
      {at === "logs" && <LogTable app={provider} />}
    </div>
  );
}
function NotYet({ c, changed }: { c: Card; changed: () => void }) {
  return <div className="card"><Empty icon={<AppLogo app={c.key} size={44} />} title={`${c.name} is not connected`} text={c.canConfigure ? "Connect it first. It takes the address and a key." : "Your Super Admin connects it."} action={c.canConfigure ? <ConnectButton provider={c.key} onChanged={changed} /> : undefined} /></div>;
}

function Banner({ c, prepared, changed }: { c: Card; prepared?: boolean; changed: () => void }) {
  const a = useConnection(c, changed), on = isLive(c.state), broken = ["ERROR", "EXPIRED"].includes(c.state), brand = sampApp(c.key)!;
  return (
    <section className="card app-stage" style={glowOf(brand)} data-app={c.key} data-state={c.state}>
      <div className="flex flex-wrap items-center gap-4 p-5">
        <div className="min-w-0 flex-1 basis-60"><h1 className="flex flex-wrap items-center gap-x-4 gap-y-2 text-2xl"><AppWordmark app={brand} height={88} /><StateBadge state={c.state} /></h1><p className="mt-1 text-sm muted">{ABOUT[c.key].purpose}</p>{on && c.organisation && <p className="mt-1 text-xs muted"><span>Organisation there:</span> <b data-no-translate>{c.organisation}</b>{c.sandbox && <> · <span className="font-semibold text-(--warn)">test environment</span></>}</p>}</div>
        <div className="flex flex-wrap gap-2">
          {c.canConfigure && !prepared && !on && <ConnectButton provider={c.key} size="md" label={broken || c.state === "READY_TO_TEST" ? "Connect again" : "Connect Application"} onChanged={changed} />}
          {on && c.canSync && <Button loading={a.busy === "sync" || c.state === "SYNCING"} icon={<RefreshCw className="size-4" />} onClick={a.sync}>Sync now</Button>}
          {c.configured && c.canConfigure && c.state !== "DISCONNECTED" && <Button variant="soft" loading={a.busy === "test"} icon={<ShieldCheck className="size-4" />} onClick={a.test}>Test connection</Button>}
          {c.configured && c.canConfigure && !prepared && c.state !== "DISCONNECTED" && <DisconnectButton c={c} a={a} size="md" />}
        </div>
      </div>
      {broken && <p className="flex items-start gap-2 border-t bg-(--surface-2) px-5 py-3 text-sm" role="alert"><TriangleAlert className="mt-0.5 size-4 shrink-0 text-(--bad)" /><span><b>{c.state === "EXPIRED" ? "The key is no longer accepted." : "The connection does not work at the moment."}</b> {c.lastSuccessAt && <span>What you see was last synchronized {timeAgo(c.lastSuccessAt)}.</span>} {c.lastError && <span className="break-words muted" data-no-translate>{c.lastError}</span>}</span></p>}
      <div className="grid grid-cols-2 gap-4 border-t px-5 py-4 sm:grid-cols-3 lg:grid-cols-6"><Metric label="Received" value={c.received} /><Metric label="Transferred" value={c.synced} /><Metric label="Waiting" value={c.pending} tone={c.pending ? "warn" : undefined} /><Metric label="Failed" value={c.failed} tone={c.failed ? "bad" : undefined} /><Metric label="Last success" value={<span className="text-sm">{c.lastSuccessAt ? timeAgo(c.lastSuccessAt) : "—"}</span>} /><Metric label="Last failure" value={<span className="text-sm">{c.lastFailureAt ? timeAgo(c.lastFailureAt) : "—"}</span>} /></div>
    </section>
  );
}
function About({ app }: { app: AppKey }) {
  const a = ABOUT[app];
  return <section className="card space-y-5 p-5"><Explain app={app} /><div className="grid gap-4 border-t pt-5 text-sm sm:grid-cols-2"><div><p className="mb-2 font-bold">Arrives in SampBidx</p><Tags list={a.inbound} /></div>{a.outbound.length > 0 && <div><p className="mb-2 font-bold">Goes out</p><Tags list={a.outbound} /></div>}</div></section>;
}

interface Events { events: { event: string; label: string; on: boolean; count: number; lastAt: string | null }[] }
function Events({ provider }: { provider: string }) {
  const url = `/integration-hub/connection/${provider}`, { data, mutate } = useApi<Events>(url), { busy, run } = useAction();
  if (!data) return <Skeleton className="h-52" />;
  const flip = (event: string) => run(event, async () => { await mutate(await put<Events>(`${url}/events`, { off: data.events.filter((e) => (e.event === event ? e.on : !e.on)).map((e) => e.event) }), { revalidate: false }); }, "Saved");
  return (
    <section className="card overflow-hidden"><div className="p-5"><Head icon={<BellRing className="size-5" />} title="Messages received" text="The application sends a signed message for each change. Switch off the ones you do not want." /></div>
      <ul className="divide-y border-t">{data.events.map((e) => <li key={e.event} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm"><div className="min-w-0 flex-1 basis-52"><b className="block">{e.label}</b><code className="text-xs muted">{e.event}</code></div><span className="text-xs muted">{e.count ? <><span className="tabular-nums">{e.count}</span> <span>received</span> · {timeAgo(e.lastAt)}</> : "Nothing received yet"}</span><Toggle checked={e.on} disabled={busy === e.event} label={e.label} onChange={() => flip(e.event)} /></li>)}</ul></section>
  );
}

interface Won { id: string; ref: string; title: string; client: string; approved: boolean; requestId: string | null; state: "TRANSFERRED" | "SENDING" | "FAILED" | "RELEASED" | "WAITING"; projectId: string | null; url: string | null; pushedAt: string | null; error: string | null; nextTryAt: string | null; attempts: number; releasedBy: string | null; releasedAt: string | null }
const STEP: Record<Won["state"], [string, "ok" | "info" | "bad" | "warn" | "neutral"]> = { TRANSFERRED: ["Project created", "ok"], SENDING: ["Being sent", "info"], FAILED: ["Transfer failed", "bad"], RELEASED: ["Released, waiting for the connection", "info"], WAITING: ["Waiting for a release", "warn"] };
/** Won bids and their projects. The bid keeps its number, the request keeps its own, and both point to the project. */
function Handover() {
  const [page, setPage] = useState(1), { data, error, mutate } = useApi<Paged<Won> & { automatic: boolean; needsRelease: boolean; ready: boolean; canTransfer: boolean }>(`/integration-hub/handover?page=${page}`, { refreshInterval: 30_000 }), { busy, run } = useAction();
  const send = (b: Won) => run(b.id, async () => { try { await post(`/integrations/samptrek/push/${b.id}`); } finally { await mutate(); } }, `${b.ref} is a project in SampTrek now`);
  if (error) return <Empty title="The won bids could not be loaded" text={errorText(error)} />;
  if (!data) return <Skeleton className="h-64" />;
  return (
    <section className="card overflow-hidden">
      <div className="p-5"><Head icon={<AppMark app="samptrek" size={34} />} title="Won bids for SampTrek" text={data.needsRelease ? "Each bid waits until a Super Admin or an Admin releases it." : data.automatic ? "Approved bids are sent as soon as they are won. Won bids without an approval wait for you." : "Won bids are sent when somebody presses Transfer."} actions={<Link href="/app/dashboards/projects" className="inline-flex h-8 items-center gap-2 rounded-(--radius-sm) border px-3 text-xs font-semibold hover:border-(--accent)">Open the PM Dashboard</Link>} /></div>
      {!data.items.length ? <Empty icon={<FolderKanban className="size-6" />} title="No won bids yet" text="A bid appears here as soon as it is won." /> : <ul className="divide-y border-t">{data.items.map((b) => (
        <li key={b.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3.5 text-sm" data-won={b.ref}>
          <div className="min-w-0 flex-1 basis-56"><Link href={`/app/bids/${b.id}`} className="font-bold hover:underline" data-no-translate>{b.ref} · {b.title}</Link><div className="text-xs muted"><span data-no-translate>{b.client}</span>{b.requestId && <> · <span>SampForce request</span> <span data-no-translate>{b.requestId}</span></>}</div>{b.error && <div className="mt-1 text-xs text-(--bad)"><span data-no-translate>{b.error}</span>{b.nextTryAt && <> · <span>next try</span> {fmtDateTime(b.nextTryAt)}</>}</div>}</div>
          {!b.approved && <Badge tone="warn">Not approved</Badge>}
          <Badge tone={STEP[b.state][1]}>{STEP[b.state][0]}</Badge>
          {b.projectId && <span className="text-xs"><span className="block muted">Project in SampTrek</span><b data-no-translate>{b.projectId}</b></span>}
          {b.url && <a href={b.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-xs font-semibold underline"><ExternalLink className="size-3.5" /><span>View in SampTrek</span></a>}
          {data.canTransfer && !["TRANSFERRED", "SENDING"].includes(b.state) && <Button size="sm" loading={busy === b.id} disabled={!data.ready} title={data.ready ? undefined : "SampTrek is not connected"} icon={<Send className="size-3.5" />} onClick={() => send(b)}>{b.state === "FAILED" ? "Try again" : "Transfer"}</Button>}
        </li>))}</ul>}
      {data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} onPage={setPage} />}
    </section>
  );
}
