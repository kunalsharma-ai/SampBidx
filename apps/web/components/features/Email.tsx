"use client";
import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Eye, EyeOff, Mail, PlugZap, Send, ServerCog, Unplug, X, Paperclip } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Tabs, Textarea, Toggle, errorText, useToast } from "@/components/ui";
import { post, put } from "@/lib/api";
import { useApi, useMe, canUse } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { uploadFiles, type UploadedFile } from "@/lib/upload";
import { cx, fmtDateTime, timeAgo } from "@/lib/format";
import { InboxPanel, OAuthPanel, type OAuthInfo, type SmtpOAuthView } from "./MailExtras";

interface Smtp extends SmtpOAuthView { provider: string; host: string; port: number; encryption: string; authEnabled: boolean; username: string | null; hasPassword: boolean; fromName: string; fromEmail: string; replyTo: string | null; timeoutSec: number; status: string; lastError: string | null; lastTestedAt: string | null }
interface SmtpResp { config: Smtp | null; presets: Record<string, { host: string; port: number; encryption: string; note: string }>; canConfigure: boolean; oauth?: OAuthInfo }
interface Log { id: string; to: string[]; cc: string[]; subject: string; kind: string; status: string; error: string | null; createdAt: string }

const STATUS: Record<string, { label: string; tone: "ok" | "warn" | "bad" | "neutral"; icon: typeof CheckCircle2 }> = {
  CONNECTED: { label: "Connected", tone: "ok", icon: CheckCircle2 },
  NOT_TESTED: { label: "Configuration required: test the connection", tone: "warn", icon: AlertTriangle },
  ERROR: { label: "Connection error", tone: "bad", icon: AlertTriangle },
  DISCONNECTED: { label: "Disconnected", tone: "neutral", icon: Unplug },
};

export function SmtpStatus({ c }: { c: Smtp | null }) {
  const s = c ? STATUS[c.status] ?? STATUS.NOT_TESTED : { label: "Not connected", tone: "neutral" as const, icon: Unplug };
  return <Badge tone={s.tone}><s.icon className="me-1 size-3.5" />{s.label}</Badge>;
}

/** Settings > Communication: SMTP configuration, composer and delivery logs. */
type MailTab = "compose" | "smtp" | "oauth" | "inbox" | "logs";
export function EmailCenter({ initialTab = "compose" }: { initialTab?: MailTab }) {
  const { data: me } = useMe();
  const toast = useToast();
  const { data, mutate } = useApi<SmtpResp>("/smtp");
  const [tab, setTab] = useState<MailTab>(initialTab);
  const isSuper = me?.level === "super";
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const r = q.get("oauth");
    if (!r) return;
    setTab("oauth");
    if (r === "ok") toast({ tone: "ok", text: `Signed in as ${q.get("account") ?? "the mailbox"}. Now press "Test sending" to confirm.` });
    else toast({ tone: "bad", text: q.get("message") ?? "Sign-in failed" });
    window.history.replaceState(null, "", window.location.pathname);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const tabs: { key: MailTab; label: string }[] = [{ key: "compose", label: "Compose" }, { key: "smtp", label: "SMTP configuration" }, { key: "oauth", label: "Google / Microsoft sign-in" }];
  if (isSuper) tabs.push({ key: "inbox", label: "Inbox replies" });
  tabs.push({ key: "logs", label: "Delivery log" });
  return (
    <div className="space-y-5">
      <PageHeader title="Email and SMTP" subtitle="Send client, vendor, bid and onboarding emails from your own mail server." actions={<SmtpStatus c={data?.config ?? null} />} />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === "compose" && (canUse(me, "smtp", "edit") ? <Composer ready={data?.config?.status === "CONNECTED"} onGoSetup={() => setTab("smtp")} /> : <Empty icon={<Mail className="size-6" />} title="You can view email activity only" text="Your Super Workspace has not given you permission to send email." />)}
      {tab === "smtp" && data && <SmtpConfigPanel data={data} reload={mutate} />}
      {tab === "oauth" && data?.oauth && <OAuthPanel c={data.config} info={data.oauth} canConfigure={data.canConfigure} reload={mutate} />}
      {tab === "inbox" && isSuper && <InboxPanel />}
      {tab === "logs" && <DeliveryLog />}
    </div>
  );
}

