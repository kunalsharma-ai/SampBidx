"use client";
import { useState } from "react";
import { Eye, EyeOff, Info, LogIn } from "lucide-react";
import { Button, Field, Input, Modal, Select, Textarea, Toggle, errorText, useToast } from "@/components/ui";
import { cx, numLocale } from "@/lib/format";
import { SMTP_ENCRYPTIONS, smtpEncryption, type SmtpProviderPreset } from "@sampbidx/core";
import type { Check, Connection } from "./common";

export interface ConnectionBody {
  name: string; provider: string; host: string; port: number; encryption: string; authEnabled: boolean; username: string | null; password: string | null;
  fromName: string; fromEmail: string; replyTo: string | null; defaultCc: string[]; defaultBcc: string[]; signatureHtml: string | null;
  providerDailyLimit: number; providerPerMinute: number; timeoutSec: number; fallbackOrder?: number | null; scope?: string; workspaceId?: string | null; isDefault?: boolean;
}
export interface OAuthBody { provider: "GOOGLE" | "MICROSOFT"; clientId: string; clientSecret: string | null; tenant: string | null; fromName: string; replyTo: string | null }

const PROVIDER_TINT: Record<string, string> = { GMAIL: "#ea4335", OUTLOOK: "#0078d4", ZOHO: "#e42527", SES: "#ff9900", SENDGRID: "#1a82e2", BREVO: "#0b996e", MAILGUN: "#f06b66", CUSTOM: "#64748b" };

/**
 * Add or edit an SMTP connection. Passwords are write-only: the field is empty when editing and an empty value keeps the stored one.
 * Gmail and Microsoft 365 can instead use the organisation's own Google or Microsoft app (OAuth2).
 */
