"use client";
import { useState } from "react";
import { CheckCircle2, Inbox, KeyRound, LogIn, MailCheck, PlugZap, RefreshCw, Unplug, Link2, EyeOff } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, Select, Tabs, Toggle, errorText, useToast } from "@/components/ui";
import { post, put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cx, fmtDateTime, timeAgo } from "@/lib/format";

export interface OAuthInfo { redirectUri: string; providers: Record<string, { name: string; console: string; smtp: { host: string }; imap: { host: string } }> }
export interface SmtpOAuthView { authType?: string; oauthProvider?: string | null; oauthClientId?: string | null; oauthTenant?: string | null; oauthAccount?: string | null; oauthConnectedAt?: string | null; hasClientSecret?: boolean; oauthSignedIn?: boolean; fromName?: string; replyTo?: string | null; status?: string }

/** Gmail / Microsoft 365 sign-in using the organisation's own OAuth app. */
export function OAuthPanel({ c, info, canConfigure, reload }: { c: SmtpOAuthView | null; info: OAuthInfo; canConfigure: boolean; reload: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ provider: c?.oauthProvider ?? "GOOGLE", clientId: c?.oauthClientId ?? "", clientSecret: "", tenant: c?.oauthTenant ?? "", fromName: c?.fromName ?? "", replyTo: c?.replyTo ?? "" });
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const p = info.providers[f.provider];
  const configured = c?.authType === "OAUTH2" && c.oauthProvider === f.provider && c.hasClientSecret;
  const run = async (k: string, fn: () => Promise<unknown>) => { setBusy(k); try { await fn(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(null); } };
  const save = () => run("save", async () => { await put("/smtp/oauth", { ...f, clientSecret: f.clientSecret || null, tenant: f.tenant || null, replyTo: f.replyTo || null }); setF({ ...f, clientSecret: "" }); reload(); toast({ tone: "ok", text: `Saved. Now sign in with ${p.name}.` }); });
  const signIn = () => run("go", async () => { const r = await post<{ url: string }>("/smtp/oauth/start"); window.location.href = r.url; });
  const test = () => run("test", async () => { const r = await post<{ ok: boolean; error?: string }>("/smtp/test-connection"); reload(); toast(r.ok ? { tone: "ok", text: "Connected. Google or Microsoft accepted the sign-in for sending." } : { tone: "bad", text: r.error ?? "Connection failed" }); });
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
      <div className="card p-6">
        <h2 className="mb-1 flex items-center gap-2 text-lg font-bold"><KeyRound className="size-5 text-(--accent)" />Sign in with Google or Microsoft 365</h2>
        <p className="mb-5 text-sm muted">No mailbox password is stored. Your IT team registers an app with Google or Microsoft once, you enter its client ID and secret here, then the mailbox owner signs in. The same sign-in sends quotations and reads client replies.</p>
        <div className="mb-5 grid grid-cols-2 gap-2">
          {Object.entries(info.providers).map(([k, v]) => <button key={k} disabled={!canConfigure} onClick={() => setF({ ...f, provider: k })} className={cx("rounded-(--radius-sm) border px-3 py-3 text-sm font-bold transition hover:border-(--accent)", f.provider === k && "border-(--accent) bg-(--surface-2) text-(--accent) ring-2 ring-(--ring)")}>{v.name}</button>)}
        </div>
        <ol className="mb-5 list-decimal space-y-1 ps-5 text-sm">
          <li>In <b>{p.console}</b>, create an app for SampBidX.</li>
          <li>Add this redirect address exactly:
            <div className="mt-1 flex items-center gap-2"><code className="flex-1 truncate rounded bg-(--surface-2) px-2 py-1 text-xs" data-no-translate>{info.redirectUri}</code><Button size="sm" variant="soft" onClick={() => { void navigator.clipboard?.writeText(info.redirectUri); setCopied(true); }}>{copied ? "Copied" : "Copy"}</Button></div></li>
          <li>{f.provider === "GOOGLE" ? "Allow the Gmail scope (https://mail.google.com/)." : "Add delegated permissions SMTP.Send, IMAP.AccessAsUser.All and offline_access, and make sure SMTP AUTH is allowed for the mailbox."}</li>
          <li>Copy the client ID and secret below, save, then sign in.</li>
        </ol>
        <fieldset disabled={!canConfigure} className="grid gap-4 sm:grid-cols-2">
          <Field label="Client ID"><Input value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })} autoComplete="off" /></Field>
          <Field label="Client secret" hint={configured ? "Stored encrypted. Leave empty to keep it." : "Stored encrypted. It is never shown again."}><Input type="password" value={f.clientSecret} onChange={(e) => setF({ ...f, clientSecret: e.target.value })} autoComplete="new-password" placeholder={configured ? "••••••••" : ""} /></Field>
          {f.provider === "MICROSOFT" && <Field label="Directory (tenant) ID" hint="Leave empty to allow any work account"><Input value={f.tenant} onChange={(e) => setF({ ...f, tenant: e.target.value })} placeholder="common" /></Field>}
          <Field label="Sender name"><Input value={f.fromName} onChange={(e) => setF({ ...f, fromName: e.target.value })} /></Field>
          <Field label="Reply-to email"><Input type="email" value={f.replyTo} onChange={(e) => setF({ ...f, replyTo: e.target.value })} placeholder="Optional" /></Field>
        </fieldset>
        {canConfigure && <div className="mt-6 flex flex-wrap gap-2">
          <Button loading={busy === "save"} disabled={!f.clientId || !f.fromName} onClick={save}>Save app details</Button>
          <Button variant="soft" icon={<LogIn className="size-4" />} loading={busy === "go"} disabled={!configured} onClick={signIn}>Sign in with {p.name}</Button>
          <Button variant="soft" icon={<PlugZap className="size-4" />} loading={busy === "test"} disabled={!c?.oauthSignedIn} onClick={test}>Test sending</Button>
        </div>}
      </div>
      <aside className="space-y-4">
        <div className="card p-5 text-sm">
          <div className="mb-2 font-bold">Sign-in status</div>
          {c?.authType === "OAUTH2" && c.oauthSignedIn ? <Badge tone="ok"><CheckCircle2 className="me-1 size-3.5" />Signed in</Badge> : <Badge tone="neutral"><Unplug className="me-1 size-3.5" />Not signed in</Badge>}
          <dl className="mt-4 space-y-2">
            <div className="flex justify-between gap-2"><dt className="muted">Mailbox</dt><dd className="truncate font-semibold">{c?.oauthAccount ?? "—"}</dd></div>
            <div className="flex justify-between gap-2"><dt className="muted">Signed in</dt><dd>{c?.oauthConnectedAt ? timeAgo(c.oauthConnectedAt) : "—"}</dd></div>
            <div className="flex justify-between gap-2"><dt className="muted">Sending</dt><dd>{c?.authType === "OAUTH2" ? (c.status === "CONNECTED" ? "Tested" : "Not tested yet") : "Uses a password"}</dd></div>
          </dl>
        </div>
        <div className="card p-5 text-xs leading-relaxed muted"><b className="text-(--text)">Security</b><br />The client secret and the refresh token are encrypted with AES-256-GCM and never sent to the browser. Each sign-in link works once and expires after 10 minutes. Sending is shown as connected only after a successful test.</div>
      </aside>
    </div>
  );
}

