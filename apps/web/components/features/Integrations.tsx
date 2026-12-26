"use client";
import Link from "next/link";
import { useState } from "react";
import { AlertTriangle, ArrowDownToLine, ArrowUpFromLine, CheckCircle2, Copy, KeyRound, Mail, PlugZap, RefreshCw, RotateCcw, Send, ShieldCheck, Unplug, Ban, FolderKanban, Search } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, Tabs, Toggle, AnimatedNumber, errorText, useToast } from "@/components/ui";
import { SampConnectActions } from "@/components/features/SampConnect";
import { post, put } from "@/lib/api";
import { useApi, useMe, canUse } from "@/lib/hooks";
import { cx, fmtDate, fmtDateTime, fmtMoney, timeAgo } from "@/lib/format";

type Status = "CONNECTED" | "NOT_CONNECTED" | "CONFIGURATION_REQUIRED" | "CONNECTION_ERROR" | "DISABLED_BY_CONSOLE";
interface EndpointDef { key: string; method: string; path: string; label: string }
interface OptionDef { key: string; label: string; type: "boolean" | "number"; default: boolean | number; help: string }
interface Integration {
  provider: "sampforce" | "samptrek" | "sampconnect"; name: string; tagline: string; sends: string[]; receives: string[];
  status: Status; lastTestedAt: string | null; lastSyncAt: string | null; lastError: string | null; access: string; canConfigure: boolean;
  health?: { sandbox?: boolean; apiVersion?: string; organisation?: { id?: string; name?: string }; key?: { name?: string; prefix?: string }; serverTime?: string; checkedAt?: string } | null;
  config?: { baseUrl: string; authType: string; enabled: boolean; endpoints: Record<string, string>; options: Record<string, boolean | number>; hasCredentials: boolean; hasWebhookSecret: boolean } | null;
  endpointDefs?: EndpointDef[]; optionDefs?: OptionDef[]; webhookEvents?: { event: string; label: string }[]; webhookUrl?: string;
  /** SAMPCONNECT only: tested, and record channels confirmed as private */
  chatReady?: boolean;
  /** SAMPCONNECT only: the platform made this connection and looks after it */
  prepared?: boolean;
  /** The other application creates the signing secret; it is entered here */
  providerSecret?: boolean;
}
interface Log { id: string; direction: string; action: string; status: string; entityType: string | null; entityId: string | null; externalId: string | null; message: string | null; payload: unknown; retryable: boolean; retriedAt: string | null; createdAt: string }

export const STATUS_META: Record<Status, { label: string; tone: "ok" | "warn" | "bad" | "neutral"; icon: typeof CheckCircle2 }> = {
  CONNECTED: { label: "Connected", tone: "ok", icon: CheckCircle2 },
  NOT_CONNECTED: { label: "Not connected", tone: "neutral", icon: Unplug },
  CONFIGURATION_REQUIRED: { label: "Configuration required", tone: "warn", icon: AlertTriangle },
  CONNECTION_ERROR: { label: "Connection error", tone: "bad", icon: AlertTriangle },
  DISABLED_BY_CONSOLE: { label: "Disabled by Console Admin", tone: "neutral", icon: Ban },
};
export function IntegrationStatusBadge({ s }: { s: Status }) {
  const m = STATUS_META[s];
  return <Badge tone={m.tone}><m.icon className="me-1 size-3.5" />{m.label}</Badge>;
}

const ACCENT: Record<string, string> = { sampforce: "from-sky-500 to-indigo-600", samptrek: "from-emerald-500 to-teal-600", sampconnect: "from-fuchsia-500 to-purple-600" };