export function ConnectionForm({
  open, onClose, providers, initial, title, onSave, onOAuth, oauthRedirect, workspaces, allowScope, compact,
}: {
  open: boolean; onClose: () => void; providers: SmtpProviderPreset[]; initial: Connection | null; title: string;
  onSave: (b: ConnectionBody) => Promise<Check | null | undefined>; onOAuth?: (b: ConnectionBody, o: OAuthBody) => Promise<unknown>; oauthRedirect?: string;
  workspaces?: { id: string; name: string }[]; allowScope?: boolean; compact?: boolean;
}) {
  const toast = useToast();
  const c = initial;
  const [f, setF] = useState(() => ({
    name: c?.name ?? "", provider: c?.provider ?? "CUSTOM", host: c?.host ?? "", port: String(c?.port ?? 587), encryption: smtpEncryption(c?.port ?? 587, c?.encryption ?? "STARTTLS") as string, authEnabled: c?.authEnabled ?? true,
    username: c?.username ?? "", password: "", fromName: c?.fromName ?? "", fromEmail: c?.fromEmail ?? "", replyTo: c?.replyTo ?? "", defaultCc: (c?.defaultCc ?? []).join(", "), defaultBcc: (c?.defaultBcc ?? []).join(", "),
    signatureHtml: c?.signatureHtml ?? "", providerDailyLimit: String(c?.providerDailyLimit ?? 0), providerPerMinute: String(c?.providerPerMinute ?? 0), timeoutSec: String(c?.timeoutSec ?? 20),
    fallbackOrder: c?.fallbackOrder ? String(c.fallbackOrder) : "", scope: c?.scope ?? "ORG", workspaceId: c?.workspaceId ?? "",
  }));
  const [method, setMethod] = useState<"PASSWORD" | "OAUTH2">(c?.authType === "OAUTH2" ? "OAUTH2" : "PASSWORD");
  const [o, setO] = useState({ clientId: c?.oauthClientId ?? "", clientSecret: "", tenant: c?.oauthTenant ?? "" });
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const preset = providers.find((p) => p.key === f.provider);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const pick = (key: string) => {
    const p = providers.find((x) => x.key === key);
    if (!p) return;
    setF({ ...f, provider: key, ...(p.host ? { host: p.host, port: String(p.port), encryption: p.encryption } : {}), ...(f.name ? {} : { name: p.name }),
      ...(p.suggestedDailyLimit && f.providerDailyLimit === "0" ? { providerDailyLimit: String(p.suggestedDailyLimit) } : {}), ...(p.suggestedPerMinute && f.providerPerMinute === "0" ? { providerPerMinute: String(p.suggestedPerMinute) } : {}) });
    if (!p.oauth) setMethod("PASSWORD");
  };
  const list = (s: string) => s.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
  const body = (): ConnectionBody => ({
    name: f.name || preset?.name || "SMTP connection", provider: f.provider, host: f.host.trim(), port: Number(f.port), encryption: f.encryption,
    authEnabled: method === "OAUTH2" ? false : f.authEnabled, username: f.username || null, password: f.password || null,
    fromName: f.fromName, fromEmail: f.fromEmail, replyTo: f.replyTo || null, defaultCc: list(f.defaultCc), defaultBcc: list(f.defaultBcc), signatureHtml: f.signatureHtml || null,
    providerDailyLimit: Number(f.providerDailyLimit) || 0, providerPerMinute: Number(f.providerPerMinute) || 0, timeoutSec: Number(f.timeoutSec) || 20,
    ...(allowScope ? { scope: f.scope, workspaceId: f.scope === "WORKSPACE" ? f.workspaceId || null : null, fallbackOrder: f.fallbackOrder ? Number(f.fallbackOrder) : null } : {}),
  });
  const save = async () => {
    setBusy(true); setErrors({});
    try {
      if (method === "OAUTH2" && onOAuth && preset?.oauth) await onOAuth(body(), { provider: preset.oauth, clientId: o.clientId, clientSecret: o.clientSecret || null, tenant: o.tenant || null, fromName: f.fromName, replyTo: f.replyTo || null });
      else {
        // Saving also signs in to the server, so the person learns at once whether the details work.
        const r = await onSave(body());
        if (r) toast(r.ok ? { tone: "ok", text: "Saved. The mail server accepted the sign-in. Send a test email to check delivery." } : { tone: "bad", text: `Saved, but the connection does not work yet. ${r.error ?? ""}` });
      }
      onClose();
    } catch (e) {
      const fields = (e as { fields?: { path: string; message: string }[] }).fields ?? [];
      setErrors(Object.fromEntries(fields.map((x) => [x.path, x.message])));
      toast({ tone: "bad", text: errorText(e) });
    } finally { setBusy(false); }
  };

  return (
    <Modal wide open={open} onClose={onClose} title={title} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} icon={method === "OAUTH2" ? <LogIn className="size-4" /> : undefined} onClick={save}>{method === "OAUTH2" ? `Save and sign in with ${preset?.oauth === "GOOGLE" ? "Google" : "Microsoft"}` : "Save connection"}</Button></>}>
      <div className="space-y-5">
        <div>
          <div className="mb-2 text-sm font-bold">Provider</div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {providers.map((p) => (
              <button key={p.key} type="button" onClick={() => pick(p.key)} className={cx("group relative overflow-hidden rounded-(--radius-sm) border px-3 py-3 text-start text-sm font-bold transition hover:-translate-y-0.5 hover:shadow-md", f.provider === p.key && "border-(--accent) ring-2 ring-(--ring)")}>
                <span className="absolute inset-x-0 top-0 h-1" style={{ background: PROVIDER_TINT[p.key] ?? "var(--accent)" }} />
                {p.name}
                {p.oauth && <span className="mt-0.5 block text-[0.65rem] font-semibold muted">Password or sign-in</span>}
              </button>
            ))}
          </div>
          {preset?.note && <p className="mt-3 flex gap-2 rounded-(--radius-sm) bg-(--surface-2) px-3 py-2 text-xs"><Info className="mt-0.5 size-3.5 shrink-0 text-(--accent)" />{preset.note}</p>}
        </div>

        {preset?.oauth && onOAuth && (
          <div className="flex gap-2 rounded-(--radius-sm) bg-(--surface-2) p-1">
            {(["PASSWORD", "OAUTH2"] as const).map((m) => <button key={m} type="button" onClick={() => setMethod(m)} className={cx("flex-1 rounded-[calc(var(--radius-sm)-2px)] px-3 py-2 text-sm font-semibold transition", method === m ? "bg-(--surface-solid) shadow-sm" : "muted")}>{m === "PASSWORD" ? "Username and app password" : `Sign in with ${preset.oauth === "GOOGLE" ? "Google" : "Microsoft"}`}</button>)}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Connection name" error={errors.name}><Input value={f.name} onChange={set("name")} placeholder="Main bids mailbox" /></Field>
          {allowScope && (
            <Field label="Used by" hint={f.scope === "WORKSPACE" ? "Only this team (and the teams under it) send through it" : "The whole organisation, unless a team has its own"}>
              <Select value={f.scope} onChange={set("scope")} disabled={!!c}><option value="ORG">Whole organisation</option><option value="WORKSPACE">One team</option></Select>
            </Field>
          )}
          {allowScope && f.scope === "WORKSPACE" && (
            <Field label="Team" error={errors.workspaceId}>
              <Select value={f.workspaceId} onChange={set("workspaceId")} disabled={!!c}><option value="">Choose…</option>{workspaces?.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select>
            </Field>
          )}
          {method === "PASSWORD" ? (
            <>
              <Field label="SMTP host" error={errors.host}><Input value={f.host} onChange={set("host")} placeholder="smtp.example.com" /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Port" error={errors.port}><Input type="number" value={f.port} onChange={(e) => setF({ ...f, port: e.target.value, encryption: smtpEncryption(Number(e.target.value), f.encryption) })} /></Field>
                <Field label="Encryption"><Select value={f.encryption} onChange={(e) => setF({ ...f, encryption: e.target.value, ...(e.target.value === "SSL" && ["587", "25", "2525"].includes(f.port) ? { port: "465" } : e.target.value === "STARTTLS" && f.port === "465" ? { port: "587" } : {}) })}>{SMTP_ENCRYPTIONS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</Select></Field>
              </div>
              <div className="flex items-center justify-between rounded-(--radius-sm) border px-3 py-2 sm:col-span-2">
                <div><div className="text-sm font-semibold">Authentication</div><div className="text-xs muted">{preset?.username ? `Username: ${preset.username}` : "Most servers need a username and password"}</div></div>
                <Toggle checked={f.authEnabled} onChange={(v) => setF({ ...f, authEnabled: v })} label="Authentication" />
              </div>
              {f.authEnabled && (
                <>
                  <Field label="Username" error={errors.username}><Input value={f.username} onChange={set("username")} autoComplete="off" data-no-translate /></Field>
                  <Field label="Password or app password" error={errors.password} hint={c?.hasPassword ? "Stored encrypted. Leave empty to keep it." : preset?.password || "Stored encrypted and never shown again"}>
                    <div className="relative"><Input type={show ? "text" : "password"} value={f.password} onChange={set("password")} placeholder={c?.hasPassword ? "••••••••  (stored)" : ""} autoComplete="new-password" /><button type="button" onClick={() => setShow(!show)} className="absolute end-3 top-1/2 -translate-y-1/2 muted" aria-label="Show what I type">{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button></div>
                  </Field>
                </>
              )}
            </>
          ) : (
            <>
              <Field label={preset?.oauth === "GOOGLE" ? "Google OAuth client ID" : "Microsoft application (client) ID"} error={errors.clientId}><Input value={o.clientId} onChange={(e) => setO({ ...o, clientId: e.target.value })} data-no-translate /></Field>
              <Field label="Client secret" error={errors.clientSecret} hint={c?.hasClientSecret ? "Stored encrypted. Leave empty to keep it." : "Stored encrypted and never shown again"}><Input type="password" value={o.clientSecret} onChange={(e) => setO({ ...o, clientSecret: e.target.value })} placeholder={c?.hasClientSecret ? "••••••••  (stored)" : ""} autoComplete="new-password" /></Field>
              {preset?.oauth === "MICROSOFT" && <Field label="Directory (tenant) ID" hint="Leave empty for any work account" error={errors.tenant}><Input value={o.tenant} onChange={(e) => setO({ ...o, tenant: e.target.value })} data-no-translate /></Field>}
              {oauthRedirect && <Field label="Redirect URI to register in your app" hint="Copy this into your Google Cloud or Microsoft Entra app"><Input readOnly value={oauthRedirect} onFocus={(e) => e.target.select()} data-no-translate /></Field>}
            </>
          )}
          <Field label="Sender name" error={errors.fromName}><Input value={f.fromName} onChange={set("fromName")} placeholder="Northwind Bids" /></Field>
          <Field label="Sender email" error={errors.fromEmail} hint={method === "OAUTH2" ? "The account you will sign in with" : undefined}><Input type="email" value={f.fromEmail} onChange={set("fromEmail")} placeholder="bids@yourcompany.com" /></Field>
          <Field label="Reply-to email" error={errors.replyTo}><Input type="email" value={f.replyTo} onChange={set("replyTo")} placeholder="Optional" /></Field>
          {!compact && <Field label="Default CC" error={errors.defaultCc} hint="Added to every email from this connection"><Input value={f.defaultCc} onChange={set("defaultCc")} placeholder="Optional" /></Field>}
          {!compact && <Field label="Default BCC" error={errors.defaultBcc}><Input value={f.defaultBcc} onChange={set("defaultBcc")} placeholder="Optional" /></Field>}
          <Field label="Provider daily limit" hint={preset?.suggestedDailyLimit ? `${preset.name} usually allows about ${preset.suggestedDailyLimit.toLocaleString(numLocale())} a day. 0: no limit set` : "What your provider allows. 0: not set"}><Input type="number" min={0} value={f.providerDailyLimit} onChange={set("providerDailyLimit")} /></Field>
          <Field label="Provider limit per minute" hint="SampBidX waits instead of going over it. 0: not set"><Input type="number" min={0} value={f.providerPerMinute} onChange={set("providerPerMinute")} /></Field>
          <Field label="Timeout (seconds)"><Input type="number" min={5} max={120} value={f.timeoutSec} onChange={set("timeoutSec")} /></Field>
          {allowScope && <Field label="Backup order" hint="Used when the default connection fails. 1 is tried first. Empty: not a backup"><Input type="number" min={1} max={99} value={f.fallbackOrder} onChange={set("fallbackOrder")} /></Field>}
          {!compact && <Field label="Signature (HTML allowed)" className="sm:col-span-2" hint="Added under emails sent through this connection unless the sender has their own"><Textarea value={f.signatureHtml} onChange={set("signatureHtml")} className="min-h-24 font-mono text-xs" placeholder="<p>Best regards,<br>Northwind Bids team</p>" /></Field>}
        </div>
      </div>
    </Modal>
  );
}
