"use client";
import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Activity, Boxes, Building2, CheckCircle2, Globe2, Lock, MailCheck, MailX, Pencil, PlugZap, RotateCcw, ScrollText, Search, Send, ServerCog, ShieldCheck, Trash2, Undo2 } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, Tabs, Toggle, errorText, useToast } from "@/components/ui";
import { del, post, put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cx, fmtDateTime, timeAgo, numLocale } from "@/lib/format";
import type { SmtpProviderPreset } from "@sampbidx/core";
import { ConnectionForm, type ConnectionBody } from "./ConnectionForm";
import { CheckResult, ConnectionStatus, MessageStatus, Stat, type Check, type Connection } from "./common";

interface Settings { personalSmtpAllowed: boolean; tenantPlatformFallback: boolean; maxAttachmentMb: number; blockedExtensions: string[]; maxConfigsPerTenant: number; maxDailyPerTenant: number }
interface Resp {
  module: Record<string, { name: string; enabled: boolean }>;
  plans: { id: string; name: string; smtp: boolean; personal: boolean; analytics: boolean }[];
  settings: Settings; platformConnection: Connection | null; serverMail: Connection | null; failed?: number; providers: SmtpProviderPreset[];
  totals: { accepted: number; failed: number; bounced: number; pending: number; platformAccount: number };
  health: { id: string; name: string; status: string; plan: string | null; entitlements: { smtp: boolean; personal: boolean; analytics: boolean }; connections: { total: number; organisation: number; personal: number; connected: number; failing: number }; last7: { accepted: number; failed: number; bounced: number; pending: number } }[];
}
const MODULE_TEXT: Record<string, string> = { smtp: "Email and SMTP for every client", smtp_personal: "Let clients allow people's own SMTP", email_analytics: "Email analytics dashboard" };

/**
 * Console Admin: switches the email module and its parts on or off, decides which plans include them, sets platform-wide
 * limits and runs the platform connection. It sees counts and connection states only: never a client's passwords or email content.
 */