interface InboxCfg { enabled: boolean; authType: string; host: string; port: number; username: string; hasPassword: boolean; folder: string; pollMinutes: number; status: string; lastError: string | null; lastTestedAt: string | null; lastPolledAt: string | null; since: string }
interface InboxResp { config: InboxCfg | null; oauth: { provider: string; name: string; account: string; imap: { host: string; port: number } } | null; counts: Record<string, number> }
interface Msg { id: string; fromEmail: string; fromName: string | null; subject: string; text: string; receivedAt: string; status: string; matchedBy: string | null; note: string | null; bid: { id: string; ref: string; title: string } | null }

const BY: Record<string, string> = { IN_REPLY_TO: "Reply to the quotation e-mail", REFERENCE: "Same e-mail thread", SUBJECT: "Bid reference in the subject", MANUAL: "Assigned by hand" };

/** Mailbox settings and the queue of replies that could not be matched to a bid. */
export function InboxPanel() {
  const toast = useToast();
  const { data, mutate } = useApi<InboxResp>("/inbox");
  const [status, setStatus] = useState<"UNMATCHED" | "MATCHED" | "IGNORED">("UNMATCHED");
  const { data: msgs, mutate: reloadMsgs } = useApi<Msg[]>(`/inbox/messages?status=${status}`);
  const c = data?.config ?? null;
  const [f, setF] = useState<{ authType: string; host: string; port: number; username: string; password: string; folder: string; pollMinutes: number; enabled: boolean } | null>(null);
  const form = f ?? { authType: c?.authType ?? (data?.oauth ? "OAUTH2" : "PASSWORD"), host: c?.host ?? "", port: c?.port ?? 993, username: c?.username ?? "", password: "", folder: c?.folder ?? "INBOX", pollMinutes: c?.pollMinutes ?? 5, enabled: c?.enabled ?? true };
  const set = (p: Partial<typeof form>) => setF({ ...form, ...p });
  const [busy, setBusy] = useState<string | null>(null);
  const [assign, setAssign] = useState<Msg | null>(null);
  const run = async (k: string, fn: () => Promise<unknown>) => { setBusy(k); try { await fn(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(null); } };
  if (!data) return null;
  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="card p-6">
          <h2 className="mb-1 flex items-center gap-2 text-lg font-bold"><Inbox className="size-5 text-(--accent)" />Read client replies from your mailbox</h2>
          <p className="mb-5 text-sm muted">SampBidX reads new messages over IMAP with TLS. A reply is put on a bid when it answers a quotation e-mail sent from SampBidX, or when its subject names a bid reference, and only if the sender received the quotation or is a contact of the client. Everything else waits below for you to assign or ignore. Only mail that arrives after you connect is read.</p>
          <fieldset className="grid gap-4 sm:grid-cols-2">
            <Field label="Sign-in" className="sm:col-span-2"><Select value={form.authType} onChange={(e) => set({ authType: e.target.value })}><option value="PASSWORD">Mailbox username and password</option><option value="OAUTH2" disabled={!data.oauth}>{data.oauth ? `Use the ${data.oauth.name} sign-in (${data.oauth.account})` : "Google / Microsoft sign-in (sign in first on the sign-in tab)"}</option></Select></Field>
            {form.authType === "PASSWORD" ? <>
              <Field label="IMAP host"><Input value={form.host} onChange={(e) => set({ host: e.target.value })} placeholder="imap.example.com" /></Field>
              <Field label="Port" hint="TLS only (usually 993)"><Input type="number" value={form.port} onChange={(e) => set({ port: Number(e.target.value) })} /></Field>
              <Field label="Username"><Input value={form.username} onChange={(e) => set({ username: e.target.value })} autoComplete="off" /></Field>
              <Field label="Password or app password" hint={c?.hasPassword ? "Stored encrypted. Leave empty to keep it." : "Stored encrypted. It is never shown again."}><Input type="password" value={form.password} onChange={(e) => set({ password: e.target.value })} autoComplete="new-password" placeholder={c?.hasPassword ? "••••••••" : ""} /></Field>
            </> : data.oauth && <p className="rounded-(--radius-sm) bg-(--surface-2) px-3 py-2 text-sm sm:col-span-2">Server {data.oauth.imap.host}:{data.oauth.imap.port}, mailbox {data.oauth.account}</p>}
            <Field label="Folder"><Input value={form.folder} onChange={(e) => set({ folder: e.target.value })} /></Field>
            <Field label="Check every (minutes)"><Input type="number" min={1} max={120} value={form.pollMinutes} onChange={(e) => set({ pollMinutes: Number(e.target.value) })} /></Field>
            <div className="flex items-center justify-between rounded-(--radius-sm) border px-3 py-2 sm:col-span-2"><span className="text-sm font-semibold">Read the mailbox automatically</span><Toggle checked={form.enabled} onChange={(v) => set({ enabled: v })} label="Enabled" /></div>
          </fieldset>
          <div className="mt-6 flex flex-wrap gap-2">
            <Button loading={busy === "save"} onClick={() => run("save", async () => { await put("/inbox", { ...form, password: form.password || null }); setF(null); await mutate(); toast({ tone: "ok", text: "Saved. Now test the connection." }); })}>Save mailbox</Button>
            <Button variant="soft" icon={<PlugZap className="size-4" />} loading={busy === "test"} disabled={!c} onClick={() => run("test", async () => { const r = await post<{ ok: boolean; error?: string }>("/inbox/test"); await mutate(); toast(r.ok ? { tone: "ok", text: "Connected. SampBidX can read the mailbox." } : { tone: "bad", text: r.error ?? "Connection failed" }); })}>Test connection</Button>
            <Button variant="soft" icon={<RefreshCw className="size-4" />} loading={busy === "poll"} disabled={c?.status !== "CONNECTED"} onClick={() => run("poll", async () => { const r = await post<{ read: number; matched: number; unmatched: number; ignored: number }>("/inbox/poll"); await Promise.all([mutate(), reloadMsgs()]); toast({ tone: "ok", text: `Read ${r.read}: ${r.matched} on bids, ${r.unmatched} to review, ${r.ignored} ignored` }); })}>Check now</Button>
            {c?.enabled && <Button variant="ghost" icon={<Unplug className="size-4" />} loading={busy === "disc"} onClick={() => run("disc", async () => { await post("/inbox/disconnect"); setF(null); await mutate(); })}>Disconnect</Button>}
          </div>
        </div>
        <aside className="card space-y-3 p-5 text-sm">
          <div className="font-bold">Mailbox status</div>
          <Badge tone={c?.status === "CONNECTED" ? "ok" : c?.status === "ERROR" ? "bad" : "neutral"}>{c?.status === "CONNECTED" ? "Connected" : c?.status === "ERROR" ? "Connection error" : c ? "Not tested yet" : "Not connected"}</Badge>
          <dl className="space-y-2">
            <div className="flex justify-between gap-2"><dt className="muted">Last check</dt><dd>{c?.lastPolledAt ? timeAgo(c.lastPolledAt) : "Never"}</dd></div>
            <div className="flex justify-between gap-2"><dt className="muted">On bids</dt><dd className="font-semibold">{data.counts.MATCHED ?? 0}</dd></div>
            <div className="flex justify-between gap-2"><dt className="muted">To review</dt><dd className="font-semibold">{data.counts.UNMATCHED ?? 0}</dd></div>
            <div className="flex justify-between gap-2"><dt className="muted">Ignored</dt><dd>{data.counts.IGNORED ?? 0}</dd></div>
          </dl>
          {c?.lastError && <p className="rounded-(--radius-sm) bg-(--surface-2) p-3 text-xs text-(--bad)"><b>Last error:</b> {c.lastError}</p>}
        </aside>
      </div>
      <div className="card p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h3 className="flex items-center gap-2 font-bold"><MailCheck className="size-5 text-(--accent)" />Messages read</h3>
          <Tabs tabs={[{ key: "UNMATCHED", label: `To review (${data.counts.UNMATCHED ?? 0})` }, { key: "MATCHED", label: "On bids" }, { key: "IGNORED", label: "Ignored" }]} value={status} onChange={setStatus} /></div>
        {!msgs?.length ? <Empty icon={<Inbox className="size-6" />} title={status === "UNMATCHED" ? "Nothing to review" : "No messages yet"} text="Messages appear here after the mailbox is read." /> : (
          <ul className="divide-y">
            {msgs.map((m) => (
              <li key={m.id} className="flex flex-wrap items-start gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm"><b data-no-translate>{m.fromName ?? m.fromEmail}</b><span className="muted" data-no-translate>{m.fromEmail}</span><span className="muted">· {fmtDateTime(m.receivedAt)}</span></div>
                  <div className="truncate font-semibold" data-no-translate>{m.subject}</div>
                  <p className="line-clamp-2 text-sm muted" data-no-translate>{m.text}</p>
                  {m.note && <p className="mt-1 text-xs text-amber-600">{m.note}</p>}
                  {m.bid && <p className="mt-1 text-xs"><Link2 className="me-1 inline size-3.5" />{m.bid.ref} {m.bid.title}{m.matchedBy ? ` · ${BY[m.matchedBy] ?? m.matchedBy}` : ""}</p>}
                </div>
                {m.status === "UNMATCHED" && <div className="flex gap-2"><Button size="sm" onClick={() => setAssign(m)}>Put on a bid</Button><Button size="sm" variant="ghost" icon={<EyeOff className="size-4" />} onClick={() => run("ign", async () => { await post(`/inbox/messages/${m.id}/ignore`); await Promise.all([mutate(), reloadMsgs()]); })}>Ignore</Button></div>}
              </li>
            ))}
          </ul>
        )}
      </div>
      {assign && <AssignModal m={assign} onClose={() => setAssign(null)} onDone={async () => { setAssign(null); await Promise.all([mutate(), reloadMsgs()]); }} />}
    </div>
  );
}

function AssignModal({ m, onClose, onDone }: { m: Msg; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { data: bids } = useApi<{ id: string; ref: string; title: string; status: string }[]>("/bids");
  const [bidId, setBidId] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} title="Put this reply on a bid" footer={<Button loading={busy} disabled={!bidId} onClick={async () => { setBusy(true); try { await post(`/inbox/messages/${m.id}/assign`, { bidId }); toast({ tone: "ok", text: "Recorded as a client reply. Follow-ups were updated." }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(false); } }}>Record reply</Button>}>
      <p className="mb-3 text-sm" data-no-translate><b>{m.subject}</b><br /><span className="muted">{m.fromEmail}</span></p>
      <Field label="Bid"><Select value={bidId} onChange={(e) => setBidId(e.target.value)}><option value="">Choose…</option>{(bids ?? []).map((b) => <option key={b.id} value={b.id}>{b.ref} {b.title}</option>)}</Select></Field>
    </Modal>
  );
}
