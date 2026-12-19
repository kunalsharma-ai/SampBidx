"use client";
import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, AtSign, KeyRound, Mail, MailCheck, ShieldCheck, UserPlus } from "lucide-react";
import { Button, Field, Tabs } from "@/components/ui";
import { api, post, ApiError } from "@/lib/api";
import { cx } from "@/lib/format";
import { Alert, OtpInput, PasswordInput, finishSignIn, useCountdown } from "./forms";
import type { AuthVariant } from "./AuthShell";

interface Options { usernameLogin: boolean; otpLogin: boolean; publicSignup: boolean; emailCodes: boolean; sso: { sampguard: boolean } }

const SSO_MESSAGES: Record<string, { tone: "bad" | "info"; text: string }> = {
  failed: { tone: "bad", text: "SampGuard sign-in did not complete. Please try again." },
  pending: { tone: "info", text: "Your SampGuard identity is not linked to a SampBidX account yet. We have recorded a request; you will hear from us once it is approved." },
  blocked: { tone: "bad", text: "This account cannot sign in at the moment. Contact your administrator." },
  unavailable: { tone: "bad", text: "SampGuard sign-in is not available right now." },
};

function Remember({ value, onChange, days = 30 }: { value: boolean; onChange: (v: boolean) => void; days?: number }) {
  return (
    <label className="flex cursor-pointer select-none items-center gap-2 text-sm">
      <input type="checkbox" className="size-4 accent-(--accent)" checked={value} onChange={(e) => onChange(e.target.checked)} />
      <span>Remember me</span>
      <span className="text-xs muted">{days === 7 ? "7 days on this device" : "30 days on this device"}</span>
    </label>
  );
}

