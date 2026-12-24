"use client";
import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Activity, Boxes, Building2, CheckCircle2, Globe2, Lock, MailCheck, MailX, Pencil, PlugZap, Send, ServerCog, ShieldCheck, Trash2, Undo2 } from "lucide-react";
import { Badge, Button, Field, Input, Modal, PageHeader, Skeleton, Toggle, errorText, useToast } from "@/components/ui";
import { del, post, put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cx, timeAgo } from "@/lib/format";
import type { SmtpProviderPreset } from "@sampbidx/core";
import { ConnectionForm, type ConnectionBody } from "./ConnectionForm";
import { ConnectionStatus, Stat, type Connection } from "./common";

interface Settings { personalSmtpAllowed: boolean; tenantPlatformFallback: boolean; maxAttachmentMb: number; blockedExtensions: string[]; maxConfigsPerTenant: number; maxDailyPerTenant: number }
interface Resp {
  module: Record<string, { name: string; enabled: boolean }>;
  plans: { id: string; name: string; smtp: boolean; personal: boolean; analytics: boolean }[];
  settings: Settings; platformConnection: Connection | null; serverMail: boolean; providers: SmtpProviderPreset[];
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
  useEffect(() => { if (data && !s) { setS(data.settings); setBlocked(data.settings.blockedExtensions.join(", ")); } }, [data, s]);
  if (!data || !s) return <div className="space-y-4"><Skeleton className="h-16" /><div className="grid gap-4 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}</div><Skeleton className="h-72" /></div>;
  const run = async (k: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(k);
    try { await fn(); if (ok) toast({ tone: "ok", text: ok }); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(null); }
  };
  const pc = data.platformConnection;
  const saveSettings = () => run("settings", async () => { const r = await put<Settings>("/console/email/settings", { ...s, blockedExtensions: blocked.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean) }); setS(r); }, "Platform email rules saved");
  return (
    <div className="space-y-6">
      <PageHeader title="Email platform" subtitle="Turn the email module on or off, decide which plans include it, set platform limits and run the platform's own mail connection. Client passwords and email content stay private to each client." />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Accepted (7 days)" value={data.totals.accepted.toLocaleString()} sub="All clients" icon={<MailCheck className="size-3.5" />} tone="#22d3ee" />
        <Stat label="Failed (7 days)" value={data.totals.failed.toLocaleString()} icon={<MailX className="size-3.5" />} tone="#f43f5e" />
        <Stat label="Bounced (7 days)" value={data.totals.bounced.toLocaleString()} sub="From provider events" icon={<Undo2 className="size-3.5" />} tone="#f97316" />
        <Stat label="Waiting" value={data.totals.pending.toLocaleString()} sub="Queued, retrying, scheduled" icon={<Activity className="size-3.5" />} tone="#facc15" />
        <Stat label="Platform account emails" value={data.totals.platformAccount.toLocaleString()} sub="Console and sign-up mail" icon={<Globe2 className="size-3.5" />} tone="#a78bfa" />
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

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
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

        <section className="card relative overflow-hidden p-5">
          <div className="absolute -end-10 -top-10 size-40 rounded-full bg-(--accent) opacity-20 blur-3xl" />
          <div className="mb-3 flex items-center gap-2"><ServerCog className="size-5 text-(--accent)" /><h3 className="flex-1 font-bold">Platform connection</h3><ConnectionStatus c={pc} /></div>
          <p className="mb-4 text-xs muted">Sends Console sign-in and password emails, requests for new organisations, and (when allowed above) clients&apos; account emails while their own SMTP is down.{data.serverMail ? " A server-level mail account is also configured as a last resort." : ""}</p>
          {pc ? (
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div className="min-w-0"><dt className="text-xs muted">Sender</dt><dd className="truncate font-semibold" data-no-translate>{pc.fromEmail}</dd></div>
              <div className="min-w-0"><dt className="text-xs muted">Server</dt><dd className="truncate" data-no-translate>{pc.host}:{pc.port}</dd></div>
              <div><dt className="text-xs muted">Password</dt><dd>{pc.hasPassword ? <span className="flex items-center gap-1"><CheckCircle2 className="size-3.5 text-(--ok)" />Stored encrypted</span> : "None"}</dd></div>
              <div><dt className="text-xs muted">Last tested</dt><dd>{pc.lastTestedAt ? timeAgo(pc.lastTestedAt) : "Never"}</dd></div>
              {pc.lastError && <p className="col-span-2 rounded-(--radius-sm) bg-(--surface-2) p-2 text-xs text-(--bad)" data-no-translate>{pc.lastError}</p>}
            </dl>
          ) : <p className="text-sm muted">Not connected. Console password emails cannot be sent until you add one.</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button size="sm" icon={<Pencil className="size-4" />} onClick={() => setForm(true)}>{pc ? "Edit" : "Connect"}</Button>
            {pc && <Button size="sm" variant="soft" icon={<PlugZap className="size-4" />} loading={busy === "test"} onClick={() => run("test", async () => { const r = await post<{ ok: boolean; error?: string }>("/console/email/platform-smtp/test"); toast(r.ok ? { tone: "ok", text: "Connected" } : { tone: "bad", text: r.error ?? "Connection failed" }); })}>Test connection</Button>}
            {pc && <Button size="sm" variant="soft" icon={<Send className="size-4" />} onClick={() => setTestOpen(true)}>Send test email</Button>}
            {pc && <Button size="sm" variant="ghost" icon={<Trash2 className="size-4" />} loading={busy === "del"} onClick={() => run("del", () => del("/console/email/platform-smtp"), "Platform connection removed")}>Remove</Button>}
          </div>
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

      {form && <ConnectionForm open compact onClose={() => setForm(false)} providers={data.providers} initial={pc} title={pc ? "Edit platform connection" : "Connect the platform's mail server"} onSave={async (b: ConnectionBody) => { await put("/console/email/platform-smtp", b); mutate(); }} />}
      <Modal open={testOpen} onClose={() => setTestOpen(false)} title="Send a test email" footer={<Button loading={busy === "mail"} disabled={!testTo} onClick={() => run("mail", async () => { const r = await post<{ ok: boolean; error?: string }>("/console/email/platform-smtp/test-email", { to: testTo }); setTestOpen(false); toast(r.ok ? { tone: "ok", text: `Accepted for ${testTo}` } : { tone: "bad", text: r.error ?? "Sending failed" }); })}>Send test</Button>}>
        <Field label="Send to"><Input type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} autoFocus /></Field>
      </Modal>
    </div>
  );
}

function Row({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <div className="flex items-center justify-between gap-3 text-sm"><span>{label}</span><Toggle checked={checked} onChange={onChange} label={label} /></div>;
}