function SmtpConfigPanel({ data, reload }: { data: SmtpResp; reload: () => void }) {
  const toast = useToast();
  const c = data.config;
  const [f, setF] = useState({ provider: c?.provider ?? "CUSTOM", host: c?.host ?? "", port: c?.port ?? 587, encryption: c?.encryption ?? "STARTTLS", authEnabled: c?.authEnabled ?? true, username: c?.username ?? "", password: "", fromName: c?.fromName ?? "", fromEmail: c?.fromEmail ?? "", replyTo: c?.replyTo ?? "", timeoutSec: c?.timeoutSec ?? 20 });
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [testTo, setTestTo] = useState("");
  const [testOpen, setTestOpen] = useState(false);
  const ro = !data.canConfigure;
  const preset = data.presets[f.provider];
  const pickProvider = (p: string) => { const pr = data.presets[p]; setF({ ...f, provider: p, ...(pr.host ? { host: pr.host, port: pr.port, encryption: pr.encryption } : {}) }); };
  const run = async (key: string, fn: () => Promise<unknown>) => { setBusy(key); try { await fn(); } finally { setBusy(null); } };
  const save = () => run("save", async () => {
    setErrors({});
    try { await put("/smtp", { ...f, port: Number(f.port), timeoutSec: Number(f.timeoutSec), password: f.password || null, replyTo: f.replyTo || null }); setF({ ...f, password: "" }); reload(); toast({ tone: "ok", text: "Saved. Now test the connection." }); }
    catch (e) { const fields = (e as { fields?: { path: string; message: string }[] }).fields ?? []; setErrors(Object.fromEntries(fields.map((x) => [x.path, x.message]))); toast({ tone: "bad", text: errorText(e) }); }
  });
  const test = () => run("test", async () => { const r = await post<{ ok: boolean; error?: string }>("/smtp/test-connection"); reload(); toast(r.ok ? { tone: "ok", text: "Connected. The server accepted the credentials." } : { tone: "bad", text: r.error ?? "Connection failed" }); });
  const testEmail = () => run("mail", async () => { const r = await post<{ ok: boolean; error?: string }>("/smtp/test-email", { to: testTo }); reload(); setTestOpen(false); toast(r.ok ? { tone: "ok", text: `Test email sent to ${testTo}` } : { tone: "bad", text: r.error ?? "Sending failed" }); });
  const disconnect = () => run("disc", async () => { await post("/smtp/disconnect"); reload(); toast({ tone: "info", text: "SMTP disconnected and the stored password was removed" }); });
  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
      <div className="card p-6">
        <h2 className="mb-1 flex items-center gap-2 text-lg font-bold"><ServerCog className="size-5 text-(--accent)" />SMTP configuration</h2>
        <p className="mb-5 text-sm muted">{ro ? "Only Super Workspace administrators can change these settings." : "Pick your provider to fill in the server details, then add the account that sends mail."}</p>
        <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {Object.keys(data.presets).map((p) => (
            <button key={p} disabled={ro} onClick={() => pickProvider(p)} className={cx("rounded-(--radius-sm) border px-3 py-3 text-sm font-bold transition hover:border-(--accent)", f.provider === p && "border-(--accent) bg-(--surface-2) text-(--accent) ring-2 ring-(--ring)")}>{p === "CUSTOM" ? "Custom" : p[0] + p.slice(1).toLowerCase()}</button>
          ))}
        </div>
        {preset?.note && <p className="mb-4 rounded-(--radius-sm) bg-(--surface-2) px-3 py-2 text-xs">{preset.note}</p>}
        <fieldset disabled={ro} className="grid gap-4 sm:grid-cols-2">
          <Field label="SMTP host" error={errors.host}><Input value={f.host} onChange={set("host")} placeholder="smtp.example.com" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Port" error={errors.port}><Input type="number" value={f.port} onChange={set("port")} /></Field>
            <Field label="Encryption"><Select value={f.encryption} onChange={set("encryption")}><option value="STARTTLS">STARTTLS (587)</option><option value="SSL">SSL (465)</option><option value="TLS">TLS (implicit)</option></Select></Field>
          </div>
          <div className="flex items-center justify-between rounded-(--radius-sm) border px-3 py-2 sm:col-span-2"><div><div className="text-sm font-semibold">Authentication</div><div className="text-xs muted">Most providers need a username and password</div></div><Toggle checked={f.authEnabled} onChange={(v) => setF({ ...f, authEnabled: v })} label="Authentication" /></div>
          {f.authEnabled && (
            <>
              <Field label="SMTP username" error={errors.username}><Input value={f.username} onChange={set("username")} autoComplete="off" /></Field>
              <Field label="SMTP password or app password" error={errors.password} hint={c?.hasPassword ? "A password is stored (encrypted). Leave empty to keep it." : "Stored encrypted. It is never shown again."}>
                <div className="relative"><Input type={show ? "text" : "password"} value={f.password} onChange={set("password")} placeholder={c?.hasPassword ? "••••••••" : ""} autoComplete="new-password" /><button type="button" onClick={() => setShow(!show)} className="absolute end-3 top-1/2 -translate-y-1/2 muted" aria-label="Show password">{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button></div>
              </Field>
            </>
          )}
          <Field label="Sender name" error={errors.fromName}><Input value={f.fromName} onChange={set("fromName")} placeholder="Northwind Bids" /></Field>
          <Field label="Sender email" error={errors.fromEmail}><Input type="email" value={f.fromEmail} onChange={set("fromEmail")} placeholder="bids@yourcompany.com" /></Field>
          <Field label="Reply-to email" error={errors.replyTo}><Input type="email" value={f.replyTo} onChange={set("replyTo")} placeholder="Optional" /></Field>
          <Field label="Connection timeout (seconds)"><Input type="number" min={5} max={120} value={f.timeoutSec} onChange={set("timeoutSec")} /></Field>
        </fieldset>
        {!ro && <div className="mt-6 flex flex-wrap gap-2"><Button loading={busy === "save"} onClick={save}>Save configuration</Button><Button variant="soft" icon={<PlugZap className="size-4" />} loading={busy === "test"} disabled={!c} onClick={test}>Test connection</Button><Button variant="soft" icon={<Send className="size-4" />} disabled={!c} onClick={() => setTestOpen(true)}>Send test email</Button>{c && c.status !== "DISCONNECTED" && <Button variant="ghost" icon={<Unplug className="size-4" />} loading={busy === "disc"} onClick={disconnect}>Disconnect</Button>}</div>}
      </div>
      <aside className="space-y-4">
        <div className="card p-5">
          <div className="mb-2 text-sm font-bold">Connection status</div>
          <SmtpStatus c={c} />
          <dl className="mt-4 space-y-2 text-sm">
            <div className="flex justify-between gap-2"><dt className="muted">Provider</dt><dd className="font-semibold">{c?.provider ?? "—"}</dd></div>
            <div className="flex justify-between gap-2"><dt className="muted">Sender</dt><dd className="truncate font-semibold">{c?.fromEmail ?? "—"}</dd></div>
            <div className="flex justify-between gap-2"><dt className="muted">Last tested</dt><dd>{c?.lastTestedAt ? timeAgo(c.lastTestedAt) : "Never"}</dd></div>
          </dl>
          {c?.lastError && <p className="mt-3 rounded-(--radius-sm) bg-(--surface-2) p-3 text-xs text-(--bad)"><b>Last error:</b> {c.lastError}</p>}
        </div>
        <div className="card p-5 text-xs leading-relaxed muted">
          <b className="text-(--text)">Security</b><br />The password is encrypted with AES-256-GCM before it is stored and is never returned to the browser. SampBidX always checks the server's TLS certificate and refuses invalid certificates. For Gmail and Microsoft 365 you can also sign in with Google or Microsoft instead of storing a password (see the sign-in tab).
        </div>
      </aside>
      <Modal open={testOpen} onClose={() => setTestOpen(false)} title="Send a test email" footer={<Button loading={busy === "mail"} disabled={!testTo} onClick={testEmail}>Send</Button>}>
        <Field label="Send to"><Input type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="you@yourcompany.com" /></Field>
      </Modal>
    </div>
  );
}

