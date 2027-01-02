"use client";
import { useState } from "react";
import { CheckCircle2, Inbox, KeyRound, LogIn, MailCheck, PlugZap, RefreshCw, Unplug, Link2, EyeOff } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, Select, Tabs, ToggleRow, errorText, useToast } from "@/components/ui";
import { ApiError, post, put } from "@/lib/api";
import { canDo, useApi, useMe } from "@/lib/hooks";
import { cx, fmtDateTime, timeAgo } from "@/lib/format";

interface InboxCfg { enabled: boolean; authType: string; host: string; port: number; username: string; hasPassword: boolean; folder: string; pollMinutes: number; status: string; lastError: string | null; lastTestedAt: string | null; lastPolledAt: string | null; since: string }
interface InboxResp { config: InboxCfg | null; oauth: { provider: string; name: string; account: string; imap: { host: string; port: number } } | null; counts: Record<string, number> }
interface Msg { id: string; fromEmail: string; fromName: string | null; subject: string; text: string; receivedAt: string; status: string; matchedBy: string | null; note: string | null; bid: { id: string; ref: string; title: string } | null }

const BY: Record<string, string> = { IN_REPLY_TO: "Reply to the quotation e-mail", REFERENCE: "Same e-mail thread", SUBJECT: "Bid reference in the subject", MANUAL: "Assigned by hand" };

/** IMAP inbox: replies matched to bids. */
export function InboxPanel() {
  const toast = useToast();
  const { data: me } = useMe();
  const { data, mutate } = useApi<InboxResp>("/inbox");
  const [dup, setDup] = useState<{ m: Msg; refs: string } | null>(null);
  const [status, setStatus] = useState<"UNMATCHED" | "MATCHED" | "IGNORED">("UNMATCHED");
  const { data: msgs, mutate: reloadMsgs } = useApi<Msg[]>(`/inbox/messages?status=${status}`);
  const c = data?.config ?? null;
  const [f, setF] = useState<{ authType: string; host: string; port: number; username: string; password: string; folder: string; pollMinutes: number; enabled: boolean } | null>(null);
  const form = f ?? { authType: c?.authType ?? (data?.oauth ? "OAUTH2" : "PASSWORD"), host: c?.host ?? "", port: c?.port ?? 993, username: c?.username ?? "", password: "", folder: c?.folder ?? "INBOX", pollMinutes: c?.pollMinutes ?? 5, enabled: c?.enabled ?? true };
  const set = (p: Partial<typeof form>) => setF({ ...form, ...p });
  const [busy, setBusy] = useState<string | null>(null);
  const [assign, setAssign] = useState<Msg | null>(null);
  const run = async (k: string, fn: () => Promise<unknown>) => { setBusy(k); try { await fn(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(null); } };
  const makeRfq = async (m: Msg, confirmDuplicate = false) => {
    try {
      const r = await post<{ ref: string }>(`/ops/rfqs/from-inbox/${m.id}`, { confirmDuplicate });
      setDup(null); toast({ tone: "ok", text: `${r.ref} registered from this e-mail` }); await Promise.all([mutate(), reloadMsgs()]);
    } catch (e) {
      const d = e instanceof ApiError ? (e.body.duplicates as { ref: string }[] | undefined) : undefined;
      if (!d) throw e;
      setDup({ m, refs: d.map((x) => x.ref).join(", ") });
    }
  };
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
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-(--radius-sm) border px-3 py-2 sm:col-span-2"><span className="min-w-0 text-sm font-semibold">Read the mailbox automatically</span><ToggleRow checked={form.enabled} onChange={(v) => set({ enabled: v })} label="Enabled" /></div>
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
                {m.status === "UNMATCHED" && <div className="flex gap-2"><Button size="sm" onClick={() => setAssign(m)}>Put on a bid</Button>{canDo(me, "rfqs", "edit") && <Button size="sm" variant="soft" loading={busy === `rfq${m.id}`} onClick={() => run(`rfq${m.id}`, () => makeRfq(m))}>Create bid</Button>}<Button size="sm" variant="ghost" icon={<EyeOff className="size-4" />} onClick={() => run("ign", async () => { await post(`/inbox/messages/${m.id}/ignore`); await Promise.all([mutate(), reloadMsgs()]); })}>Ignore</Button></div>}
              </li>
            ))}
          </ul>
        )}
      </div>
      <Modal open={!!dup} onClose={() => setDup(null)} title="This may be a duplicate" footer={<><Button variant="ghost" onClick={() => setDup(null)}>Go back</Button><Button loading={busy === "dup"} onClick={() => dup && run("dup", () => makeRfq(dup.m, true))}>Save as a separate bid</Button></>}><p className="text-sm"><span>Similar requests already exist:</span> <b>{dup?.refs}</b></p></Modal>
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
      <Field required label="Bid"><Select value={bidId} onChange={(e) => setBidId(e.target.value)}><option value="">Choose…</option>{(bids ?? []).map((b) => <option key={b.id} value={b.id}>{b.ref} {b.title}</option>)}</Select></Field>
    </Modal>
  );
}
