"use client";
import { OwnWelcome } from "@/components/features/welcome/OwnChoice";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Laptop, ShieldCheck, Smartphone } from "lucide-react";
import { NotificationPrefs } from "@/components/features/Notifications";
import { Badge, Button, Field, Input, Select, Toggle, errorText, useToast } from "@/components/ui";
import { InfoTip } from "@/components/ui/InfoTip";
import { del, post, put } from "@/lib/api";
import { useApi, useMe } from "@/lib/hooks";
import { fmtDateTime, timeAgo } from "@/lib/format";
import { passwordProblems } from "@sampbidx/core";

type Sessions = { sessions: { id: string; current: boolean; ip: string; userAgent: string; createdAt: string; lastSeenAt: string }[]; history: { at: string; success: boolean; reason: string; ip: string; userAgent: string }[] };

export function AccountPanel({ showThemes = true }: { showThemes?: boolean }) {
  const { data: me, mutate } = useMe();
  const { data: sess, mutate: reload } = useApi<Sessions>("/auth/sessions");
  const toast = useToast();
  const [pw, setPw] = useState({ current: "", next: "" });
  const [busy, setBusy] = useState(false);

  async function changePassword() {
    setBusy(true);
    try {
      await post("/auth/change-password", { currentPassword: pw.current, newPassword: pw.next });
      toast({ tone: "ok", text: "Password changed. Other sessions were signed out." });
      setPw({ current: "", next: "" });
      reload();
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  }
  const prefs = me?.preferences;
  async function savePrefs(p: Partial<NonNullable<typeof prefs>>) {
    await put("/auth/preferences", { ...prefs, ...p });
    mutate();
  }
  useEffect(() => {
    document.documentElement.classList.toggle("anim-off", prefs?.animation === "off");
  }, [prefs?.animation]);

  const problems = pw.next ? passwordProblems(pw.next) : [];
  return (
    <div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="card p-6">
          <h2 className="mb-4 flex items-center gap-2 text-lg font-bold">Change password</h2>
          <div className="space-y-3">
            <Field required label="Current password"><Input type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
            <Field required label="New password" error={problems[0]}><Input type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></Field>
            <Button onClick={changePassword} loading={busy} disabled={!pw.current || !pw.next || problems.length > 0}>Update password</Button>
          </div>
        </section>
        <TwoStepSection />
        <UsernameSection />
        {me && me.level !== "console" && <SampledgeSection />}
        {showThemes && prefs && (
          <section className="card p-6 lg:col-span-2">
            <h2 className="mb-4 flex items-center gap-2 text-lg font-bold">Display <InfoTip id="preferences.theme" /></h2>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Animation"><Select value={prefs.animation} onChange={(e) => savePrefs({ animation: e.target.value as "full" })}><option value="full">Full</option><option value="subtle">Subtle</option><option value="off">Off (reduced motion)</option></Select></Field>
              <Field label="Experience mode"><Select value={prefs.experience} onChange={(e) => savePrefs({ experience: e.target.value })}><option value="beginner">Beginner</option><option value="guided">Guided</option><option value="quick">Quick</option><option value="advanced">Advanced</option></Select></Field>
              <div className="flex items-end gap-3 pb-2"><Toggle checked={prefs.highContrast} onChange={(v) => savePrefs({ highContrast: v })} label="High contrast" /><span className="text-sm">High contrast</span></div>
            </div>
            <p className="mt-4 text-xs muted">Light, dark or system mode, colour palettes, custom colours and language are in the header menus at the top of every page.</p>
          </section>
        )}
        <OwnWelcome />
        <div className="lg:col-span-2"><NotificationPrefs /></div>
        <section className="card p-6 lg:col-span-2">
          <h2 className="mb-4 flex items-center gap-2 text-lg font-bold">Signed-in devices <InfoTip id="auth.sessions" /></h2>
          <ul className="divide-y">
            {sess?.sessions.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                <Laptop className="size-5 muted" />
                <div className="min-w-0 flex-1"><div className="truncate font-medium">{s.userAgent?.slice(0, 80) ?? "Unknown browser"}</div><div className="text-xs muted">{s.ip} · active {timeAgo(s.lastSeenAt)}</div></div>
                {s.current ? <Badge tone="ok">This device</Badge> : <Button size="sm" variant="outline" onClick={async () => { await fetch(`/api/auth/sessions/${s.id}`, { method: "DELETE", headers: { "x-sbx-csrf": "1" } }); reload(); }}>Sign out</Button>}
              </li>
            ))}
          </ul>
          <h3 className="mb-2 mt-6 text-sm font-bold">Recent sign-ins</h3>
          <div className="overflow-x-auto">
            <table className="tbl text-sm"><thead><tr><th>When</th><th>Result</th><th>IP</th></tr></thead>
              <tbody>{sess?.history.map((h, i) => <tr key={i}><td>{fmtDateTime(h.at)}</td><td>{h.success ? <Badge tone="ok">Success</Badge> : <Badge tone="bad">{h.reason?.replace(/_/g, " ")}</Badge>}</td><td className="muted">{h.ip}</td></tr>)}</tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

function MfaOff({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState("");
  const toast = useToast();
  return (
    <div className="flex items-end gap-2">
      <Field required label="Password to turn off" className="flex-1"><Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
      <Button variant="outline" disabled={!pw} onClick={async () => { try { await post("/auth/mfa/disable", { password: pw }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Turn off</Button>
    </div>
  );
}

/** Two-step verification on/off for the signed-in person. Used in My Security and in Console Settings. */
/** A short name for signing in, beside the email. The Console Admin uses it on the Console's own sign-in page. */
const LINKED: Record<string, { tone: "ok" | "bad"; text: string }> = { linked: { tone: "ok", text: "Connected. You can sign in with it from now on." }, taken: { tone: "bad", text: "That account is connected to another SampBidx account already." }, failed: { tone: "bad", text: "The accounts could not be connected." } };
/** Connects the account on the company's identity server, which opens all Samp applications. Not shown while that is switched off. */
function SampledgeSection() {
  const { data, mutate } = useApi<{ available: boolean; name: string; linked: boolean; email: string | null; hasPassword: boolean }>("/auth/sso/sampguard/link"); const toast = useToast();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search), said = LINKED[q.get("sampledge") ?? ""];
    if (said) { toast(said); window.history.replaceState(null, "", window.location.pathname); }
  }, [toast]);
  if (!data || (!data.available && !data.linked)) return null;
  const run = async (f: () => Promise<unknown>) => { setBusy(true); try { await f(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); };
  const connect = () => run(async () => { window.location.assign((await post<{ url: string }>("/auth/sso/sampguard/link")).url); });
  const disconnect = () => run(async () => { await del("/auth/sso/sampguard/link"); await mutate(); toast({ tone: "ok", text: "Disconnected. Your SampBidx password works as before." }); });
  return (
    <section className="card p-6">
      <h2 className="mb-4 flex items-center gap-2 text-lg font-bold" data-no-translate>{data.name}</h2>
      {data.linked ? <div className="space-y-3 text-sm">
        <p>Connected{data.email && <>: <b data-no-translate>{data.email}</b></>}. One sign-in opens every Samp application you have access to.</p>
        {data.hasPassword ? <Button variant="outline" onClick={disconnect} loading={busy}>Disconnect</Button> : <p className="muted">To disconnect it, first choose a password of your own with Forgot password on the sign-in page.</p>}
      </div> : <div className="space-y-3 text-sm">
        <p>Connect it to open every Samp application with one sign-in. Your SampBidx password keeps working.</p>
        <Button onClick={connect} loading={busy}>Connect</Button>
      </div>}
    </section>
  );
}

function UsernameSection() {
  const { data: me, mutate } = useMe(); const toast = useToast();
  const [name, setName] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const value = name ?? me?.username ?? "";
  const save = async () => {
    setBusy(true);
    try { await put("/auth/username", { username: value.trim().toLowerCase() }); await mutate(); setName(null); toast({ tone: "ok", text: value.trim() ? "Username saved" : "Username removed" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  };
  return (
    <section className="card p-6">
      <h2 className="mb-4 flex items-center gap-2 text-lg font-bold">Username</h2>
      <div className="space-y-3">
        <Field label="Username" hint="3 to 32 lowercase letters, numbers, dots, dashes or underscores. You can always sign in with your email too."><Input autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={32} value={value} onChange={(e) => setName(e.target.value)} /></Field>
        <Button onClick={save} loading={busy} disabled={name === null || name.trim().toLowerCase() === (me?.username ?? "")}>Save username</Button>
      </div>
    </section>
  );
}

export function TwoStepSection({ className = "card p-6" }: { className?: string }) {
  const { data: me, mutate } = useMe();
  const toast = useToast();
  const [mfa, setMfa] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  async function startMfa(reset = false) {
    setBusy(true);
    try {
      const r = await post<{ secret: string; otpauthUrl: string }>("/auth/mfa/setup", reset ? { reset: true } : {});
      setMfa({ secret: r.secret, qr: await QRCode.toDataURL(r.otpauthUrl, { margin: 1, width: 200 }) });
      setCode("");
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  }
  async function confirmMfa() {
    setBusy(true);
    try {
      await post("/auth/mfa/confirm", { code });
      toast({ tone: "ok", text: "Two-step verification is on" });
      setMfa(null); setCode("");
      mutate();
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  }
  return (
    <section className={className}>
      <h2 className="mb-1 flex items-center gap-2 text-lg font-bold"><ShieldCheck className="size-5 text-(--ok)" />Two-step verification <InfoTip id="auth.mfa" /></h2>
      <p className="mb-1 text-sm muted">Status: {me?.mfaEnabled ? <Badge tone="ok">On</Badge> : <Badge tone="warn">Off</Badge>}</p>
      <p className="mb-4 text-xs muted">Optional. When on, sign-in asks for a 6-digit code from an authenticator app after your password.</p>
      {!me?.mfaEnabled && !mfa && <Button icon={<Smartphone className="size-4" />} loading={busy} onClick={() => startMfa()}>Set up with an authenticator app</Button>}
      {mfa && !me?.mfaEnabled && (
        <div className="flex flex-wrap items-start gap-5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={mfa.qr} alt="QR code for your authenticator app" className="rounded-xl bg-white p-2" width={180} height={180} />
          <div className="min-w-48 flex-1 space-y-3">
            <p className="text-sm">Scan the code, or enter this key: <code className="break-all rounded bg-(--surface-2) px-1.5 py-0.5 text-xs" data-no-translate>{mfa.secret}</code></p>
            <p className="text-xs muted">Enter the 6-digit code your app shows for SampBidX now. It changes every 30 seconds. If you scanned an earlier SampBidX code, delete that entry in the app first.</p>
            <Field required label="6-digit code"><Input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} maxLength={8} /></Field>
            <div className="flex flex-wrap gap-2">
              <Button onClick={confirmMfa} loading={busy} disabled={code.length < 6}>Turn on</Button>
              <Button variant="outline" disabled={busy} onClick={() => startMfa(true)}>Show a new QR code</Button>
              <Button variant="ghost" disabled={busy} onClick={() => { setMfa(null); setCode(""); }}>Cancel</Button>
            </div>
          </div>
        </div>
      )}
      {me?.mfaEnabled && <MfaOff onDone={mutate} />}
    </section>
  );
}
