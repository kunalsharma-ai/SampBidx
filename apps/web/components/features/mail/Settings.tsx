"use client";
import { useState } from "react";
import { motion } from "motion/react";
import { Building2, CheckCircle2, EyeOff, KeyRound, Lock, PauseCircle, Plus, Settings2, XCircle } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Select, Toggle, errorText, useToast } from "@/components/ui";
import { post, put } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { RichEditor } from "./Composer";
import { ConnectionCard, useOAuthReturn } from "./Connections";
import { ConnectionForm, type ConnectionBody, type OAuthBody } from "./ConnectionForm";
import { ConnectionStatus, QuotaBar, type Connection, type Overview, type Check } from "./common";
import { uploadFiles, fileUrl } from "@/lib/upload";

const MODE_TEXT: Record<string, string> = {
  ORG_ONLY: "Your email goes through your organisation's SMTP.",
  PERSONAL: "Your email goes through your own SMTP. The organisation's SMTP is the backup.",
  CHOOSE: "You choose organisation or your own SMTP, by default below or for each email.",
};
const FEATURE_TEXT: Record<string, string> = { compose: "Send email", schedule: "Schedule email", attachments: "Attach files", templates: "Own templates", history: "Email history" };

/** "Email & SMTP settings" for each person: organisation status, own connections (when allowed), signature, reply-to, preferences and limits. */
export function MySettings({ ov, reload }: { ov: Overview; reload: () => void }) {
  const p = ov.policy;
  const member = ov.level !== "super";
  const [form, setForm] = useState<{ open: boolean; c: Connection | null }>({ open: false, c: null });
  useOAuthReturn(reload);
  const save = async (b: ConnectionBody) => { const r = form.c ? await put<{ check?: Check }>(`/smtp/configs/${form.c.id}`, b) : await post<{ check?: Check }>("/smtp/configs", { ...b, scope: "USER" }); reload(); return r.check; };
  const oauth = async (b: ConnectionBody, o: OAuthBody) => {
    const c = form.c ?? (await post<Connection>("/smtp/configs", { ...b, scope: "USER", authEnabled: false }));
    await put(`/smtp/configs/${c.id}/oauth`, o);
    const r = await post<{ url: string }>(`/smtp/configs/${c.id}/oauth/start`);
    window.location.href = r.url;
  };
  const org = ov.organisation;
  return (
    <div className="space-y-6">
      {p.suspended && <div className="flex items-center gap-3 rounded-(--radius) border border-(--warn) bg-(--surface-2) p-4 text-sm"><PauseCircle className="size-5 shrink-0 text-(--warn)" />{p.suspended}</div>}
      {member && (
        <div className="grid gap-6 lg:grid-cols-2">
          <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="card p-5">
            <div className="mb-3 flex items-center gap-2"><Building2 className="size-5 text-(--accent)" /><h3 className="flex-1 font-bold">Organisation SMTP</h3><ConnectionStatus c={org} /></div>
            {org ? (
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div><dt className="text-xs muted">Sender</dt><dd className="truncate font-semibold" data-no-translate>{org.fromName} &lt;{org.fromEmail}&gt;</dd></div>
                <div><dt className="text-xs muted">Last tested</dt><dd>{org.lastTestedAt ? timeAgo(org.lastTestedAt) : "Never"}</dd></div>
                {org.hidden ? <div className="col-span-2 flex items-center gap-2 rounded-(--radius-sm) bg-(--surface-2) p-2.5 text-xs"><EyeOff className="size-4 shrink-0" />Server, username and password are managed by your Super Admin and are not shown.</div>
                  : <><div><dt className="text-xs muted">Server</dt><dd data-no-translate>{org.host}:{org.port} · {org.encryption}</dd></div><div><dt className="text-xs muted">Sign-in</dt><dd className="flex items-center gap-1"><Lock className="size-3.5" />Managed by your Super Admin</dd></div></>}
              </dl>
            ) : <p className="text-sm muted">A Super Admin has not connected an SMTP yet. Emails wait until it does.</p>}
          </motion.section>
          <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="card p-5">
            <div className="mb-3 flex items-center gap-2"><Settings2 className="size-5 text-(--accent)" /><h3 className="font-bold">What you can do</h3></div>
            <p className="mb-3 text-sm">{MODE_TEXT[p.mode]}</p>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(p.features).map(([k, v]) => <Badge key={k} tone={v ? "ok" : "neutral"}>{v ? <CheckCircle2 className="size-3" /> : <XCircle className="size-3" />}{FEATURE_TEXT[k] ?? k}</Badge>)}
              <Badge tone={p.canConfigurePersonal ? "ok" : "neutral"}>{p.canConfigurePersonal ? <CheckCircle2 className="size-3" /> : <XCircle className="size-3" />}Own SMTP</Badge>
            </div>
            <div className="mt-4 space-y-3 border-t pt-4">
              {p.limits.perUserDaily > 0 && <QuotaBar label="Sent by you today" used={ov.usage.mineToday} limit={p.limits.perUserDaily} />}
              {p.limits.perWorkspaceDaily > 0 && <QuotaBar label="Sent by your team today" used={ov.usage.workspaceToday} limit={p.limits.perWorkspaceDaily} />}
              <QuotaBar label="Organisation today" used={ov.usage.orgToday} limit={p.limits.daily} />
              <p className="text-xs muted">Up to {p.limits.maxRecipients} recipients and {p.limits.maxAttachmentMb} MB of attachments per email.</p>
            </div>
          </motion.section>
        </div>
      )}

      {member && (
        <section>
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <div className="flex-1"><h3 className="flex items-center gap-2 font-bold"><KeyRound className="size-5 text-(--accent)" />My own SMTP</h3><p className="text-xs muted">Send from your own mailbox. The password is encrypted and only used to send your email.</p></div>
            {p.canConfigurePersonal && p.canEditPersonal && <Button icon={<Plus className="size-4" />} onClick={() => setForm({ open: true, c: null })}>Connect my SMTP</Button>}
          </div>
          {!p.canConfigurePersonal ? (
            <Empty icon={<Lock className="size-6" />} title="Not allowed for you" text={ov.personal.length ? "Your Super Admin sends all email through the organisation's SMTP now. Your connection is kept but not used." : "Your Super Admin sends all email through the organisation's SMTP."} />
          ) : ov.personal.length === 0 ? (
            <Empty icon={<KeyRound className="size-6" />} title="No own SMTP yet" text={p.canEditPersonal ? "Connect Gmail, Microsoft 365, Zoho or any SMTP server." : "Your Super Admin allows own SMTP but not changes to it. Ask them to connect it."} />
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {ov.personal.map((c) => <ConnectionCard key={c.id} c={c} mode="member" reload={reload} canEdit={p.canEditPersonal} canDelete={p.canDeletePersonal} onEdit={() => setForm({ open: true, c })} />)}
            </div>
          )}
        </section>
      )}

      <Preferences ov={ov} reload={reload} />
      {form.open && <ConnectionForm open compact onClose={() => setForm({ open: false, c: null })} providers={ov.providers} initial={form.c} title={form.c ? `Edit ${form.c.name}` : "Connect my SMTP"} onSave={save} onOAuth={oauth} oauthRedirect={ov.oauth.redirectUri} />}
    </div>
  );
}

