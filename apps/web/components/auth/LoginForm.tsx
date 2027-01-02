"use client";
import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, AtSign, Lock, LogIn, Mail, MailCheck, ShieldCheck, UserRound } from "lucide-react";
import { api, post, ApiError } from "@/lib/api";
import { leaveFor, startFor } from "@/lib/routing";
import type { Me } from "@/lib/types";
import { AuthButton, AuthField, CapsNote, EyeButton, useAwake, useCapsLock } from "./fields";
import { Alert, Entering, OtpInput, finishSignIn, useCountdown } from "./forms";

interface Options { usernameLogin: boolean; otpLogin: boolean; publicSignup: boolean; emailCodes: boolean; sso: SignInOptions }

/** Sign-in through the company's identity server. The server names it and its buttons. */
export interface SignInOptions { sampguard: boolean; name: string; buttons: { id: string; name: string }[]; /** The registration of the Sampledge website, once it is in use */ registerUrl: string | null }
export const SSO_START = "/api/auth/sso/sampguard/start";
export function SampledgeButtons({ sso, remember = false, email }: { sso: SignInOptions; remember?: boolean; email?: string }) {
  const href = (provider?: string) => { const q = new URLSearchParams({ ...(remember ? { remember: "1" } : {}), ...(provider ? { provider } : {}), ...(email ? { login_hint: email } : {}) }).toString(); return `${SSO_START}${q ? `?${q}` : ""}`; };
  return <div className="space-y-2">{[{ id: "", name: sso.name }, ...sso.buttons].map((b) => <a key={b.id} href={href(b.id)} className="px-other"><ShieldCheck className="size-4" aria-hidden /><span>Continue with</span> <span data-no-translate>{b.name}</span></a>)}</div>;
}

const NOTICES: Record<string, { tone: "bad" | "info"; text: string }> = {
  ended: { tone: "info", text: "Your session has ended. Sign in again to go on where you left off." },
  failed: { tone: "bad", text: "The sign-in did not complete. Please try again." },
  pending: { tone: "info", text: "Your SampGuard identity is not linked to a SampBidX account yet. We have recorded a request; you will hear from us once it is approved." },
  blocked: { tone: "bad", text: "This account cannot sign in at the moment. Contact your administrator." },
  unavailable: { tone: "bad", text: "This way to sign in is not available right now." },
};

