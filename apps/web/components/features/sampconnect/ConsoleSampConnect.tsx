"use client";
import { AppMark } from "@/components/brand/AppBrand";
import { useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, MessagesSquare, PlugZap, RotateCcw, Search } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Skeleton, Toggle, errorText, useToast } from "@/components/ui";
import { useChatTab } from "@/components/features/SampConnect";
import { post, put } from "@/lib/api";
import { fmtDateTime, timeAgo } from "@/lib/format";
import { useApi } from "@/lib/hooks";

type State = "READY" | "MANUAL" | "PENDING" | "CONFIRM" | "FAILED" | "OFF";
interface Client { id: string; name: string; closed: boolean; given: boolean; state: State; error: string | null; nextTryAt: string | null; accounts: number; failed: number }
interface Overview {
  url: string | null; hasKey: boolean; enabled: boolean; status: "NOT_CONFIGURED" | "CONNECTED" | "ERROR"; webOrigin: string | null; warning: string | null; lastError: string | null; lastTestedAt: string | null; ourOrigin: string | null;
  counts: { clients: { ready: number; waiting: number; failed: number; off: number }; accounts: { ready: number; failed: number; off: number } };
  clients: Client[]; errors: { id: string; at: string; client: string | null; message: string }[];
}
const PATH = "/console/sampconnect";
const STATE: Record<State, { text: string; tone: "ok" | "bad" | "neutral" | "warn" }> = {
  READY: { text: "Ready", tone: "ok" }, MANUAL: { text: "Own connection", tone: "ok" }, PENDING: { text: "Waiting", tone: "neutral" }, CONFIRM: { text: "Same company?", tone: "warn" }, FAILED: { text: "Failed", tone: "bad" }, OFF: { text: "Off", tone: "neutral" },
};