/** Settings > Integrations dashboard. Statuses come only from real connection tests. */
export function IntegrationsHub({ base }: { base: string }) {
  const { data: me } = useMe();
  const { data, isLoading } = useApi<Integration[]>("/integrations");
  const { data: smtp } = useApi<{ config: { status: string; host?: string; fromEmail?: string; lastTestedAt: string | null } | null }>(canUse(me, "smtp") ? "/smtp" : null);
  return (
    <div className="space-y-5">
      <PageHeader title="Integrations" subtitle="Sampledge applications and email. An integration only shows Connected after SampBidX has authenticated and tested it." />
      {isLoading && <div className="grid gap-4 md:grid-cols-2"><Skeleton className="h-48" /><Skeleton className="h-48" /></div>}
      {data && data.length === 0 && !canUse(me, "smtp") && <Empty icon={<PlugZap className="size-6" />} title="No integrations available" text="Your organisation has not been given access to any integration yet." />}
      <div className="grid gap-4 md:grid-cols-2">
        {data?.map((i) => (
          <Link key={i.provider} href={`${base}/integrations/${i.provider}`} className="card group relative overflow-hidden p-5 transition hover:-translate-y-0.5 hover:shadow-lg">
            <div className={cx("absolute inset-x-0 top-0 h-1 bg-gradient-to-r", ACCENT[i.provider])} />
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className={cx("grid size-11 place-items-center rounded-xl bg-gradient-to-br text-white shadow", ACCENT[i.provider])}><PlugZap className="size-5" /></div>
                <div><div className="font-semibold tracking-wide">{i.name}</div><div className="text-xs text-[var(--muted)]">Access: {i.access}</div></div>
              </div>
              <IntegrationStatusBadge s={i.status} />
            </div>
            <p className="mt-3 text-sm text-[var(--muted)]">{i.tagline}</p>
            <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
              <div><div className="mb-1 flex items-center gap-1 font-medium"><ArrowDownToLine className="size-3.5" />Receives</div>{i.receives.join(", ")}</div>
              <div><div className="mb-1 flex items-center gap-1 font-medium"><ArrowUpFromLine className="size-3.5" />Sends</div>{i.sends.join(", ")}</div>
            </div>
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--muted)]">
              <span>Last test: {i.lastTestedAt ? timeAgo(i.lastTestedAt) : "never"}</span>
              <span>Last sync: {i.lastSyncAt ? timeAgo(i.lastSyncAt) : "never"}</span>
            </div>
            {i.status !== "CONNECTED" && <div className="mt-3 rounded-lg bg-[var(--surface-2,rgba(0,0,0,0.04))] p-2 text-xs">{i.status === "CONNECTION_ERROR" && i.lastError ? i.lastError : "Awaiting configuration: enter the API details from the " + i.name + " team and run a connection test."}</div>}
          </Link>
        ))}
        {canUse(me, "smtp") && (
          <Link href={`${base}/email/${me?.level === "super" ? "connections" : "settings"}`} className="card group relative overflow-hidden p-5 transition hover:-translate-y-0.5 hover:shadow-lg">
            <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-amber-500 to-orange-600" />
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="grid size-11 place-items-center rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow"><Mail className="size-5" /></div>
                <div><div className="font-semibold tracking-wide">SMTP</div><div className="text-xs text-[var(--muted)]">{smtp?.config ? smtp.config.host ?? smtp.config.fromEmail ?? "Managed by your Super Admin" : "No mail server saved"}</div></div>
              </div>
              <IntegrationStatusBadge s={!smtp?.config ? "NOT_CONNECTED" : smtp.config.status === "CONNECTED" ? "CONNECTED" : smtp.config.status === "ERROR" || smtp.config.status === "AUTH_FAILED" ? "CONNECTION_ERROR" : smtp.config.status === "DISCONNECTED" ? "NOT_CONNECTED" : "CONFIGURATION_REQUIRED"} />
            </div>
            <p className="mt-3 text-sm text-[var(--muted)]">Your own mail server for quotations, follow-ups, onboarding and notification emails.</p>
            <div className="mt-4 text-xs text-[var(--muted)]">Last test: {smtp?.config?.lastTestedAt ? timeAgo(smtp.config.lastTestedAt) : "never"}</div>
          </Link>
        )}
      </div>
    </div>
  );
}

export function IntegrationDetail({ base, provider }: { base: string; provider: string }) {
  const { data: i, mutate, error } = useApi<Integration>(`/integrations/${provider}`);
  const [tab, setTab] = useState<"overview" | "config" | "actions" | "logs">("overview");
  if (error) return <Empty icon={<Ban className="size-6" />} title="Integration not available" text="It has not been given to you." />;
  if (!i) return <Skeleton className="h-64" />;
  const canAct = i.access === "edit" || i.access === "full";
  const tabs = [{ key: "overview" as const, label: "Overview" }, ...(i.canConfigure ? [{ key: "config" as const, label: "Configuration" }] : []), ...(canAct ? [{ key: "actions" as const, label: "Sync and actions" }] : []), { key: "logs" as const, label: "Logs" }];
  return (
    <div className="space-y-5">
      <PageHeader title={i.name} subtitle={i.tagline} actions={<IntegrationStatusBadge s={i.status} />} info={<Link href={`${base}/integrations`} className="text-sm underline">All integrations</Link>} />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === "overview" && <Overview i={i} />}
      {tab === "config" && i.canConfigure && (i.prepared ? <Prepared i={i} reload={mutate} /> : <Config i={i} reload={mutate} />)}
      {tab === "actions" && canAct && <Actions i={i} base={base} reload={mutate} />}
      {tab === "logs" && <Logs provider={i.provider} canRetry={canAct} />}
    </div>
  );
}

function Overview({ i }: { i: Integration }) {
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="card p-5 lg:col-span-2">
        <h3 className="font-semibold">Connection</h3>
        <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
          <dt className="text-[var(--muted)]">Status</dt><dd><IntegrationStatusBadge s={i.status} /></dd>
          <dt className="text-[var(--muted)]">Last test</dt><dd>{fmtDateTime(i.lastTestedAt)}</dd>
          <dt className="text-[var(--muted)]">Last sync</dt><dd>{fmtDateTime(i.lastSyncAt)}</dd>
          {i.config && <><dt className="text-[var(--muted)]">Base URL</dt><dd className="break-all">{i.config.baseUrl}</dd></>}
          {i.health && <>
            {i.health.sandbox !== undefined && <><dt className="text-[var(--muted)]">Environment</dt><dd>{i.health.sandbox ? <Badge tone="warn">Sandbox, test data only</Badge> : <Badge tone="ok">Live</Badge>}</dd></>}
            {i.health.organisation?.name && <><dt className="text-[var(--muted)]">Organisation in {i.name}</dt><dd>{i.health.organisation.name}</dd></>}
            {i.health.key?.prefix && <><dt className="text-[var(--muted)]">API key</dt><dd>{i.health.key.name ? `${i.health.key.name} · ` : ""}<span className="font-mono">{i.health.key.prefix}…</span></dd></>}
            {i.health.apiVersion && <><dt className="text-[var(--muted)]">API version</dt><dd>{i.health.apiVersion}</dd></>}
          </>}
          {i.lastError && <><dt className="text-[var(--muted)]">Last error</dt><dd className="text-red-500">{i.lastError}</dd></>}
        </dl>
        {i.status !== "CONNECTED" && <p className="mt-4 rounded-lg border border-dashed border-[var(--line)] p-3 text-sm">This integration is awaiting configuration. {i.canConfigure ? "Open Configuration, enter the API details provided by the " + i.name + " team, then run Test connection." : "Your Super Admin configures it."}</p>}
      </div>
      <div className="card space-y-4 p-5 text-sm">
        <div><div className="mb-1 flex items-center gap-1 font-medium"><ArrowDownToLine className="size-4" />SampBidX receives</div><ul className="list-disc ps-5 text-[var(--muted)]">{i.receives.map((x) => <li key={x}>{x}</li>)}</ul></div>
        <div><div className="mb-1 flex items-center gap-1 font-medium"><ArrowUpFromLine className="size-4" />SampBidX sends</div><ul className="list-disc ps-5 text-[var(--muted)]">{i.sends.map((x) => <li key={x}>{x}</li>)}</ul></div>
        <div className="flex items-start gap-2 rounded-lg bg-emerald-500/10 p-3 text-xs"><ShieldCheck className="size-4 shrink-0 text-emerald-600" />Credentials are encrypted at rest. Webhooks must be signed with HMAC-SHA256. Every call is logged and audited.</div>
      </div>
    </div>
  );
}