export function ConsoleEmail() {
  const toast = useToast();
  const { data, mutate } = useApi<Resp>("/console/email");
  const [s, setS] = useState<Settings | null>(null);
  const [blocked, setBlocked] = useState("");
  const [form, setForm] = useState(false);
  const [testTo, setTestTo] = useState("");
  const [testOpen, setTestOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [check, setCheck] = useState<Check | null>(null);
  useEffect(() => { if (data && !s) { setS(data.settings); setBlocked(data.settings.blockedExtensions.join(", ")); } }, [data, s]);
  if (!data || !s) return <div className="space-y-4"><Skeleton className="h-16" /><div className="grid gap-4 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}</div><Skeleton className="h-72" /></div>;
  const run = async (k: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(k);
    try { await fn(); if (ok) toast({ tone: "ok", text: ok }); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(null); }
  };
  const pc = data.platformConnection;
  const sm = pc ? null : data.serverMail;
  const live = pc ?? sm;
  const saveSettings = () => run("settings", async () => { const r = await put<Settings>("/console/email/settings", { ...s, blockedExtensions: blocked.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean) }); setS(r); }, "Platform email rules saved");
  return (
    <div className="space-y-6">
      <PageHeader title="Email platform" subtitle="Turn the email module on or off, decide which plans include it, set platform limits and run the platform's own SMTP connection. Client passwords and email content stay private to each client." />

      <section className="card relative overflow-hidden p-5">
        <div className="absolute -end-10 -top-10 size-40 rounded-full bg-(--accent) opacity-20 blur-3xl" />
        <div className="mb-1 flex flex-wrap items-center gap-2"><ServerCog className="size-5 text-(--accent)" /><h3 className="flex-1 font-bold">SMTP connection of the platform</h3>{live ? <ConnectionStatus c={{ status: live.status, active: pc?.active ?? true }} /> : <ConnectionStatus c={null} />}</div>
        <p className="mb-4 max-w-3xl text-xs muted">Sends every invitation to a new primary Super Admin, Console sign-in and password emails and answers to requests for new organisations. When allowed below, it also sends clients&apos; account emails while their own SMTP is not working.</p>
        {live ? (
          <>
            {sm && <p className="mb-4 rounded-(--radius-sm) bg-(--surface-2) p-3 text-sm">These settings come from the server&apos;s environment variables. Press Connect to keep them here instead.</p>}
            <dl className="grid grid-cols-2 gap-x-5 gap-y-3 text-sm md:grid-cols-4">
              {([["Host", live.host], ["Port", live.port], ["Encryption", live.encryption === "SSL" || live.encryption === "TLS" ? "SSL/TLS" : live.encryption], ["Username", live.username || "–"], ["Sender name", live.fromName], ["Sender email", live.fromEmail], ["Reply-to email", live.replyTo || "–"], ["Timeout (seconds)", live.timeoutSec ?? "–"]] as [string, React.ReactNode][]).map(([l, v]) => <div key={l} className="min-w-0"><dt className="text-xs muted">{l}</dt><dd className="truncate font-semibold" title={String(v ?? "")} data-no-translate>{v}</dd></div>)}
              <div><dt className="text-xs muted">Password</dt><dd>{sm ? "Kept on the server" : pc?.hasPassword ? <span className="flex items-center gap-1"><CheckCircle2 className="size-3.5 text-(--ok)" />Stored encrypted</span> : "None"}</dd></div>
              <div><dt className="text-xs muted">Last tested</dt><dd>{live.lastTestedAt ? timeAgo(live.lastTestedAt) : "Never"}</dd></div>
              <div><dt className="text-xs muted">Last email accepted</dt><dd>{live.lastAcceptedAt ? timeAgo(live.lastAcceptedAt) : "None yet"}</dd></div>
              <div><dt className="text-xs muted">Last email failed</dt><dd>{live.lastFailedAt ? timeAgo(live.lastFailedAt) : "None"}</dd></div>
            </dl>
            {live.lastError && <p className="mt-3 rounded-(--radius-sm) bg-(--surface-2) p-3 text-sm text-(--bad)" data-no-translate>{live.lastError}</p>}
            {!live.lastError && live.lastFailure && live.lastFailedAt && (!live.lastAcceptedAt || live.lastFailedAt > live.lastAcceptedAt) && <p className="mt-3 rounded-(--radius-sm) bg-(--surface-2) p-3 text-sm text-(--bad)" data-no-translate>{live.lastFailure}</p>}
            {live.status === "CONNECTED" && !live.lastAcceptedAt && <p className="mt-3 text-sm text-(--warn)">The sign-in works, but no email has gone out yet. Send a test email to check delivery.</p>}
          </>
        ) : <p className="text-sm muted">Not connected. Until you add a mail server, new clients cannot be invited and Console password emails cannot be sent.</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button size="sm" icon={<Pencil className="size-4" />} onClick={() => setForm(true)}>{pc ? "Edit" : "Connect"}</Button>
          {live && <Button size="sm" variant="soft" icon={<PlugZap className="size-4" />} loading={busy === "test"} onClick={() => run("test", async () => setCheck(await post<Check>("/console/email/platform-smtp/test")))}>Test connection and sign-in</Button>}
          {live && <Button size="sm" variant="soft" icon={<Send className="size-4" />} onClick={() => setTestOpen(true)}>Send test email</Button>}
          {pc && <Button size="sm" variant="ghost" icon={<Trash2 className="size-4" />} loading={busy === "del"} onClick={() => run("del", () => del("/console/email/platform-smtp"), "Platform connection removed")}>Remove</Button>}
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Accepted (7 days)" value={data.totals.accepted.toLocaleString(numLocale())} sub="All clients" icon={<MailCheck className="size-3.5" />} tone="#22d3ee" />
        <Stat label="Failed (7 days)" value={data.totals.failed.toLocaleString(numLocale())} icon={<MailX className="size-3.5" />} tone="#f43f5e" />
        <Stat label="Bounced (7 days)" value={data.totals.bounced.toLocaleString(numLocale())} sub="From provider events" icon={<Undo2 className="size-3.5" />} tone="#f97316" />
        <Stat label="Waiting" value={data.totals.pending.toLocaleString(numLocale())} sub="Queued, retrying, scheduled" icon={<Activity className="size-3.5" />} tone="#facc15" />
        <Stat label="Platform account emails" value={data.totals.platformAccount.toLocaleString(numLocale())} sub="Console and sign-up mail" icon={<Globe2 className="size-3.5" />} tone="#a78bfa" />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="card p-5">
          <h3 className="mb-1 flex items-center gap-2 font-bold"><Boxes className="size-5 text-(--accent)" />Module</h3>
          <p className="mb-4 text-xs muted">Switching a part off hides it for every client at once.</p>
          <div className="space-y-3">
            {Object.entries(data.module).map(([k, m]) => (
              <div key={k} className="flex items-center justify-between gap-3 rounded-(--radius-sm) border p-3">
                <div><div className="text-sm font-semibold">{m.name}</div><div className="text-xs muted">{MODULE_TEXT[k] ?? k}</div></div>
                <Toggle checked={m.enabled} onChange={(v) => run(`m-${k}`, () => put("/console/email/module", { feature: k, enabled: v }), v ? "Switched on" : "Switched off")} label={m.name} />
              </div>
            ))}
          </div>
        </section>
        <section className="card overflow-hidden">
          <div className="p-5 pb-3"><h3 className="flex items-center gap-2 font-bold"><Lock className="size-5 text-(--accent)" />Subscription entitlements</h3><p className="text-xs muted">Which plans include email, people&apos;s own SMTP and analytics. Clients get the change on their next request.</p></div>
          <div className="overflow-x-auto">
            <table className="tbl text-sm">
              <thead><tr><th>Plan</th><th>Email & SMTP</th><th>Own SMTP</th><th>Analytics</th></tr></thead>
              <tbody>
                {data.plans.map((p) => (
                  <tr key={p.id}>
                    <td className="font-semibold" data-no-translate>{p.name}</td>
                    {(["smtp", "smtp_personal", "email_analytics"] as const).map((f) => {
                      const on = f === "smtp" ? p.smtp : f === "smtp_personal" ? p.personal : p.analytics;
                      return <td key={f}><Toggle checked={on} disabled={f !== "smtp" && !p.smtp} onChange={(v) => run(`p-${p.id}-${f}`, () => put("/console/email/plans", { planId: p.id, feature: f, included: v }), "Plan updated")} label={f} /></td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <div className="grid gap-6">
        <section className="card p-5">
          <h3 className="mb-1 flex items-center gap-2 font-bold"><ShieldCheck className="size-5 text-(--accent)" />Platform rules</h3>
          <p className="mb-4 text-xs muted">Ceilings every client works within. Their own limits can only be lower.</p>
          <div className="space-y-3">
            <Row label="Clients may allow people's own SMTP" checked={s.personalSmtpAllowed} onChange={(v) => setS({ ...s, personalSmtpAllowed: v })} />
            <Row label="Send a client's sign-in and password emails through the platform connection when their own SMTP is not working" checked={s.tenantPlatformFallback} onChange={(v) => setS({ ...s, tenantPlatformFallback: v })} />
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <Field label="Attachments (MB per email)"><Input type="number" min={1} max={100} value={s.maxAttachmentMb} onChange={(e) => setS({ ...s, maxAttachmentMb: Number(e.target.value) || 1 })} /></Field>
            <Field label="Connections per client"><Input type="number" min={1} value={s.maxConfigsPerTenant} onChange={(e) => setS({ ...s, maxConfigsPerTenant: Number(e.target.value) || 1 })} /></Field>
            <Field label="Emails per client per day" hint="0: no ceiling"><Input type="number" min={0} value={s.maxDailyPerTenant} onChange={(e) => setS({ ...s, maxDailyPerTenant: Math.max(0, Number(e.target.value) || 0) })} /></Field>
            <Field label="Blocked file types" className="sm:col-span-3" hint="Extra extensions no client may send, such as xlsm, exe"><Input value={blocked} onChange={(e) => setBlocked(e.target.value)} placeholder="xlsm, js" /></Field>
          </div>
          <div className="mt-4"><Button loading={busy === "settings"} onClick={saveSettings}>Save rules</Button></div>
        </section>

      </div>

      <section className="card overflow-hidden">
        <div className="flex items-center gap-2 p-5 pb-3"><Building2 className="size-5 text-(--accent)" /><h3 className="font-bold">Clients</h3><span className="text-xs muted">Counts and connection states only</span></div>
        <div className="overflow-x-auto">
          <table className="tbl text-sm">
            <thead><tr><th>Client</th><th>Plan</th><th>Entitled to</th><th>Connections</th><th>Health</th><th>Accepted (7 days)</th><th>Failed</th><th>Waiting</th></tr></thead>
            <tbody>
              {data.health.map((h, i) => (
                <motion.tr key={h.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i, 12) * 0.02 }}>
                  <td className="font-semibold" data-no-translate>{h.name}</td>
                  <td className="text-xs" data-no-translate>{h.plan ?? "—"}</td>
                  <td><div className="flex flex-wrap gap-1">{h.entitlements.smtp ? <Badge tone="ok">Email</Badge> : <Badge>No email</Badge>}{h.entitlements.personal && <Badge tone="info">Own SMTP</Badge>}{h.entitlements.analytics && <Badge tone="accent">Analytics</Badge>}</div></td>
                  <td className="text-xs">{h.connections.organisation} organisation · {h.connections.personal} personal</td>
                  <td>{h.connections.total === 0 ? <Badge>Not connected</Badge> : h.connections.failing ? <Badge tone="bad">{h.connections.failing} failing</Badge> : h.connections.connected ? <Badge tone="ok">{h.connections.connected} connected</Badge> : <Badge tone="warn">Not verified</Badge>}</td>
                  <td>{h.last7.accepted}</td>
                  <td className={cx(h.last7.failed > 0 && "text-(--bad)")}>{h.last7.failed}</td>
                  <td>{h.last7.pending}</td>
                </motion.tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <DeliveryLog />

      {form && <ConnectionForm open compact onClose={() => setForm(false)} providers={data.providers} initial={pc ?? (sm ? { ...sm, id: "", name: "Platform mail", provider: "CUSTOM", replyTo: null, hasPassword: false } as Connection : null)} title={pc ? "Edit platform connection" : "Connect the platform's mail server"} onSave={async (b: ConnectionBody) => { const r = await put<{ check?: Check }>("/console/email/platform-smtp", b); mutate(); return r.check; }} />}
      <Modal open={!!check} onClose={() => setCheck(null)} title={check?.ok ? "The connection works" : "The connection does not work"} footer={<Button onClick={() => setCheck(null)}>Close</Button>}>{check && <CheckResult r={check} />}</Modal>
      <Modal open={testOpen} onClose={() => setTestOpen(false)} title="Send a test email" footer={<Button loading={busy === "mail"} disabled={!testTo} onClick={() => run("mail", async () => { const r = await post<{ ok: boolean; error?: string }>("/console/email/platform-smtp/test-email", { to: testTo }); setTestOpen(false); toast(r.ok ? { tone: "ok", text: `The server accepted a test email to ${testTo}. Check that inbox.` } : { tone: "bad", text: r.error ?? "Sending failed" }); })}>Send test</Button>}>
        <Field required label="Send to"><Input type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} autoFocus /></Field>
      </Modal>
    </div>
  );
}

function Row({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <div className="flex items-center justify-between gap-3 text-sm"><span>{label}</span><Toggle checked={checked} onChange={onChange} label={label} /></div>;
}

interface Mail { id: string; organisation: string | null; to: string[]; from: string | null; category: string; templateKey: string | null; subject: string; status: string; attempts: number; error: string | null; smtpResponse: string | null; createdAt: string; sentAt: string | null; deliveredAt: string | null; bouncedAt: string | null; nextAttemptAt: string | null; retry: boolean }
type LogView = "all" | "pending" | "sent" | "failed" | "bounced";

/** Every account e-mail the platform is responsible for, with what the mail server answered. Never the text, a code or a link. */
function DeliveryLog() {
  const toast = useToast();
  const [view, setView] = useState<LogView>("all");
  const [q, setQ] = useState("");
  const [template, setTemplate] = useState("");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<Mail | null>(null);
  const { data, mutate } = useApi<{ total: number; page: number; pageSize: number; items: Mail[] }>(`/console/email/messages?${new URLSearchParams({ status: view, page: String(page), ...(q ? { q } : {}), ...(template ? { template } : {}) })}`, { refreshInterval: 20_000 });
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const retry = async (m: Mail) => { setBusy(m.id); try { const r = await post<{ delivery?: string | null; error?: string | null }>(`/console/email/messages/${m.id}/retry`); toast(r?.delivery === "failed" ? { tone: "bad", text: r.error ?? "The e-mail could not be sent" } : { tone: "ok", text: "Sending again" }); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(null); };
  const when = (l: string, v: string | null) => v && <div><dt className="text-xs muted">{l}</dt><dd>{fmtDateTime(v)}</dd></div>;
  return (
    <section className="card overflow-hidden" id="delivery-log">
      <div className="space-y-4 p-5 pb-3">
        <div className="flex flex-wrap items-center gap-2"><ScrollText className="size-5 text-(--accent)" /><h3 className="font-bold">Email delivery log</h3><span className="text-xs muted">Account emails of the platform. Accepted means that the mail server took the message; Delivered appears only when the provider confirms it.</span></div>
        <div className="flex flex-wrap items-center gap-3">
          <Tabs<LogView> value={view} onChange={(v) => { setView(v); setPage(1); }} tabs={[{ key: "all", label: "All" }, { key: "pending", label: "Pending" }, { key: "sent", label: "Sent" }, { key: "failed", label: "Failed" }, { key: "bounced", label: "Bounced" }]} />
          <div className="relative min-w-52 flex-1"><Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><Input className="ps-9" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Recipient, sender, subject or error" aria-label="Search the delivery log" /></div>
          <Select className="w-56" value={template} onChange={(e) => { setTemplate(e.target.value); setPage(1); }} aria-label="Kind of email"><option value="">Every kind</option>{Object.entries(TEMPLATE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        </div>
      </div>
      {!data ? <Skeleton className="m-5 h-40" /> : !data.items.length ? <Empty icon={<MailCheck className="size-6" />} title={view === "failed" ? "No failed emails" : "No emails here"} text={view === "all" && !q && !template ? "Invitations, codes and password emails appear here as soon as they are sent." : undefined} /> : (
        <div className="overflow-x-auto">
          <table className="tbl text-sm">
            <thead><tr><th>Recipient</th><th>Email</th><th>Organisation</th><th>Status</th><th>Attempts</th><th>Time</th><th /></tr></thead>
            <tbody>{data.items.map((m) => (
              <tr key={m.id}>
                <td className="max-w-56 truncate font-semibold" data-no-translate>{m.to.join(", ")}</td>
                <td className="max-w-72"><button className="block max-w-full truncate text-start hover:text-(--accent)" onClick={() => setOpen(m)}>{m.category}</button>{m.error && !["SENT", "DELIVERED"].includes(m.status) && <div className="truncate text-xs text-(--bad)" title={m.error} data-no-translate>{m.error}</div>}</td>
                <td data-no-translate>{m.organisation ?? "–"}</td><td><MessageStatus s={m.status} /></td><td className="tabular-nums">{m.attempts}</td><td className="whitespace-nowrap text-xs">{fmtDateTime(m.sentAt ?? m.createdAt)}</td>
                <td className="text-end"><div className="flex justify-end gap-1"><Button size="sm" variant="ghost" onClick={() => setOpen(m)}>Details</Button>{m.retry && <Button size="sm" variant="soft" icon={<RotateCcw className="size-3.5" />} loading={busy === m.id} onClick={() => retry(m)}>Try again</Button>}</div></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {data && pages > 1 && <div className="flex items-center justify-end gap-3 border-t p-3 text-sm"><span className="muted">{data.page} / {pages}</span><Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><Button size="sm" variant="ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button></div>}
      <Modal open={!!open} onClose={() => setOpen(null)} title="Email details" footer={<Button onClick={() => setOpen(null)}>Close</Button>}>
        {open && (
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div className="sm:col-span-2"><dt className="text-xs muted">Subject</dt><dd className="font-semibold" data-no-translate>{open.subject}</dd></div>
            <div><dt className="text-xs muted">Recipient</dt><dd className="break-all" data-no-translate>{open.to.join(", ")}</dd></div><div><dt className="text-xs muted">Sender</dt><dd className="break-all" data-no-translate>{open.from ?? "–"}</dd></div>
            <div><dt className="text-xs muted">Organisation</dt><dd data-no-translate>{open.organisation ?? "–"}</dd></div><div><dt className="text-xs muted">Status</dt><dd><MessageStatus s={open.status} /></dd></div>
            {when("Created", open.createdAt)}{when("Accepted by the mail server", open.sentAt)}{when("Delivered", open.deliveredAt)}{when("Bounced", open.bouncedAt)}{when("Next attempt", open.nextAttemptAt)}
            <div><dt className="text-xs muted">Attempts</dt><dd>{open.attempts}</dd></div>
            {open.smtpResponse && <div className="sm:col-span-2"><dt className="text-xs muted">Answer of the mail server</dt><dd className="break-words font-mono text-xs" data-no-translate>{open.smtpResponse}</dd></div>}
            {open.error && <div className="sm:col-span-2"><dt className="text-xs muted">Reason</dt><dd className="break-words text-(--bad)" data-no-translate>{open.error}</dd></div>}
          </dl>
        )}
      </Modal>
    </section>
  );
}

const TEMPLATE_LABEL: Record<string, string> = {
  INVITE_PRIMARY_ADMIN: "Invitation, primary Super Admin", INVITE_SUPER_ADMIN: "Invitation, Super Admin", INVITE_ADMIN: "Invitation, Admin", INVITE_MEMBER: "Invitation, Member", INVITATION_RESENT: "Invitation sent again", INVITATION_EXPIRED: "Invitation expired",
  ACCOUNT_ACTIVATION: "Account activation", PASSWORD_SETUP: "Password setup", FORGOT_PASSWORD: "Password reset", OTP_LOGIN: "Sign-in code", REGISTRATION_RECEIVED: "Request received", EMAIL_VERIFICATION: "Email verification", ACCOUNT_READY: "Account active", ACCOUNT_SUSPENDED: "Account suspended", ACCOUNT_REACTIVATED: "Account active again",
};