function Composer({ ready, onGoSetup }: { ready: boolean; onGoSetup: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ to: "", cc: "", bcc: "", subject: "", body: "" });
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [showCc, setShowCc] = useState(false);
  const list = (s: string) => s.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
  const send = async () => {
    setBusy(true);
    try { await post("/mail/send", { to: list(f.to), cc: list(f.cc), bcc: list(f.bcc), subject: f.subject, body: f.body, attachmentIds: files.map((x) => x.id) }); toast({ tone: "ok", text: "Email sent" }); setF({ to: "", cc: "", bcc: "", subject: "", body: "" }); setFiles([]); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(false); }
  };
  return (
    <div className="card mx-auto max-w-4xl p-6">
      {!ready && <div className="mb-4 flex items-center gap-3 rounded-(--radius-sm) border border-(--warn) bg-(--surface-2) px-4 py-3 text-sm"><AlertTriangle className="size-5 text-(--warn)" /><span className="flex-1">SMTP is not connected yet, so sending will fail.</span><Button size="sm" variant="soft" onClick={onGoSetup}>Set up SMTP</Button></div>}
      <div className="space-y-3">
        <div className="flex items-center gap-2"><Field label="To" className="flex-1"><Input value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} placeholder="name@client.com, another@client.com" /></Field>{!showCc && <button className="mt-6 text-xs font-bold text-(--accent)" onClick={() => setShowCc(true)}>CC / BCC</button>}</div>
        {showCc && <div className="grid gap-3 sm:grid-cols-2"><Field label="CC"><Input value={f.cc} onChange={(e) => setF({ ...f, cc: e.target.value })} /></Field><Field label="BCC"><Input value={f.bcc} onChange={(e) => setF({ ...f, bcc: e.target.value })} /></Field></div>}
        <Field label="Subject"><Input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>
        <Field label="Message"><Textarea value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} className="min-h-56" /></Field>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex cursor-pointer items-center gap-1.5 rounded-(--radius-sm) border px-3 py-2 text-xs font-semibold hover:border-(--accent)"><Paperclip className="size-3.5" />Attach<input type="file" multiple className="hidden" onChange={async (e) => { const l = e.target.files; e.target.value = ""; if (l) try { setFiles([...files, ...(await uploadFiles(l, "email"))]); } catch (er) { toast({ tone: "bad", text: errorText(er) }); } }} /></label>
          {files.map((x) => <span key={x.id} className="flex items-center gap-1 rounded-full bg-(--surface-2) px-2 py-1 text-xs">{x.name}<button onClick={() => setFiles(files.filter((y) => y.id !== x.id))}><X className="size-3" /></button></span>)}
          <Button className="ms-auto" loading={busy} disabled={!f.to || !f.subject || !f.body} icon={<Send className="size-4" />} onClick={send}>Send email</Button>
        </div>
      </div>
    </div>
  );
}