/** A connection the platform made itself: there is nothing to enter, only the choices that belong to the organisation. */
function Prepared({ i, reload }: { i: Integration; reload: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => { setBusy(key); try { await fn(); reload(); toast({ tone: "ok", text: ok }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(null); } };
  const save = (options: Record<string, boolean | number>) => run("save", () => put(`/integrations/${i.provider}`, { baseUrl: i.config?.baseUrl, authType: i.config?.authType, enabled: true, options }), "Saved");
  return (
    <div className="card max-w-3xl space-y-4 p-5">
      <h3 className="flex items-center gap-2 font-semibold"><ShieldCheck className="size-4 text-(--ok)" />Prepared by the Console</h3>
      <p className="text-sm text-[var(--muted)]">SampConnect works without any setup. Organisation, accounts and the key are looked after automatically. Under People, SampConnect access switches it off or on for a person or a team.</p>
      {i.optionDefs?.map((o) => (
        <div key={o.key} className="flex items-center justify-between gap-4 border-t border-[var(--line)] pt-4">
          <div><div className="text-sm">{o.label}</div><div className="text-xs text-[var(--muted)]">{o.help}</div></div>
          <Toggle checked={!!(i.config?.options?.[o.key] ?? o.default)} disabled={!!busy} label={o.label} onChange={(v) => save({ ...i.config?.options, [o.key]: v })} />
        </div>
      ))}
      <Button icon={<PlugZap className="size-4" />} loading={busy === "test"} onClick={() => run("test", async () => { const r = await post<Integration>(`/integrations/${i.provider}/test`); if (r.status !== "CONNECTED") throw new Error(r.lastError ?? "Test failed"); }, "Authenticated and reachable. Connected.")}>Test connection</Button>
    </div>
  );
}

function Config({ i, reload }: { i: Integration; reload: () => void }) {
  const toast = useToast();
  const c = i.config;
  const [f, setF] = useState({ baseUrl: c?.baseUrl ?? "", authType: c?.authType ?? "BEARER", enabled: c?.enabled ?? true });
  const [cred, setCred] = useState({ apiKey: "", token: "", username: "", password: "", clientId: "", clientSecret: "", scope: "" });
  const [endpoints, setEndpoints] = useState<Record<string, string>>(c?.endpoints ?? {});
  const optionsOf = (x: Integration) => Object.fromEntries((x.optionDefs ?? []).map((o) => [o.key, x.config?.options?.[o.key] ?? o.default]));
  const [options, setOptions] = useState<Record<string, boolean | number>>(() => optionsOf(i));
  const [busy, setBusy] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [given, setGiven] = useState("");
  const [confirmOff, setConfirmOff] = useState(false);
  const run = async (k: string, fn: () => Promise<unknown>, ok?: string) => { setBusy(k); try { await fn(); reload(); if (ok) toast({ tone: "ok", text: ok }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(null); } };
  const save = () => run("save", () => put(`/integrations/${i.provider}`, { ...f, credentials: Object.fromEntries(Object.entries(cred).filter(([, v]) => v)), endpoints: Object.fromEntries(Object.entries(endpoints).filter(([, v]) => v)), options }).then(() => setCred({ apiKey: "", token: "", username: "", password: "", clientId: "", clientSecret: "", scope: "" })), "Saved. Run Test connection to verify it.");
  const test = () => run("test", async () => {
    const r = await post<Integration>(`/integrations/${i.provider}/test`);
    if (i.provider === "sampconnect") setOptions(optionsOf(r)); // the test may ask to confirm private channels again
    toast(r.status === "CONNECTED" ? { tone: "ok", text: "Authenticated and reachable. Connected." } : { tone: "bad", text: r.lastError ?? "Test failed" });
  });
  const copy = (s: string) => { navigator.clipboard?.writeText(s); toast({ tone: "ok", text: "Copied" }); };
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="card space-y-4 p-5 lg:col-span-2">
        <h3 className="font-semibold">API connection</h3>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Base URL" hint={i.provider === "sampforce" ? "Your SampForce server address. Either form works: https://sampforce.example or https://sampforce.example/api/v1/sampbidx" : i.provider === "sampconnect" ? "Your SAMPCONNECT address, for example https://connect.example.com" : "HTTPS address given by the other team"} className="md:col-span-2"><Input value={f.baseUrl} placeholder="https://api.example.com" onChange={(e) => setF({ ...f, baseUrl: e.target.value })} /></Field>
          <Field label="Authentication"><Select value={f.authType} onChange={(e) => setF({ ...f, authType: e.target.value })}><option value="BEARER">Bearer token</option>{i.provider !== "sampconnect" && <><option value="API_KEY">API key (X-API-Key)</option><option value="BASIC">Basic (username and password)</option></>}{i.provider === "samptrek" && <option value="OAUTH2">OAuth 2.0 (client credentials)</option>}</Select></Field>
          <Field label="Enabled"><Toggle checked={f.enabled} onChange={(v) => setF({ ...f, enabled: v })} label={f.enabled ? "On" : "Off"} /></Field>
          {f.authType === "BEARER" && <Field label="Token" hint={c?.hasCredentials ? "Stored encrypted. Leave blank to keep it." : i.provider === "sampconnect" ? "In SAMPCONNECT: Integrations, Sampledge modules, SampBidX, Keys and test. The key starts with sk_." : undefined} className="md:col-span-2"><Input type="password" autoComplete="off" value={cred.token} onChange={(e) => setCred({ ...cred, token: e.target.value })} /></Field>}
          {f.authType === "API_KEY" && <Field label="API key" hint={c?.hasCredentials ? "Stored encrypted. Leave blank to keep it." : undefined} className="md:col-span-2"><Input type="password" autoComplete="off" value={cred.apiKey} onChange={(e) => setCred({ ...cred, apiKey: e.target.value })} /></Field>}
          {f.authType === "OAUTH2" && <>
            <Field label="Client ID" hint={c?.hasCredentials ? "Stored encrypted. Leave blank to keep it." : undefined}><Input autoComplete="off" value={cred.clientId} onChange={(e) => setCred({ ...cred, clientId: e.target.value })} /></Field>
            <Field label="Client secret" hint={c?.hasCredentials ? "Stored encrypted. Leave blank to keep it." : undefined}><Input type="password" autoComplete="off" value={cred.clientSecret} onChange={(e) => setCred({ ...cred, clientSecret: e.target.value })} /></Field>
            <Field label="Scope" hint="Optional, as given by the other team. Access tokens are renewed by themselves before they expire." className="md:col-span-2"><Input autoComplete="off" value={cred.scope} onChange={(e) => setCred({ ...cred, scope: e.target.value })} /></Field>
          </>}
          {f.authType === "BASIC" && <>
            <Field label="Username"><Input autoComplete="off" value={cred.username} onChange={(e) => setCred({ ...cred, username: e.target.value })} /></Field>
            <Field label="Password" hint={c?.hasCredentials ? "Stored encrypted. Leave blank to keep it." : undefined}><Input type="password" autoComplete="off" value={cred.password} onChange={(e) => setCred({ ...cred, password: e.target.value })} /></Field>
          </>}
        </div>
        <details className="rounded-lg border border-[var(--line)] p-3">
          <summary className="cursor-pointer text-sm font-medium">Endpoint paths ({i.endpointDefs?.length ?? 0})</summary>
          <p className="mt-2 text-xs text-[var(--muted)]">Defaults follow the SampBidX integration document. Change a path only if the {i.name} team uses a different one.</p>
          <div className="mt-3 space-y-2">
            {i.endpointDefs?.map((e) => (
              <div key={e.key} className="grid items-center gap-2 md:grid-cols-[180px_60px_1fr]">
                <span className="text-sm">{e.label}</span><Badge>{e.method}</Badge>
                <Input value={endpoints[e.key] ?? ""} placeholder={e.path} onChange={(ev) => setEndpoints({ ...endpoints, [e.key]: ev.target.value })} />
              </div>
            ))}
          </div>
        </details>
        {!!i.optionDefs?.length && (
          <div className="space-y-3">
            <h4 className="text-sm font-medium">Options</h4>
            {i.optionDefs.map((o) => (
              <div key={o.key} className="flex items-center justify-between gap-4">
                <div><div className="text-sm">{o.label}</div><div className="text-xs text-[var(--muted)]">{o.help}</div></div>
                {o.type === "boolean" ? <Toggle checked={!!options[o.key]} onChange={(v) => setOptions({ ...options, [o.key]: v })} /> : <Input type="number" className="w-28" value={String(options[o.key] ?? "")} onChange={(e) => setOptions({ ...options, [o.key]: Number(e.target.value) })} />}
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-2 border-t border-[var(--line)] pt-4">
          <Button variant="primary" loading={busy === "save"} onClick={save}>Save</Button>
          <Button icon={<PlugZap className="size-4" />} loading={busy === "test"} disabled={!c} onClick={test}>Test connection</Button>
          {c && <Button variant="danger" icon={<Unplug className="size-4" />} onClick={() => setConfirmOff(true)}>Disconnect</Button>}
        </div>
      </div>
      <div className="card space-y-4 p-5">
        <h3 className="font-semibold">Webhooks from {i.name}</h3>
        <Field label="Webhook URL" hint="Give this to the other team"><div className="flex gap-2"><Input readOnly value={i.webhookUrl ?? ""} /><Button size="sm" icon={<Copy className="size-4" />} onClick={() => copy(i.webhookUrl ?? "")} aria-label="Copy" /></div></Field>
        <div className="text-sm">Signing secret: {c?.hasWebhookSecret ? <Badge tone="ok">Set</Badge> : <Badge tone="warn">{i.providerSecret ? "Not saved" : "Not created"}</Badge>}</div>
        {i.providerSecret ? <>
          <Field label="Signing secret" hint={`Add a webhook with this address in ${i.name}. It shows the secret once: paste it here.`}><Input type="password" autoComplete="off" value={given} onChange={(e) => setGiven(e.target.value)} /></Field>
          <Button icon={<KeyRound className="size-4" />} disabled={!c || !given.trim()} loading={busy === "secret"} onClick={() => run("secret", () => put(`/integrations/${i.provider}/webhook-secret`, { secret: given }).then(() => setGiven("")), "Signing secret saved")}>Save secret</Button>
        </> : <Button icon={<KeyRound className="size-4" />} disabled={!c} loading={busy === "secret"} onClick={() => run("secret", async () => setSecret((await post<{ secret: string }>(`/integrations/${i.provider}/webhook-secret`)).secret))}>{c?.hasWebhookSecret ? "Rotate secret" : "Create secret"}</Button>}
        <div className="text-xs text-[var(--muted)]">Events accepted:<ul className="mt-1 list-disc ps-5">{i.webhookEvents?.map((e) => <li key={e.event}><code>{e.event}</code> {e.label}</li>)}</ul></div>
        {i.providerSecret ? <div className="text-xs text-[var(--muted)]">Each event must carry a valid Sampledge-Signature. Events older than 5 minutes are rejected and repeated ones are ignored. The text of a message is never stored here.</div> : <div className="text-xs text-[var(--muted)]">Headers: X-Samp-Timestamp, X-Samp-Event-Id, X-Samp-Signature (sha256 HMAC of "timestamp.body"). Requests older than 5 minutes are rejected; repeated event ids are ignored.</div>}
      </div>
      <Modal open={!!secret} onClose={() => setSecret(null)} title="Webhook signing secret" footer={<Button variant="primary" onClick={() => setSecret(null)}>I have stored it</Button>}>
        <p className="text-sm">This secret is shown only once. Share it securely with the {i.name} team.</p>
        <div className="mt-3 flex gap-2"><Input readOnly value={secret ?? ""} /><Button icon={<Copy className="size-4" />} onClick={() => copy(secret ?? "")} aria-label="Copy" /></div>
      </Modal>
      <Modal open={confirmOff} onClose={() => setConfirmOff(false)} title={`Disconnect ${i.name}?`} footer={<><Button onClick={() => setConfirmOff(false)}>Cancel</Button><Button variant="danger" loading={busy === "off"} onClick={() => run("off", () => post<Integration>(`/integrations/${i.provider}/disconnect`).then((r) => { setOptions(optionsOf(r)); setConfirmOff(false); }), "Disconnected. Stored credentials were deleted.")}>Disconnect</Button></>}>
        <p className="text-sm">Stored credentials and the webhook secret are deleted. Records already synced stay in SampBidX.</p>
      </Modal>
    </div>
  );
}

function Actions({ i, base, reload }: { i: Integration; base: string; reload: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const connected = i.status === "CONNECTED";
  const run = async (k: string, fn: () => Promise<unknown>) => { setBusy(k); try { await fn(); reload(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(null); } };
  if (!connected) return <Empty icon={<Unplug className="size-6" />} title="Not connected yet" text={`Sync and push become available after ${i.name} passes a connection test.`} />;
  if (i.provider === "sampforce") return <SampforceActions busy={busy} run={run} toast={toast} />;
  if (i.provider === "samptrek") return <SamptrekActions base={base} busy={busy} run={run} toast={toast} />;
  return <SampConnectActions chatReady={!!i.chatReady} canSync={i.canConfigure} reload={reload} />;
}

type RunFn = (k: string, fn: () => Promise<unknown>) => Promise<void>;
type ToastFn = ReturnType<typeof useToast>;

type PushResult = { externalId?: string; created?: boolean; matchedBy?: string | null; filled?: string[]; kept?: { field: string; sampforce?: unknown; sampbidx?: unknown }[]; contactsAdded?: number; replayed?: boolean; clientLinked?: boolean; rfqLinked?: boolean; quotationId?: string | null };

function PushSummary({ r }: { r: PushResult }) {
  const show = (v: unknown) => (v === null || v === undefined || v === "" ? "empty" : String(v));
  return (
    <div className="space-y-2 rounded-lg border border-[var(--line)] p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="ok">{r.created ? "Created" : "Updated"}</Badge>
        {r.externalId && <span>SAMPFORCE ID <span className="font-mono">{r.externalId}</span></span>}
        {r.matchedBy && <Badge tone="info">Matched by {human(r.matchedBy)}</Badge>}
        {r.replayed && <Badge tone="neutral">Replayed, no change</Badge>}
      </div>
      {!!r.filled?.length && <p className="text-[var(--muted)]">Filled empty fields: {r.filled.map(human).join(", ")}</p>}
      {!!r.contactsAdded && <p className="text-[var(--muted)]">Contacts added: {r.contactsAdded}</p>}
      {!!r.kept?.length && <div>
        <p className="font-medium">SAMPFORCE kept its own values for these fields</p>
        <ul className="mt-1 space-y-1 text-xs">{r.kept.map((k) => <li key={k.field}><span className="font-medium">{human(k.field)}</span>: SAMPFORCE has {show(k.sampforce)}, SampBidX sent {show(k.sampbidx)}</li>)}</ul>
      </div>}
      {r.clientLinked === false && <p className="text-amber-600">SAMPFORCE could not match the client. Send the client first, then send this again.</p>}
      {r.rfqLinked === false && <p className="text-amber-600">SAMPFORCE could not match the request, so the bid is not linked to one there.</p>}
    </div>
  );
}

function SampforceActions({ busy, run, toast }: { busy: string | null; run: RunFn; toast: ToastFn }) {
  const [what, setWhat] = useState({ clients: true, profiles: true, rfqs: true });
  const [kind, setKind] = useState<"client" | "profile" | "bid" | "document">("client");
  const [id, setId] = useState("");
  const [res, setRes] = useState<PushResult | null>(null);
  const { data: clients } = useApi<{ id: string; name: string; code: string }[]>(kind === "client" || kind === "profile" ? "/companies?kind=clients" : null);
  const { data: bids } = useApi<{ id: string; ref: string; title: string; status: string }[]>(kind === "bid" || kind === "document" ? "/bids" : null);
  const options = kind === "client" || kind === "profile" ? (clients ?? []).map((c) => ({ id: c.id, label: `${c.code} ${c.name}` })) : (bids ?? []).filter((b) => kind === "bid" || ["approved", "quotation_sent", "submitted_to_client", "won", "partially_won"].includes(b.status)).map((b) => ({ id: b.id, label: `${b.ref} ${b.title}` }));
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="card space-y-4 p-5">
        <h3 className="flex items-center gap-2 font-semibold"><ArrowDownToLine className="size-4" />Pull from SAMPFORCE</h3>
        <p className="text-sm text-[var(--muted)]">Fetches records changed since the last sync. A client you have already is linked and completed instead of copied. A value your team wrote stays, and the other value from SAMPFORCE is shown on the client.</p>
        <div className="flex flex-wrap gap-4">{(["clients", "profiles", "rfqs"] as const).map((k) => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={what[k]} onChange={(e) => setWhat({ ...what, [k]: e.target.checked })} />{k === "rfqs" ? "Requests" : k === "profiles" ? "Company profiles" : "Clients"}</label>)}</div>
        <Button variant="primary" icon={<RefreshCw className="size-4" />} loading={busy === "sync"} disabled={!Object.values(what).some(Boolean)} onClick={() => run("sync", async () => {
          const r = await post<{ created: number; updated: number; duplicates: number; conflicts: number; failed: number }>("/integrations/sampforce/sync", { what: Object.entries(what).filter(([, v]) => v).map(([k]) => k) });
          toast({ tone: r.failed ? "bad" : "ok", text: `Created ${r.created}, updated ${r.updated}, linked to clients you had ${r.duplicates}, other values kept ${r.conflicts}, failed ${r.failed}` });
        })}>Sync now</Button>
      </div>
      <div className="card space-y-4 p-5">
        <h3 className="flex items-center gap-2 font-semibold"><ArrowUpFromLine className="size-4" />Send to SAMPFORCE</h3>
        <Field label="What to send"><Select value={kind} onChange={(e) => { setKind(e.target.value as typeof kind); setId(""); }}><option value="client">Client</option><option value="profile">Company profile</option><option value="bid">Bid information</option><option value="document">Quotation document</option></Select></Field>
        <Field required label="Record"><Select value={id} onChange={(e) => setId(e.target.value)}><option value="">Choose…</option>{options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</Select></Field>
        <Button variant="primary" icon={<Send className="size-4" />} disabled={!id} loading={busy === "push"} onClick={() => run("push", async () => { setRes(null); const r = await post<PushResult>("/integrations/sampforce/push", { kind, id }); setRes(r); toast({ tone: "ok", text: r.replayed ? "SAMPFORCE already had this exact version" : r.created ? "Created in SAMPFORCE" : "Updated in SAMPFORCE" }); })}>Send</Button>
        {res && <PushSummary r={res} />}
      </div>
    </div>
  );
}

function SamptrekActions({ base, busy, run, toast }: { base: string; busy: string | null; run: RunFn; toast: ToastFn }) {
  const { data: bids } = useApi<{ id: string; ref: string; title: string; status: string }[]>("/bids");
  const won = (bids ?? []).filter((b) => ["won", "partially_won", "converted_to_project"].includes(b.status));
  const [f, setF] = useState({ bidId: "", projectName: "", description: "", startDate: "", expectedCompletion: "", location: "" });
  return (
    <div className="card max-w-3xl space-y-4 p-5">
      <h3 className="flex items-center gap-2 font-semibold"><ArrowUpFromLine className="size-4" />Send a won bid to SAMPTREK</h3>
      <p className="text-sm text-[var(--muted)]">Creates the project in SAMPTREK. Status, progress, payment and closure updates then appear under <Link className="underline" href={`${base}/projects`}>Projects</Link> and on the <Link className="underline" href={`${base}/dashboards/projects`}>PM Dashboard</Link>, where you also find the sync history.</p>
      <div className="grid gap-3 md:grid-cols-2">
        <Field required label="Won bid" className="md:col-span-2"><Select value={f.bidId} onChange={(e) => setF({ ...f, bidId: e.target.value })}><option value="">Choose…</option>{won.map((b) => <option key={b.id} value={b.id}>{b.ref} {b.title}</option>)}</Select></Field>
        <Field label="Project name (optional)"><Input value={f.projectName} onChange={(e) => setF({ ...f, projectName: e.target.value })} /></Field>
        <Field label="Location (optional)"><Input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} /></Field>
        <Field label="Start date"><Input type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></Field>
        <Field label="Expected completion"><Input type="date" value={f.expectedCompletion} onChange={(e) => setF({ ...f, expectedCompletion: e.target.value })} /></Field>
        <Field label="Description" className="md:col-span-2"><Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      </div>
      {won.length === 0 && <p className="text-sm text-[var(--muted)]">No won bids in your scope yet.</p>}
      <Button variant="primary" icon={<Send className="size-4" />} disabled={!f.bidId} loading={busy === "trek"} onClick={() => run("trek", async () => { const { bidId, ...extra } = f; await post(`/integrations/samptrek/push/${bidId}`, extra); toast({ tone: "ok", text: "Project created in SAMPTREK" }); })}>Send to SAMPTREK</Button>
    </div>
  );
}

const LOG_TONE: Record<string, "ok" | "bad" | "warn" | "neutral"> = { SUCCESS: "ok", FAILED: "bad", CONFLICT: "warn", DUPLICATE: "warn", SKIPPED: "neutral" };
function Logs({ provider, canRetry }: { provider: string; canRetry: boolean }) {
  const toast = useToast();
  const [status, setStatus] = useState("");
  const { data, mutate } = useApi<Log[]>(`/integrations/${provider}/logs${status ? `?status=${status}` : ""}`);
  const [open, setOpen] = useState<Log | null>(null);
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] p-3">
        <span className="text-sm font-medium">Integration log</span>
        <Select className="w-40" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All results</option>{Object.keys(LOG_TONE).map((s) => <option key={s} value={s}>{s.toLowerCase()}</option>)}</Select>
      </div>
      {data?.length === 0 && <Empty title="No activity yet" text="Calls, syncs and webhooks will appear here." />}
      <table className="w-full text-sm">
        <tbody>
          {data?.map((l) => (
            <tr key={l.id} className="border-b border-[var(--line)] last:border-0">
              <td className="p-3 whitespace-nowrap text-xs text-[var(--muted)]">{fmtDateTime(l.createdAt)}</td>
              <td className="p-3">{l.direction === "INBOUND" ? <ArrowDownToLine className="inline size-4" /> : <ArrowUpFromLine className="inline size-4" />} {l.action}</td>
              <td className="p-3"><Badge tone={LOG_TONE[l.status] ?? "neutral"}>{l.status.toLowerCase()}</Badge></td>
              <td className="p-3 text-xs text-[var(--muted)]">{l.message}</td>
              <td className="p-3 text-end whitespace-nowrap">
                {!!l.payload && <Button size="sm" onClick={() => setOpen(l)}>Details</Button>}
                {canRetry && l.status === "FAILED" && l.retryable && !l.retriedAt && <Button size="sm" icon={<RotateCcw className="size-3.5" />} onClick={async () => { try { await post(`/integrations/logs/${l.id}/retry`); toast({ tone: "ok", text: "Retried successfully" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } mutate(); }}>Retry</Button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Modal open={!!open} onClose={() => setOpen(null)} title="Log details" wide><pre className="max-h-[60vh] overflow-auto rounded bg-black/5 p-3 text-xs">{JSON.stringify(open?.payload, null, 2)}</pre></Modal>
    </div>
  );
}

// ---------------------------------------------------------------- Projects > SAMPTREK Tracking

interface Project {
  id: string; bidId: string; name: string; externalId: string | null; pushStatus: string; pushedAt: string | null;
  projectStatus: string | null; progressStatus: string | null; progress: number | null; startDate: string | null; expectedCompletion: string | null; plannedCompletion: string | null; actualCompletion: string | null;
  paymentStatus: string | null; totalValue: string | null; paidAmount: string | null; outstandingAmount: string | null; nextPaymentDue: string | null; currency: string | null;
  completionStatus: string | null; closedAt: string | null; closureNote: string | null; lastUpdateAt: string | null; createdAt: string;
  bid: { id: string; ref: string; title: string; client?: { name: string } | string; awardedValue: string | null; currency: string };
}
interface ProjectsResp { items: Project[]; clients: { id: string; name: string }[]; kpis: Record<string, number> }

const KPI: [string, string][] = [["transferred", "Transferred"], ["active", "Active"], ["inProgress", "In progress"], ["completed", "Completed"], ["closed", "Closed"], ["pending", "Pending transfer"], ["paymentPending", "Payment pending"], ["fullyPaid", "Fully paid"]];
const human = (s: string | null | undefined) => (s ? s.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : "—");

export function ProjectsTracking({ base }: { base: string }) {
  const [f, setF] = useState({ clientId: "", status: "", payment: "", q: "", from: "", to: "" });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { data, isLoading } = useApi<ProjectsResp>(`/projects${qs ? `?${qs}` : ""}`);
  const { data: trek } = useApi<Integration>("/integrations/samptrek");
  return (
    <div className="space-y-5">
      <PageHeader title="Projects · SAMPTREK Tracking" subtitle="Won bids sent to SAMPTREK. Execution is managed in SAMPTREK; SampBidX shows status, progress, payment and closure." actions={trek && <IntegrationStatusBadge s={trek.status} />} />
      {trek && trek.status !== "CONNECTED" && <div className="card flex items-start gap-3 p-4 text-sm"><AlertTriangle className="size-5 shrink-0 text-amber-500" /><div>SAMPTREK is not connected yet, so no live project updates are coming in. {trek.canConfigure && <Link className="underline" href={`${base}/integrations/samptrek`}>Configure SAMPTREK</Link>}</div></div>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        {KPI.map(([k, label]) => (
          <div key={k} className="card p-3"><div className="text-xs text-[var(--muted)]">{label}</div><div className="mt-1 text-2xl font-semibold"><AnimatedNumber value={data?.kpis[k] ?? 0} /></div></div>
        ))}
      </div>
      {!!data?.kpis.wonNotTracked && <p className="text-sm text-[var(--muted)]">{data.kpis.wonNotTracked} won bid(s) have not been sent to SAMPTREK yet.</p>}
      <div className="card grid gap-3 p-3 md:grid-cols-3 xl:grid-cols-7">
        <div className="relative md:col-span-2"><Search className="absolute start-3 top-2.5 size-4 text-[var(--muted)]" /><Input className="ps-9" placeholder="Project, bid ID or client" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /></div>
        <Select value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })}><option value="">All clients</option>{data?.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">Any status</option>{["pending", "awaiting_update", "not_started", "in_progress", "fieldwork", "on_hold", "completed", "closed", "cancelled"].map((s) => <option key={s} value={s}>{human(s)}</option>)}</Select>
        <Select value={f.payment} onChange={(e) => setF({ ...f, payment: e.target.value })}><option value="">Any payment</option>{["unknown", "not_invoiced", "invoiced", "partially_paid", "paid", "overdue"].map((s) => <option key={s} value={s}>{human(s)}</option>)}</Select>
        <div className="flex gap-2 md:col-span-2"><Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} aria-label="From" /><Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} aria-label="To" /></div>
      </div>
      {isLoading && <Skeleton className="h-40" />}
      {data && data.items.length === 0 && <Empty icon={<FolderKanban className="size-6" />} title="No tracked projects" text="Projects appear here once a won bid is sent to SAMPTREK." />}
      {!!data?.items.length && (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-start text-xs text-[var(--muted)]"><tr>{["Project", "Client", "Bid", "Status", "Progress", "Payment", "Expected completion", "Last update"].map((h) => <th key={h} className="p-3 text-start font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {data.items.map((p) => (
                <tr key={p.id} className="border-t border-[var(--line)] hover:bg-black/[0.03]">
                  <td className="p-3"><Link className="font-medium hover:underline" href={`${base}/projects/${p.id}`}>{p.name}</Link><div className="text-xs text-[var(--muted)]">{p.externalId ? `SAMPTREK ${p.externalId}` : human(p.pushStatus)}</div></td>
                  <td className="p-3">{typeof p.bid.client === "string" ? p.bid.client : p.bid.client?.name}</td>
                  <td className="p-3">{p.bid.ref}</td>
                  <td className="p-3"><Badge tone={p.closedAt ? "neutral" : p.pushStatus === "PUSH_FAILED" ? "bad" : "info"}>{human(p.projectStatus ?? (p.pushStatus === "PUSHED" ? "awaiting_update" : p.pushStatus === "PUSH_FAILED" ? "transfer failed" : "pending"))}</Badge></td>
                  <td className="p-3 w-40"><ProgressBar v={p.progress} /></td>
                  <td className="p-3">{human(p.paymentStatus ?? "unknown")}</td>
                  <td className="p-3">{fmtDate(p.expectedCompletion)}</td>
                  <td className="p-3 text-xs text-[var(--muted)]">{p.lastUpdateAt ? timeAgo(p.lastUpdateAt) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function ProgressBar({ v }: { v: number | null }) {
  if (v == null) return <span className="text-xs text-[var(--muted)]">No update yet</span>;
  return <div className="flex items-center gap-2"><div className="h-2 flex-1 overflow-hidden rounded-full bg-black/10"><div className="h-full rounded-full bg-[var(--accent)] transition-all" style={{ width: `${Math.min(100, v)}%` }} /></div><span className="text-xs">{v}%</span></div>;
}

export function ProjectDetail({ base, id }: { base: string; id: string }) {
  const { data: p, error } = useApi<Project & { bid: { client: string; status: string }; timeline: { id: string; direction: string; action: string; status: string; message: string | null; createdAt: string }[] }>(`/projects/${id}`);
  if (error) return <Empty title="Project not found" />;
  if (!p) return <Skeleton className="h-64" />;
  const cur = p.currency ?? p.bid.currency;
  const rows: [string, React.ReactNode][] = [
    ["SAMPTREK project ID", p.externalId ?? "—"], ["Transfer", `${human(p.pushStatus)}${p.pushedAt ? ` on ${fmtDate(p.pushedAt)}` : ""}`],
    ["Project status", human(p.projectStatus)], ["Progress status", human(p.progressStatus)],
    ["Start date", fmtDate(p.startDate)], ["Expected completion", fmtDate(p.expectedCompletion)], ["Planned completion", fmtDate(p.plannedCompletion)], ["Actual completion", fmtDate(p.actualCompletion)],
    ["Payment status", human(p.paymentStatus)], ["Total value", p.totalValue != null ? fmtMoney(p.totalValue, cur) : "—"], ["Paid", p.paidAmount != null ? fmtMoney(p.paidAmount, cur) : "—"], ["Outstanding", p.outstandingAmount != null ? fmtMoney(p.outstandingAmount, cur) : "—"], ["Next payment due", fmtDate(p.nextPaymentDue)],
    ["Completion", human(p.completionStatus)], ["Closed", p.closedAt ? fmtDate(p.closedAt) : "—"], ["Closure note", p.closureNote ?? "—"],
  ];
  return (
    <div className="space-y-5">
      <PageHeader title={p.name} subtitle={`${p.bid.client} · ${p.bid.ref}`} info={<Link href={`${base}/projects`} className="text-sm underline">All projects</Link>} actions={<Link href={`${base}/bids/${p.bid.id}`}><Button>Open bid</Button></Link>} />
      <div className="card p-5"><div className="mb-2 text-sm text-[var(--muted)]">Progress</div><ProgressBar v={p.progress} /></div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2"><dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">{rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-[var(--muted)]">{k}</dt><dd>{v}</dd></div>)}</dl><p className="mt-4 text-xs text-[var(--muted)]">Read-only. Updates come from SAMPTREK.</p></div>
        <div className="card p-5"><h3 className="mb-3 font-semibold">Update history</h3>
          {p.timeline.length === 0 && <p className="text-sm text-[var(--muted)]">No updates received yet.</p>}
          <ol className="space-y-3">{p.timeline.map((t) => <li key={t.id} className="border-s-2 border-[var(--line)] ps-3 text-sm"><div className="font-medium">{t.action.replace("webhook:", "")}</div><div className="text-xs text-[var(--muted)]">{fmtDateTime(t.createdAt)} · {t.status.toLowerCase()}</div></li>)}</ol>
        </div>
      </div>
    </div>
  );
}