export function LoginForm({ console: isConsole, variant, heading, sub }: { console?: boolean; variant: AuthVariant; heading: string; sub: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const [opts, setOpts] = useState<Options | null>(null);
  const [tab, setTab] = useState<"password" | "code">("password");
  const [id, setId] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [codeSent, setCodeSent] = useState<{ at: number; msg: string } | null>(null);
  const [code, setCode] = useState("");
  const left = useCountdown(codeSent ? 60 : 0, codeSent?.at);
  const sso = params.get("sso");

  useEffect(() => { if (!isConsole) api<Options>("/auth/options").then(setOpts).catch(() => undefined); }, [isConsole]);
  // Until the Console Admin exists, the Console sign-in sends the visitor to first-run setup.
  useEffect(() => { if (isConsole) api<{ required: boolean }>("/auth/console/setup").then((s) => { if (s.required) router.replace("/console/setup"); }).catch(() => undefined); }, [isConsole, router]);

  const fail = (e: unknown) => { setErr(e instanceof ApiError ? e.message : "Could not sign in. Check your connection and try again."); setBusy(false); };

  async function submitPassword(e: FormEvent) {
    e.preventDefault();
    if (!id.trim() || !password) return setErr(isConsole ? "Enter your password" : "Enter your email or username and your password");
    setBusy(true); setErr(null);
    try {
      const r = await post<{ stage: string }>(isConsole ? "/auth/console/login" : "/auth/login", { email: id, password, remember });
      await finishSignIn(r.stage, !!isConsole, router.push);
    } catch (e) { fail(e); }
  }

  async function sendCode(e?: FormEvent) {
    e?.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(id.trim())) return setErr("Enter the email address of your account");
    setBusy(true); setErr(null);
    try {
      const r = await post<{ message: string }>("/auth/otp/request", { email: id.trim() });
      setCodeSent({ at: Date.now(), msg: r.message }); setCode("");
    } catch (e) { setErr(e instanceof ApiError ? e.message : "Could not send a code"); }
    setBusy(false);
  }

  async function verifyCode(e?: FormEvent) {
    e?.preventDefault();
    if (code.length !== 6) return setErr("Enter all 6 digits");
    setBusy(true); setErr(null);
    try {
      const r = await post<{ stage: string }>("/auth/otp/verify", { email: id.trim(), code, remember });
      await finishSignIn(r.stage, false, router.push);
    } catch (e) { fail(e); setCode(""); }
  }

  const idLabel = isConsole ? "Your Console email" : opts?.usernameLogin === false ? "Email" : "Email or username";
  const forgotHref = `/forgot-password?ws=${variant}`;

  return (
    <div className="space-y-5">
      <div>
        <h1 className={cx("text-2xl font-extrabold tracking-tight sm:text-3xl", isConsole && "font-mono uppercase tracking-wider")}>{heading}</h1>
        <p className="mt-1 text-sm muted">{sub}</p>
      </div>
      {sso && SSO_MESSAGES[sso] && <Alert tone={SSO_MESSAGES[sso].tone}>{SSO_MESSAGES[sso].text}</Alert>}
      {!isConsole && opts?.otpLogin && (
        <Tabs value={tab} onChange={(v) => { setTab(v); setErr(null); }} tabs={[{ key: "password", label: <span className="inline-flex items-center gap-1.5"><KeyRound className="size-3.5" />Password</span> }, { key: "code", label: <span className="inline-flex items-center gap-1.5"><MailCheck className="size-3.5" />Email code</span> }]} />
      )}
      <AnimatePresence mode="wait">
        {tab === "password" || isConsole ? (
          <motion.form key="pw" onSubmit={submitPassword} noValidate className="space-y-4" initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 12 }}>
            <Field label={idLabel}>
              <div className="relative">
                <AtSign className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" />
                <input className="inp w-full ps-9" type={isConsole ? "email" : "text"} autoComplete="username" autoCapitalize="none" spellCheck={false} value={id} onChange={(e) => setId(e.target.value)} autoFocus />
              </div>
            </Field>
            <Field label="Password"><PasswordInput value={password} onChange={setPassword} /></Field>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Remember value={remember} onChange={setRemember} days={isConsole ? 7 : 30} />
              <Link href={forgotHref} className="text-sm font-semibold text-(--accent) underline-offset-4 hover:underline">Forgot password?</Link>
            </div>
            {err && <Alert>{err}</Alert>}
            <Button type="submit" size="lg" className="btn-glow w-full" loading={busy} icon={<ShieldCheck className="size-4" />}>{isConsole ? "Enter Console" : "Sign in securely"}</Button>
          </motion.form>
        ) : !codeSent ? (
          <motion.form key="code1" onSubmit={sendCode} noValidate className="space-y-4" initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 12 }}>
            <p className="text-sm muted">We will e-mail you a 6-digit code. No password needed.</p>
            {opts && !opts.emailCodes && <Alert tone="info">E-mail codes reach you only if your organisation has connected its mail server. If no code arrives, sign in with your password.</Alert>}
            <Field label="Email">
              <div className="relative"><Mail className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><input className="inp w-full ps-9" type="email" autoComplete="email" value={id} onChange={(e) => setId(e.target.value)} autoFocus /></div>
            </Field>
            {err && <Alert>{err}</Alert>}
            <Button type="submit" size="lg" className="btn-glow w-full" loading={busy} icon={<MailCheck className="size-4" />}>Send me a code</Button>
          </motion.form>
        ) : (
          <motion.form key="code2" onSubmit={verifyCode} noValidate className="space-y-4" initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 12 }}>
            <button type="button" onClick={() => { setCodeSent(null); setErr(null); }} className="inline-flex items-center gap-1 text-xs font-semibold muted hover:text-(--text)"><ArrowLeft className="size-3.5" />Change email</button>
            <Alert tone="info">{codeSent.msg}</Alert>
            <OtpInput value={code} onChange={(v) => { setCode(v); setErr(null); }} invalid={!!err} />
            <Remember value={remember} onChange={setRemember} />
            {err && <Alert>{err}</Alert>}
            <Button type="submit" size="lg" className="btn-glow w-full" loading={busy} disabled={code.length !== 6}>Verify and sign in</Button>
            <button type="button" disabled={left > 0 || busy} onClick={() => sendCode()} className="w-full text-center text-xs font-semibold text-(--accent) disabled:text-(--muted)">{left > 0 ? `Send a new code in ${left}s` : "Send a new code"}</button>
          </motion.form>
        )}
      </AnimatePresence>
      {!isConsole && opts?.sso.sampguard && (
        <>
          <div className="flex items-center gap-3 text-xs muted"><span className="h-px flex-1 bg-(--border)" />or<span className="h-px flex-1 bg-(--border)" /></div>
          <a href={`/api/auth/sso/sampguard/start${remember ? "?remember=1" : ""}`} className="auth-chip w-full justify-center py-2.5! text-sm"><ShieldCheck className="size-4 text-(--accent)" />Continue with SampGuard</a>
        </>
      )}
      {!isConsole && (
        <p className="text-center text-sm muted">New to SampBidX? <Link href={`/signup?ws=${variant}`} className="inline-flex items-center gap-1 font-bold text-(--accent) underline-offset-4 hover:underline"><UserPlus className="size-3.5" />Create an account</Link></p>
      )}
      {isConsole && <p className="text-center text-xs muted">Remember me keeps you signed in on this device only. Two-step verification can be turned on in Console Settings.</p>}
    </div>
  );
}