/** Console > Feature & Integration Permissions > SampConnect: connected once for the whole platform. Counts and errors only, never messages. */
export function ConsoleSampConnect() {
  const toast = useToast();
  const { data: o, mutate, error } = useApi<Overview>(PATH, { refreshInterval: 15_000 });
  const { go, busy: opening } = useChatTab();
  const [busy, setBusy] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [key, setKey] = useState("");
  const [q, setQ] = useState("");
  const run = async (k: string, fn: () => Promise<Overview>, ok: (o: Overview) => string | null) => {
    setBusy(k);
    try { const next = await fn(); await mutate(next, { revalidate: false }); const text = ok(next); if (text) toast({ tone: "ok", text }); return true; }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); return false; } finally { setBusy(null); }
  };
  if (error && !o) return <Empty icon={<AlertTriangle className="size-6" />} title="SampConnect settings are not available" text={errorText(error)} />;
  if (!o) return <Skeleton className="h-64" />;
  const address = url ?? o.url ?? "";
  const changed = address !== (o.url ?? "") || !!key;
  const save = async () => {
    const ok = await run("save", () => (changed ? put<Overview>(PATH, { ...(address !== o.url ? { url: address } : {}), ...(key ? { key } : {}) }) : post<Overview>(`${PATH}/test`)), (n) => (n.status === "CONNECTED" ? "SampConnect is connected" : null));
    if (ok) { setKey(""); setUrl(null); }
  };
  const clients = o.clients.filter((c) => c.name.toLowerCase().includes(q.trim().toLowerCase()));
  const c = o.counts;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <section className="card space-y-4 p-5" aria-label="Connection">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="flex flex-1 items-center gap-3 font-semibold"><AppMark app="sampconnect" size={44} tile /><span className="text-lg font-extrabold" data-no-translate>SampConnect</span></h3>
            {o.status === "CONNECTED" ? <Badge tone="ok">Connected</Badge> : o.status === "ERROR" ? <Badge tone="bad">Connection error</Badge> : <Badge>Not connected</Badge>}
          </div>
          <p className="text-sm text-[var(--muted)]">Connected once for all clients. Organisations and accounts are then made automatically, usually within a minute.</p>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Address" hint="For example https://connect.example.com/api"><Input value={address} placeholder="https://" onChange={(e) => setUrl(e.target.value)} /></Field>
            <Field label="Partner key" hint={o.hasKey ? "Stored encrypted. Leave blank to keep it." : "SampConnect Console, Partner links, SampBidx link. It starts with pk_sampbidx_"}><Input type="password" autoComplete="off" value={key} placeholder={o.hasKey ? "••••••••" : ""} onChange={(e) => setKey(e.target.value)} /></Field>
          </div>
          {o.status === "ERROR" && o.lastError && <Note tone="bad">{o.lastError}</Note>}
          {o.status === "CONNECTED" && o.warning && <Note tone="warn">{o.warning}</Note>}
          {o.status === "CONNECTED" && !o.warning && <Note tone="ok">SampConnect answers and may open inside SampBidX.</Note>}
          <div className="flex flex-wrap items-center gap-3 border-t border-[var(--line)] pt-4">
            <Button icon={<PlugZap className="size-4" />} loading={busy === "save"} disabled={!address || (!o.hasKey && !key)} onClick={save}>Save and test</Button>
            <span className="text-xs text-[var(--muted)]">{o.lastTestedAt ? `Tested ${timeAgo(o.lastTestedAt)}` : "Never tested"}</span>
          </div>
        </section>
        <section className="card space-y-4 p-5" aria-label="Overview">
          <div className="flex items-center justify-between gap-4">
            <div><div className="font-semibold">On for all clients</div><div className="text-xs text-[var(--muted)]">Off hides SampConnect everywhere in SampBidX. Nothing is deleted.</div></div>
            <Toggle checked={o.enabled} disabled={!!busy} label="SampConnect for all clients" onChange={(v) => run("all", () => put(PATH, { enabled: v }), () => (v ? "SampConnect is on for all clients" : "SampConnect is off for all clients"))} />
          </div>
          <Counts title="Clients" items={[["Ready", c.clients.ready], ["Waiting", c.clients.waiting], ["Failed", c.clients.failed], ["Off", c.clients.off]]} />
          <Counts title="Accounts" items={[["Ready", c.accounts.ready], ["Failed", c.accounts.failed], ["Off", c.accounts.off]]} />
        </section>
      </div>

      <section className="card overflow-hidden" aria-label="Clients">
        <div className="flex items-center gap-2 border-b border-[var(--line)] px-4 py-3"><Search className="size-4 text-[var(--muted)]" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search clients" aria-label="Search clients" className="min-w-0 flex-1 bg-transparent text-sm outline-none" /></div>
        {!clients.length ? <Empty title="No clients" /> : (
          <ul className="divide-y divide-[var(--line)]">
            {clients.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <div className="min-w-48 flex-1">
                  <div className="font-medium" data-no-translate>{x.name}</div>
                  <div className="text-xs text-[var(--muted)]"><span>{x.accounts} {x.accounts === 1 ? "account" : "accounts"}</span>{x.failed > 0 && <span className="text-(--bad)"> · {x.failed} failed</span>}</div>
                  {x.error && x.state !== "OFF" && <div className="mt-1 text-xs text-(--bad)">{x.error}</div>}
                </div>
                <Badge tone={STATE[x.state].tone}>{STATE[x.state].text}</Badge>
                {(x.state === "FAILED" || x.state === "CONFIRM" || x.failed > 0) && <Button size="sm" variant="outline" icon={<RotateCcw className="size-3.5" />} loading={busy === `r${x.id}`} onClick={() => run(`r${x.id}`, () => post(`${PATH}/${x.id}/retry`), () => null)}>Retry</Button>}
                {x.state !== "MANUAL" && <Button size="sm" variant="soft" icon={<MessagesSquare className="size-3.5" />} aria-label={`Chat with ${x.name}`} disabled={x.state === "OFF" || !o.enabled || o.status === "NOT_CONFIGURED" || (!!opening && opening !== x.id)} loading={opening === x.id} onClick={() => void go(x.id, `${PATH}/${x.id}/chat`, {})}>Chat</Button>}
                <Toggle checked={x.given} disabled={!!busy || x.closed} label={`SampConnect for ${x.name}`} onChange={(v) => run(`g${x.id}`, () => put(`${PATH}/${x.id}`, { given: v }), () => (v ? "SampConnect given to this client" : "SampConnect taken away from this client"))} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card p-5" aria-label="Latest errors">
        <h3 className="mb-3 font-semibold">Latest errors</h3>
        {!o.errors.length ? <p className="flex items-center gap-2 text-sm text-[var(--muted)]"><CheckCircle2 className="size-4 text-(--ok)" />No errors</p> : (
          <ul className="scroll-thin max-h-80 space-y-2 overflow-y-auto text-sm">
            {o.errors.map((e) => <li key={e.id} className="grid gap-x-4 sm:grid-cols-[150px_180px_1fr]"><span className="text-xs text-[var(--muted)]">{fmtDateTime(e.at)}</span><span className="truncate font-medium" data-no-translate>{e.client}</span><span>{e.message}</span></li>)}
          </ul>
        )}
        <p className="mt-4 text-xs text-[var(--muted)]">The Console sees counts and errors, never messages. In a chat with a client you are a guest and see only your own conversations.</p>
      </section>
    </div>
  );
}

function Note({ tone, children }: { tone: "ok" | "warn" | "bad"; children: ReactNode }) {
  return <p role="status" className="flex items-start gap-2 rounded-lg border border-[var(--line)] p-3 text-sm">{tone === "ok" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-(--ok)" /> : <AlertTriangle className={`mt-0.5 size-4 shrink-0 ${tone === "warn" ? "text-(--warn)" : "text-(--bad)"}`} />}<span>{children}</span></p>;
}
function Counts({ title, items }: { title: string; items: [string, number][] }) {
  return <div><div className="mb-2 text-xs font-medium text-[var(--muted)]">{title}</div><div className="grid grid-cols-4 gap-2">{items.map(([l, n]) => <div key={l} className="rounded-lg bg-[var(--surface-2,rgba(127,127,127,0.08))] p-2 text-center"><div className="text-lg font-bold tabular-nums">{n}</div><div className="text-xs text-[var(--muted)]">{l}</div></div>)}</div></div>;
}
