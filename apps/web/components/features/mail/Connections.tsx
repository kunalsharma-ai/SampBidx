"use client";
import { useEffect, useState } from "react";
import { motion } from "motion/react";
import {
  Activity, Building2, CheckCircle2, Copy, History, Link2, LogIn, MoreHorizontal, Pencil, PlugZap, Plus, Power, PowerOff, Send, ServerCog, ShieldCheck, Star, Trash2, Unplug, User, Webhook,
} from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, Skeleton, errorText, useToast } from "@/components/ui";
import { del, post, put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cx, fmtDateTime, timeAgo } from "@/lib/format";
import { ConnectionForm, type ConnectionBody, type OAuthBody } from "./ConnectionForm";
import { CheckResult, ConnectionStatus, MessageStatus, SCOPE_LABEL, type Check, type Connection, type Overview } from "./common";

type Mode = "super" | "member";

/** Shows a toast after returning from Google or Microsoft sign-in. */
export function useOAuthReturn(reload: () => void) {
  const toast = useToast();
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const r = q.get("oauth");
    if (!r) return;
    if (r === "ok") toast({ tone: "ok", text: `Signed in as ${q.get("account") ?? "the mailbox"}. Now press "Test connection" to confirm.` });
    else toast({ tone: "bad", text: q.get("message") ?? "Sign-in failed" });
    window.history.replaceState(null, "", window.location.pathname);
    reload();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Every SMTP connection of the organisation: organisation-wide, per workspace and (state only) people's own. */
export function SuperConnections({ ov }: { ov: Overview }) {
  const { data, mutate, isLoading } = useApi<Connection[]>("/smtp/configs");
  const { data: pol } = useApi<{ workspaces: { id: string; name: string }[] }>("/smtp/policy");
  const [form, setForm] = useState<{ open: boolean; c: Connection | null }>({ open: false, c: null });
  useOAuthReturn(() => mutate());
  const rows = data ?? [];
  const org = rows.filter((c) => c.scope === "ORG");
  const ws = rows.filter((c) => c.scope === "WORKSPACE");
  const personal = rows.filter((c) => c.scope === "USER");
  const save = async (b: ConnectionBody) => { const r = form.c ? await put<{ check?: Check }>(`/smtp/configs/${form.c.id}`, b) : await post<{ check?: Check }>("/smtp/configs", b); mutate(); return r.check; };
  const oauth = async (b: ConnectionBody, o: OAuthBody) => {
    const c = form.c ?? (await post<Connection>("/smtp/configs", { ...b, authEnabled: false }));
    await put(`/smtp/configs/${c.id}/oauth`, o);
    const r = await post<{ url: string }>(`/smtp/configs/${c.id}/oauth/start`);
    window.location.href = r.url;
  };
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1">
          <h2 className="text-lg font-bold">SMTP connections</h2>
          <p className="text-sm muted">The default organisation connection sends everything: sign-in emails, notifications, bid emails, for everyone in the organisation. Add backups for automatic fallback, or a team's own connection.</p>
        </div>
        {ov.canConfigure && <Button icon={<Plus className="size-4" />} onClick={() => setForm({ open: true, c: null })}>Add connection</Button>}
      </div>
      {isLoading && !data ? <div className="grid gap-4 lg:grid-cols-2">{[0, 1].map((i) => <Skeleton key={i} className="h-52" />)}</div> : (
        <>
          <Group icon={<Building2 className="size-4" />} title="Organisation" text="One is the default. Others with a backup order take over automatically if it fails.">
            {org.length ? org.map((c) => <ConnectionCard key={c.id} c={c} mode="super" reload={mutate} onEdit={() => setForm({ open: true, c })} />)
              : <Empty icon={<ServerCog className="size-6" />} title="No organisation SMTP yet" text="Until you add and test one, SampBidX cannot send email for your organisation." action={ov.canConfigure ? <Button onClick={() => setForm({ open: true, c: null })}>Add your SMTP</Button> : undefined} />}
          </Group>
          {ws.length > 0 && <Group icon={<Activity className="size-4" />} title="Team connections" text="Used by that team and the teams under it instead of the organisation default.">{ws.map((c) => <ConnectionCard key={c.id} c={c} mode="super" reload={mutate} onEdit={() => setForm({ open: true, c })} />)}</Group>}
          {personal.length > 0 && <Group icon={<User className="size-4" />} title="People's own connections" text="You can see the state and switch them off or remove them. Their account details and passwords stay private to their owner.">{personal.map((c) => <ConnectionCard key={c.id} c={c} mode="super" reload={mutate} />)}</Group>}
        </>
      )}
      {form.open && <ConnectionForm open onClose={() => setForm({ open: false, c: null })} providers={ov.providers} initial={form.c} title={form.c ? `Edit ${form.c.name}` : "Add an SMTP connection"} onSave={save} onOAuth={oauth} oauthRedirect={ov.oauth.redirectUri} workspaces={pol?.workspaces} allowScope />}
    </div>
  );
}