function Preferences({ ov, reload }: { ov: Overview; reload: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ source: ov.settings.source ?? "ORG", signatureHtml: ov.settings.signatureHtml ?? "", replyTo: ov.settings.replyTo ?? "", confirmBeforeSend: ov.settings.confirmBeforeSend ?? true, copyToMe: ov.settings.copyToMe ?? false });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await put("/mail/settings", { ...f, signatureHtml: f.signatureHtml.replace(/<[^>]+>/g, "").trim() || /<img/i.test(f.signatureHtml) ? f.signatureHtml : null, replyTo: f.replyTo || null }); reload(); toast({ tone: "ok", text: "Saved" }); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(false); }
  };
  const image = async (file: File) => { try { const [u] = await uploadFiles([file], "email"); return fileUrl(u.id); } catch (e) { toast({ tone: "bad", text: errorText(e) }); return null; } };
  return (
    <section className="card p-5">
      <h3 className="mb-1 font-bold">My email preferences</h3>
      <p className="mb-4 text-xs muted">Your signature is added under the emails you write. Without one, the connection&apos;s signature is used.</p>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div><div className="mb-1.5 text-sm font-semibold">Signature</div><RichEditor html={f.signatureHtml} onChange={(h) => setF((x) => ({ ...x, signatureHtml: h }))} onImage={image} /></div>
        <div className="space-y-4">
          <Field label="Reply-to address" hint="Replies go here instead of the sender address"><Input type="email" value={f.replyTo} onChange={(e) => setF({ ...f, replyTo: e.target.value })} placeholder="Optional" /></Field>
          {ov.policy.mode === "CHOOSE" && (
            <Field label="Send through by default"><Select value={f.source} onChange={(e) => setF({ ...f, source: e.target.value as "ORG" | "PERSONAL" })}><option value="ORG">Organisation SMTP</option><option value="PERSONAL">My own SMTP</option></Select></Field>
          )}
          <div className="flex items-center justify-between gap-3 text-sm"><span>Ask before sending</span><Toggle checked={f.confirmBeforeSend} onChange={(v) => setF({ ...f, confirmBeforeSend: v })} label="Ask before sending" /></div>
          <div className="flex items-center justify-between gap-3 text-sm"><span>Send me a hidden copy<span className="block text-xs muted">So that sent e-mails are also in your own mailbox. The client does not see it.</span></span><Toggle checked={f.copyToMe} onChange={(v) => setF({ ...f, copyToMe: v })} label="Send me a hidden copy" /></div>
          <Button loading={busy} onClick={save}>Save preferences</Button>
        </div>
      </div>
    </section>
  );
}