function Remember({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return <label className="af-check"><input type="checkbox" name="remember" checked={value} onChange={(e) => onChange(e.target.checked)} /><i aria-hidden /><span>Remember me</span></label>;
}

export function LoginForm({ console: isConsole = false, heading, sub, onSignup }: { console?: boolean; heading: string; sub: string; /** Opens the sign-up on the same page */ onSignup?: () => void }) {
  const router = useRouter();
  const awake = useAwake(); const caps = useCapsLock();
  // The two fields keep their own text. A password manager may fill them before the page is ready, and that must never be lost.
  const idRef = useRef<HTMLInputElement>(null), pwRef = useRef<HTMLInputElement>(null);
  const running = useRef(false);
  const [opts, setOpts] = useState<Options | null>(null);
  const [way, setWay] = useState<"password" | "code">("password");
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<{ n: number; text: string; field?: "id" | "pw" } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [codeSent, setCodeSent] = useState<{ at: number; msg: string } | null>(null);
  const [code, setCode] = useState("");
  const left = useCountdown(codeSent ? 60 : 0, codeSent?.at);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setNotice(q.get("ended") ? "ended" : q.get("sso"));
    if (window.matchMedia("(pointer: fine)").matches && (!document.activeElement || document.activeElement === document.body)) (idRef.current?.value ? pwRef : idRef).current?.focus();
    // Somebody who is still signed in goes straight in, and never has to type anything again.
    let on = true;
    const enterIfOpen = () => api<Me>("/auth/me").then((me) => { if (on && !running.current && me.stage === "FULL" && (me.level === "console") === isConsole) leaveFor(startFor(me)); }).catch(() => undefined);
    void enterIfOpen();
    const back = (e: PageTransitionEvent) => { if (e.persisted) { running.current = false; setBusy(false); setDone(false); void enterIfOpen(); } };
    window.addEventListener("pageshow", back);
    if (isConsole) api<{ required: boolean }>("/auth/console/setup").then((s) => { if (on && s.required) router.replace("/console/setup"); }).catch(() => undefined); // Until the Console Admin exists
    else api<Options>("/auth/options").then((o) => on && setOpts(o)).catch(() => undefined);
    return () => { on = false; window.removeEventListener("pageshow", back); };
  }, [isConsole, router]);

  const fail = (text: string, field?: "id" | "pw") => setErr((x) => ({ n: (x?.n ?? 0) + 1, text, field }));
  /** One request at a time, however often the button or Enter is pressed. */
  async function signIn(request: () => Promise<{ stage: string }>) {
    if (running.current) return;
    running.current = true; setBusy(true); setErr(null); setNotice(null);
    try {
      const r = await request();
      if (r.stage === "FULL") setDone(true);
      await finishSignIn(r.stage, isConsole);
    } catch (e) {
      running.current = false; setBusy(false); setDone(false); setCode("");
      fail(e instanceof ApiError ? (e.status === 0 && /change was saved/.test(e.message) ? "The connection was interrupted. Check your network and try again." : e.message) : "Could not sign in. Check your connection and try again.");
      if (e instanceof ApiError && e.status === 401) pwRef.current?.select();
    }
  }

  function submitPassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const id = idRef.current?.value.trim() ?? "", password = pwRef.current?.value ?? "";
    if (!id) { idRef.current?.focus(); return fail(isConsole ? "Enter your username" : "Enter your username or email", "id"); }
    if (!password) { pwRef.current?.focus(); return fail("Enter your password", "pw"); }
    void signIn(() => post0(isConsole ? "/auth/console/login" : "/auth/login", { email: id, password, remember }));
  }
  const post0 = (path: string, body: unknown) => api<{ stage: string }>(path, { method: "POST", body, timeout: 20_000 });

  async function sendCode(e?: FormEvent) {
    e?.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return fail("Enter the email address of your account", "id");
    setBusy(true); setErr(null);
    try { const r = await post<{ message: string }>("/auth/otp/request", { email: email.trim() }); setCodeSent({ at: Date.now(), msg: r.message }); setCode(""); }
    catch (x) { fail(x instanceof ApiError ? x.message : "Could not send a code"); }
    setBusy(false);
  }
  function verifyCode(e?: FormEvent) {
    e?.preventDefault();
    if (code.length !== 6) return fail("Enter all 6 digits");
    void signIn(() => post0("/auth/otp/verify", { email: email.trim(), code, remember }));
  }
  const switchWay = (w: "password" | "code") => { if (w === "code") { const typed = idRef.current?.value ?? ""; if (typed.includes("@")) setEmail(typed); } setErr(null); setCodeSent(null); setWay(w); };
  const n = notice ? NOTICES[notice] : null;
  const error = err && <div key={err.n} className="px-shake"><Alert>{err.text}</Alert></div>;

  return (
    <div className="px-form" data-busy={busy || undefined}>
      <Entering on={done} title={isConsole ? "Access confirmed" : "You are signed in"} text={isConsole ? "Opening the Console" : "Opening your workspace"} />
      <div className="px-title"><h1>{heading}</h1><p>{sub}</p></div>
      {n && <Alert tone={n.tone}>{n.text}</Alert>}
      {way === "password" ? (
        <form method="post" onSubmit={submitPassword} noValidate className="space-y-4">
          <AuthField ref={idRef} name="username" label={isConsole ? "Username" : opts?.usernameLogin === false ? "Email" : "Username or email"} icon={<UserRound />} type="text" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-invalid={err?.field === "id" || undefined} suppressHydrationWarning />
          <AuthField ref={pwRef} name="password" label="Password" icon={<Lock />} type={show ? "text" : "password"} autoComplete="current-password" aria-invalid={err?.field === "pw" || undefined} suppressHydrationWarning
            note={<CapsNote on={caps.on} />} trailing={<EyeButton shown={show} onToggle={() => setShow((s) => !s)} />} {...caps.props} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Remember value={remember} onChange={setRemember} />
            <Link href={isConsole ? "/forgot-password?ws=console" : "/forgot-password"} className="px-link">Forgot password?</Link>
          </div>
          {error}
          <AuthButton type="submit" disabled={!awake} busy={busy} done={done} icon={<LogIn />}>{done ? "Welcome" : busy ? "Checking your details" : "Login"}</AuthButton>
        </form>
      ) : !codeSent ? (
        <form onSubmit={sendCode} noValidate className="space-y-4">
          <p className="text-sm muted">We will e-mail you a 6-digit code. No password needed.</p>
          {opts && !opts.emailCodes && <Alert tone="info">E-mail codes reach you only if your organisation has connected its mail server. If no code arrives, sign in with your password.</Alert>}
          <AuthField label="Email" icon={<AtSign />} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          {error}
          <AuthButton type="submit" busy={busy} icon={<MailCheck />}>Send me a code</AuthButton>
        </form>
      ) : (
        <form onSubmit={verifyCode} noValidate className="space-y-4">
          <button type="button" onClick={() => { setCodeSent(null); setErr(null); }} className="px-link inline-flex items-center gap-1"><ArrowLeft className="size-3.5" />Change email</button>
          <Alert tone="info">{codeSent.msg}</Alert>
          <OtpInput value={code} onChange={(v) => { setCode(v); setErr(null); }} invalid={!!err} />
          <Remember value={remember} onChange={setRemember} />
          {error}
          <AuthButton type="submit" busy={busy} done={done} disabled={code.length !== 6}>Verify and sign in</AuthButton>
          <button type="button" disabled={left > 0 || busy} onClick={() => sendCode()} className="px-link w-full text-center">{left > 0 ? `Send a new code in ${left}s` : "Send a new code"}</button>
        </form>
      )}
      {!isConsole && <>
        <div className="flex min-h-6 flex-wrap items-center justify-center gap-x-5 gap-y-2">
          {opts?.otpLogin && <button type="button" onClick={() => switchWay(way === "password" ? "code" : "password")} className="px-link inline-flex items-center gap-1.5">{way === "password" ? <><Mail className="size-4" />Sign in with an email code</> : <><Lock className="size-4" />Sign in with your password</>}</button>}
        </div>
        {opts?.sso.sampguard && <SampledgeButtons sso={opts.sso} remember={remember} />}
        <div className="px-switch"><span>New to SampBidx?</span> {opts?.sso.registerUrl ? <a href={opts.sso.registerUrl}>Create a free account</a> : onSignup ? <a href="/signup" onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); onSignup(); }}>Create a free account</a> : <Link href="/signup">Create a free account</Link>}</div>
      </>}
    </div>
  );
}