function Group({ icon, title, text, children }: { icon: React.ReactNode; title: string; text: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-3 flex items-center gap-2"><span className="grid size-7 place-items-center rounded-lg bg-(--surface-2) text-(--accent)">{icon}</span><h3 className="font-bold">{title}</h3></div>
      <p className="-mt-1 mb-4 text-xs muted">{text}</p>
      <div className="grid gap-4 lg:grid-cols-2">{children}</div>
    </section>
  );
}

/** One connection with its state and the actions the viewer may take. */
export function ConnectionCard({ c, mode, reload, onEdit, canEdit = true, canDelete = true }: { c: Connection; mode: Mode; reload: () => void; onEdit?: () => void; canEdit?: boolean; canDelete?: boolean }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [testOpen, setTestOpen] = useState(false);
  const [testTo, setTestTo] = useState("");
  const [logs, setLogs] = useState(false);
  const [check, setCheck] = useState<Check | null>(null);
  const [hook, setHook] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const [more, setMore] = useState(false);
  const hidden = !!c.hidden;
  const ownedByOther = mode === "super" && c.scope === "USER";
  const run = async (k: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(k); setMore(false);
    try { await fn(); if (ok) toast({ tone: "ok", text: ok }); reload(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(null); }
  };
  const test = () => run("test", async () => {
    setCheck(await post<Check>(`/smtp/configs/${c.id}/test`));
  });
  const testEmail = () => run("mail", async () => {
    const r = await post<{ ok: boolean; error?: string }>(`/smtp/configs/${c.id}/test-email`, { to: testTo });
    setTestOpen(false);
    toast(r.ok ? { tone: "ok", text: `The server accepted a test email to ${testTo}. Check that inbox.` } : { tone: "bad", text: r.error ?? "Sending failed" });
  });
  const tint = c.status === "CONNECTED" && c.active ? "var(--ok)" : c.status === "ERROR" || c.status === "AUTH_FAILED" ? "var(--bad)" : "var(--warn)";
  const sent7 = (c.last7?.SENT ?? 0) + (c.last7?.DELIVERED ?? 0) + (c.last7?.BOUNCED ?? 0);
  return (
    <motion.div layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className={cx("card relative overflow-hidden p-5", !c.active && "opacity-75")}>
      <span className="absolute inset-y-0 start-0 w-1" style={{ background: tint }} />
      <div className="flex items-start gap-3">
        <div className="grid size-11 shrink-0 place-items-center rounded-xl text-white shadow-md" style={{ background: `linear-gradient(135deg, ${tint}, color-mix(in oklab, ${tint} 50%, #0f172a))` }}><ServerCog className="size-5" /></div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="truncate font-bold" data-no-translate>{c.name}</h4>
            {c.isDefault && <Badge tone="accent"><Star className="size-3" />Default</Badge>}
            {c.fallbackOrder && !c.isDefault && <Badge tone="info">Backup {c.fallbackOrder}</Badge>}
            {c.authType === "OAUTH2" && <Badge tone="info"><LogIn className="size-3" />{c.oauthProvider === "GOOGLE" ? "Google" : "Microsoft"} sign-in</Badge>}
          </div>
          <div className="mt-0.5 truncate text-xs muted" data-no-translate>
            {SCOPE_LABEL[c.scope]}{c.workspace ? ` · ${c.workspace.name}` : ""}{c.owner ? ` · ${c.owner.name}` : ""} · {c.provider}
          </div>
        </div>
        <ConnectionStatus c={c} />
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <div className="min-w-0"><dt className="text-xs muted">Sender</dt><dd className="truncate font-semibold" data-no-translate>{c.fromEmail}</dd></div>
        <div className="min-w-0"><dt className="text-xs muted">Server</dt><dd className="truncate" data-no-translate>{hidden ? "Private" : `${c.host}:${c.port} · ${c.encryption}`}</dd></div>
        <div className="min-w-0"><dt className="text-xs muted">Last tested</dt><dd>{c.lastTestedAt ? timeAgo(c.lastTestedAt) : "Never"}</dd></div>
        <div className="min-w-0"><dt className="text-xs muted">Last 7 days</dt><dd>{c.last7 ? <>{sent7} accepted{c.last7.FAILED ? <span className="text-(--bad)"> · {c.last7.FAILED} failed</span> : null}</> : "—"}</dd></div>
        {!hidden && c.authType !== "OAUTH2" && <div className="min-w-0"><dt className="text-xs muted">Username</dt><dd className="truncate" data-no-translate>{c.authEnabled ? c.username : "No authentication"}</dd></div>}
        {!hidden && <div className="min-w-0"><dt className="text-xs muted">Password</dt><dd className="flex items-center gap-1">{c.authType === "OAUTH2" ? (c.oauthSignedIn ? <><ShieldCheck className="size-3.5 text-(--ok)" />Signed in</> : "Sign-in needed") : c.hasPassword ? <><ShieldCheck className="size-3.5 text-(--ok)" />Stored encrypted</> : c.authEnabled ? <span className="text-(--warn)">Missing</span> : "—"}</dd></div>}
      </dl>
      {c.lastError && !hidden && <p className="mt-3 rounded-(--radius-sm) bg-(--surface-2) p-2.5 text-xs text-(--bad)" data-no-translate>{c.lastError}</p>}
      {c.status === "NOT_TESTED" && c.active && !ownedByOther && <p className="mt-3 text-xs text-(--warn)">Not verified yet. Press Test connection: it only shows as connected after a real sign-in to the server works.</p>}

      <div className="mt-4 flex flex-wrap gap-2 border-t pt-4">
        {!ownedByOther && (
          <>
            {c.authType === "OAUTH2" && !c.oauthSignedIn && canEdit && <Button size="sm" icon={<LogIn className="size-4" />} loading={busy === "oauth"} onClick={() => run("oauth", async () => { const r = await post<{ url: string }>(`/smtp/configs/${c.id}/oauth/start`); window.location.href = r.url; })}>Sign in</Button>}
            <Button size="sm" variant="soft" icon={<PlugZap className="size-4" />} loading={busy === "test"} onClick={test}>Test connection</Button>
            <Button size="sm" variant="soft" icon={<Send className="size-4" />} onClick={() => setTestOpen(true)}>Send test email</Button>
            {canEdit && onEdit && <Button size="sm" variant="ghost" icon={<Pencil className="size-4" />} onClick={onEdit}>Edit</Button>}
          </>
        )}
        <div className="relative ms-auto">
          <Button size="sm" variant="ghost" icon={<MoreHorizontal className="size-4" />} onClick={() => setMore(!more)} aria-label="More actions">More</Button>
          {more && (
            <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="absolute end-0 bottom-full z-20 mb-2 w-60 overflow-hidden rounded-(--radius-sm) border bg-(--surface-solid) py-1 text-sm shadow-xl">
              {!c.isDefault && !ownedByOther && canEdit && <MenuItem icon={<Star className="size-4" />} label="Make default" onClick={() => run("def", () => post(`/smtp/configs/${c.id}/default`), "Now the default connection")} />}
              {(canEdit || ownedByOther) && (c.active
                ? <MenuItem icon={<PowerOff className="size-4" />} label={ownedByOther ? "Switch off (revoke)" : "Deactivate"} onClick={() => run("off", () => post(`/smtp/configs/${c.id}/deactivate`), "Switched off")} />
                : <MenuItem icon={<Power className="size-4" />} label="Activate" onClick={() => run("on", () => post(`/smtp/configs/${c.id}/activate`), "Switched on. Test it to confirm it works.")} />)}
              {!ownedByOther && <MenuItem icon={<History className="size-4" />} label="Connection log" onClick={() => { setMore(false); setLogs(true); }} />}
              {!ownedByOther && !hidden && canEdit && <MenuItem icon={<Webhook className="size-4" />} label="Delivery events" onClick={() => { setMore(false); setHook(c.eventsUrl ?? ""); }} />}
              {!ownedByOther && canEdit && c.status !== "DISCONNECTED" && <MenuItem icon={<Unplug className="size-4" />} label="Disconnect (remove password)" onClick={() => run("disc", () => post(`/smtp/configs/${c.id}/disconnect`), "Disconnected. The stored password or sign-in was removed.")} />}
              {(canDelete || ownedByOther) && <MenuItem danger icon={<Trash2 className="size-4" />} label="Delete" onClick={() => { setMore(false); setConfirmDel(true); }} />}
            </motion.div>
          )}
        </div>
      </div>

      <Modal open={testOpen} onClose={() => setTestOpen(false)} title="Send a test email" footer={<Button loading={busy === "mail"} disabled={!testTo} onClick={testEmail}>Send test</Button>}>
        <Field required label="Send to" hint="A real email goes out through this connection"><Input type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="you@yourcompany.com" autoFocus /></Field>
      </Modal>
      <Modal open={!!check} onClose={() => setCheck(null)} title={check?.ok ? "The connection works" : "The connection does not work"} footer={<Button onClick={() => setCheck(null)}>Close</Button>}>{check && <CheckResult r={check} />}</Modal>
      <Modal open={confirmDel} onClose={() => setConfirmDel(false)} title={`Delete ${c.name}?`} footer={<><Button variant="ghost" onClick={() => setConfirmDel(false)}>Keep it</Button><Button variant="danger" loading={busy === "del"} onClick={() => run("del", async () => { await del(`/smtp/configs/${c.id}`); setConfirmDel(false); }, "Connection deleted")}>Delete</Button></>}>
        <p className="text-sm">{ownedByOther ? "This removes the person's own connection. Their email then goes through the organisation's SMTP, if the policy allows." : c.isDefault ? "This is the default. Another active connection becomes the default, or email stops until you add one." : "The stored password is deleted. Email history stays."}</p>
      </Modal>
      {logs && <ConnectionLog id={c.id} name={c.name} onClose={() => setLogs(false)} />}
      <Modal open={hook !== null} onClose={() => setHook(null)} title="Delivery events (webhook)">
        <div className="space-y-3 text-sm">
          <p>SampBidX marks an email as delivered, bounced or opened only when your provider reports it. Paste this address into your provider&apos;s event webhook settings (SendGrid Event Webhook, Mailgun webhooks, Brevo transactional webhooks, Amazon SES through SNS).</p>
          {hook ? (
            <>
              <div className="flex gap-2"><Input readOnly value={hook} onFocus={(e) => e.target.select()} data-no-translate /><Button variant="soft" icon={<Copy className="size-4" />} onClick={() => { void navigator.clipboard?.writeText(hook); toast({ tone: "ok", text: "Copied" }); }}>Copy</Button></div>
              <p className="flex items-center gap-1.5 text-xs muted"><Link2 className="size-3.5" />The address contains a secret. Anyone with it can report events for this connection only.</p>
              <p className="flex items-center gap-1.5 text-xs text-(--ok)"><CheckCircle2 className="size-3.5" />Ready to receive events</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="soft" loading={busy === "hook"} onClick={() => run("hook", async () => { const r = await post<{ url: string | null }>(`/smtp/configs/${c.id}/events-url`, { enabled: true }); setHook(r.url ?? ""); }, "New address created. Update it at your provider.")}>Create a new address</Button>
                <Button size="sm" variant="ghost" loading={busy === "hookoff"} onClick={() => run("hookoff", async () => { await post(`/smtp/configs/${c.id}/events-url`, { enabled: false }); setHook(""); }, "Delivery events turned off")}>Turn off</Button>
              </div>
            </>
          ) : <Button loading={busy === "hook"} icon={<Webhook className="size-4" />} onClick={() => run("hook", async () => { const r = await post<{ url: string | null }>(`/smtp/configs/${c.id}/events-url`, { enabled: true }); setHook(r.url ?? ""); })}>Create webhook address</Button>}
        </div>
      </Modal>
    </motion.div>
  );
}

function MenuItem({ icon, label, onClick, danger }: { icon: React.ReactNode; label: string; onClick: () => void; danger?: boolean }) {
  return <button onClick={onClick} className={cx("flex w-full items-center gap-2.5 px-3 py-2 text-start transition hover:bg-(--surface-2)", danger && "text-(--bad)")}>{icon}{label}</button>;
}

function ConnectionLog({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const { data } = useApi<{ events: { id: string; action: string; actor: string | null; at: string; details: Record<string, unknown> | null }[]; recent: { id: string; to: string[]; subject: string; status: string; createdAt: string; error: string | null }[] }>(`/smtp/configs/${id}/logs`);
  const label = (a: string) => a.replace(/^smtp\./, "").replace(/_/g, " ");
  return (
    <Modal wide open onClose={onClose} title={`Connection log · ${name}`}>
      {!data ? <Skeleton className="h-40" /> : (
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <div className="mb-2 text-sm font-bold">Changes and tests</div>
            {data.events.length === 0 ? <p className="text-sm muted">No activity yet</p> : (
              <ol className="space-y-2 text-sm">{data.events.map((e) => (
                <li key={e.id} className="rounded-(--radius-sm) border p-2.5">
                  <div className="flex justify-between gap-2"><b className="capitalize">{label(e.action)}</b><span className="text-xs muted">{fmtDateTime(e.at)}</span></div>
                  <div className="text-xs muted" data-no-translate>{e.actor ?? "SampBidX"}{e.details && (e.details as { error?: string }).error ? ` · ${(e.details as { error?: string }).error}` : ""}</div>
                </li>
              ))}</ol>
            )}
          </div>
          <div>
            <div className="mb-2 text-sm font-bold">Recent emails</div>
            {data.recent.length === 0 ? <p className="text-sm muted">Nothing sent through this connection yet</p> : (
              <ol className="space-y-2 text-sm">{data.recent.map((m) => (
                <li key={m.id} className="flex items-center gap-2 rounded-(--radius-sm) border p-2.5">
                  <MessageStatus s={m.status} /><span className="min-w-0 flex-1 truncate" data-no-translate>{m.subject}</span><span className="shrink-0 text-xs muted">{timeAgo(m.createdAt)}</span>
                </li>
              ))}</ol>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