function DeliveryLog() {
  const [status, setStatus] = useState("");
  const { data } = useApi<Log[]>(`/smtp/logs${status ? `?status=${status}` : ""}`, { refreshInterval: 30_000 });
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center gap-3 border-b p-3"><Select className="w-auto!" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All</option><option value="SENT">Sent</option><option value="FAILED">Failed</option></Select></div>
      <div className="overflow-x-auto">
        <table className="tbl text-sm">
          <thead><tr><th>When</th><th>Status</th><th>Type</th><th>To</th><th>Subject</th><th>Error</th></tr></thead>
          <tbody>
            {data?.map((l) => <tr key={l.id}><td className="whitespace-nowrap">{fmtDateTime(l.createdAt)}</td><td><Badge tone={l.status === "SENT" ? "ok" : "bad"}>{l.status === "SENT" ? "Sent" : "Failed"}</Badge></td><td className="text-xs muted">{l.kind.toLowerCase()}</td><td className="max-w-48 truncate">{l.to.join(", ")}</td><td className="max-w-64 truncate">{l.subject}</td><td className="max-w-72 truncate text-xs text-(--bad)" title={l.error ?? ""}>{l.error ?? ""}</td></tr>)}
          </tbody>
        </table>
        {data && !data.length && <p className="p-8 text-center text-sm muted">No emails yet</p>}
      </div>
    </div>
  );
}
