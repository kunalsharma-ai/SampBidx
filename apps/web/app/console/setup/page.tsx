"use client";
import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import QRCode from "qrcode";
import { ArrowLeft, ArrowRight, CheckCircle2, KeyRound, Mail, ShieldCheck, Smartphone, Terminal, User } from "lucide-react";
import { Button, Field } from "@/components/ui";
import { api, post, ApiError } from "@/lib/api";
import { Mark } from "@/components/brand/Logo";
import { AuthShell } from "@/components/auth/AuthShell";
import { Alert, GREET_FLAG, OtpInput, PasswordInput, StrengthMeter } from "@/components/auth/forms";
import type { Me } from "@/lib/types";

const STEPS = ["Setup code", "Your details", "Two-step", "Done"];
type Status = { required: boolean; consoleEmails?: string[] };

/**
 * First-run Console Admin setup. Open only while no Console Admin exists, plus the two-step step for a
 * Console Admin who is signed in but has not turned two-step on yet. Closes for good after that.
 */
export default function ConsoleSetup() {
  const router = useRouter();
  const [state, setState] = useState<"loading" | "open" | "closed">("loading");
  const [step, setStep] = useState(0);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [mfa, setMfa] = useState<{ secret: string; qr: string } | null>(null);
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});

  useEffect(() => {
    (async () => {
      const me = await api<Me>("/auth/me").catch(() => null);
      if (me?.level === "console" && me.stage === "MFA_SETUP") { setState("open"); setStep(2); return; }
      if (me?.level === "console" && me.stage === "FULL") { router.replace("/console"); return; }
      const s = await api<Status>("/auth/console/setup").catch(() => ({ required: false }) as Status);
      if (s.consoleEmails?.length === 1) setEmail(s.consoleEmails[0]);
      setState(s.required ? "open" : "closed");
    })();
  }, [router]);

  useEffect(() => {
    if (step !== 2 || mfa) return;
    post<{ secret: string; otpauthUrl: string }>("/auth/mfa/setup")
      .then(async (r) => setMfa({ secret: r.secret, qr: await QRCode.toDataURL(r.otpauthUrl, { margin: 1, width: 220 }) }))
      .catch((e) => setErr(e instanceof ApiError ? e.message : "Could not start two-step setup"));
  }, [step, mfa]);

  const fail = (e: unknown) => {
    if (e instanceof ApiError) {
      const f = Object.fromEntries(e.fields.map((x) => [x.path, x.message]));
      setFieldErr(f);
      if (f.code) setStep(0);
      setErr(e.status === 410 ? "Setup is already complete. Sign in on the Console sign-in page." : e.fields.length ? e.fields.map((x) => x.message).join(". ") : e.message);
      if (e.status === 410) setState("closed");
    } else setErr("Something went wrong. Check your connection and try again.");
  };

  const next = (e: FormEvent) => {
    e.preventDefault();
    if (code.replace(/[^0-9a-z]/gi, "").length < 16) return setErr("Enter the full setup code from the API log");
    setErr(null); setFieldErr({}); setStep(1);
  };

  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return setErr("Enter your full name");
    if (pw !== pw2) return setErr("The passwords do not match");
    setBusy(true); setErr(null); setFieldErr({});
    try {
      await post<{ stage: string }>("/auth/console/setup", { code, name, email, password: pw, confirmPassword: pw2 });
      setPw(""); setPw2(""); setStep(2);
    } catch (e) { fail(e); }
    setBusy(false);
  };

  const confirm = async (e?: FormEvent) => {
    e?.preventDefault();
    if (otp.length !== 6) return setErr("Enter all 6 digits");
    setBusy(true); setErr(null);
    try {
      await post("/auth/mfa/confirm", { code: otp });
      setStep(3);
      sessionStorage.setItem(GREET_FLAG, String(Date.now()));
      setTimeout(() => router.push("/console"), 1600);
    } catch (e) { fail(e); setOtp(""); }
    setBusy(false);
  };

  return (
    <AuthShell variant="console">
      {state === "loading" && <div className="h-64 animate-pulse rounded-(--radius) bg-(--surface-2)" />}
      {state === "closed" && (
        <div className="space-y-4">
          <h1 className="font-mono text-2xl font-extrabold uppercase tracking-wider">Setup complete</h1>
          <p className="text-sm muted">A Console Admin already exists, so this setup page is closed for good.</p>
          <Link href="/console/login"><Button size="lg" className="w-full" icon={<ShieldCheck className="size-4" />}>Go to Console sign-in</Button></Link>
        </div>
      )}
      {state === "open" && (
        <div>
          <h1 className="font-mono text-2xl font-extrabold uppercase tracking-wider">Console setup</h1>
          <p className="mt-1 text-sm muted">Create the SampBidX Console Admin. This page is available only until the Console Admin exists.</p>
          <div className="my-5 flex items-center gap-2" aria-label={`Step ${step + 1} of 4`}>
            {STEPS.map((s, i) => (
              <div key={s} className="flex flex-1 items-center gap-2" title={s}>
                <span className="step-dot" data-state={i < step ? "done" : i === step ? "current" : "todo"}>{i < step ? "✓" : i + 1}</span>
                {i < STEPS.length - 1 && <span className="h-0.5 flex-1 rounded" style={{ background: i < step ? "var(--accent)" : "var(--border)" }} />}
              </div>
            ))}
          </div>
          <AnimatePresence mode="wait">
            <motion.div key={step} initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.25 }}>
              {step === 0 && (
                <form onSubmit={next} noValidate className="space-y-4">
                  <Alert tone="info">
                    <span className="flex gap-2"><Terminal className="mt-0.5 size-4 shrink-0" /><span>The API printed a one-time setup code in its log when it started. It looks like <code className="font-mono">SETUP-XXXX-XXXX-XXXX-XXXX</code>. Restarting the API prints a new code.</span></span>
                  </Alert>
                  <Field label="One-time setup code" error={fieldErr.code}>
                    <input className="inp w-full font-mono uppercase tracking-wider" autoComplete="off" autoCapitalize="characters" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} placeholder="SETUP-XXXX-XXXX-XXXX-XXXX" autoFocus />
                  </Field>
                  {err && <Alert>{err}</Alert>}
                  <Button type="submit" size="lg" className="btn-glow w-full" icon={<ArrowRight className="size-4" />}>Continue</Button>
                </form>
              )}
              {step === 1 && (
                <form onSubmit={create} noValidate className="space-y-4">
                  <button type="button" onClick={() => { setStep(0); setErr(null); }} className="inline-flex items-center gap-1 text-xs font-semibold muted hover:text-(--text)"><ArrowLeft className="size-3.5" />Change setup code</button>
                  <Field label="Full name" error={fieldErr.name}>
                    <div className="relative"><User className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><input className="inp w-full ps-9" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></div>
                  </Field>
                  <Field label="Console email" error={fieldErr.email} hint="Only the authorised Console email can be used.">
                    <div className="relative"><Mail className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><input className="inp w-full ps-9" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
                  </Field>
                  <Field label="Password"><PasswordInput value={pw} onChange={setPw} autoComplete="new-password" invalid={!!fieldErr.password} /></Field>
                  <StrengthMeter password={pw} context={[email.split("@")[0], ...name.split(/\s+/)]} />
                  <Field label="Confirm password"><PasswordInput value={pw2} onChange={setPw2} autoComplete="new-password" invalid={!!pw2 && pw2 !== pw} /></Field>
                  {err && <Alert>{err}</Alert>}
                  <Button type="submit" size="lg" className="btn-glow w-full" loading={busy} icon={<KeyRound className="size-4" />}>Create Console Admin</Button>
                </form>
              )}
              {step === 2 && (
                <form onSubmit={confirm} noValidate className="space-y-4">
                  <div className="flex items-center gap-3">
                    <div className="grid size-11 place-items-center rounded-2xl bg-[linear-gradient(135deg,#22d3ee,#6366f1)] text-white"><Smartphone className="size-5" /></div>
                    <div><div className="font-bold">Turn on two-step verification</div><p className="text-sm muted">Required for the Console. Scan the code with an authenticator app.</p></div>
                  </div>
                  {mfa ? (
                    <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={mfa.qr} alt="QR code for your authenticator app" className="rounded-xl bg-white p-2" width={168} height={168} />
                      <p className="text-xs muted">Can&apos;t scan? Enter this key in the app:<br /><code className="mt-1 inline-block break-all rounded bg-(--surface-2) px-1.5 py-0.5 font-mono text-xs text-(--text)" data-no-translate>{mfa.secret}</code></p>
                    </div>
                  ) : <div className="mx-auto size-40 animate-pulse rounded-xl bg-(--surface-2)" />}
                  <OtpInput value={otp} onChange={(v) => { setOtp(v); setErr(null); }} invalid={!!err} autoFocus={false} />
                  {err && <Alert>{err}</Alert>}
                  <Button type="submit" size="lg" className="btn-glow w-full" loading={busy} disabled={otp.length !== 6 || !mfa} icon={<ShieldCheck className="size-4" />}>Confirm and open the Console</Button>
                </form>
              )}
              {step === 3 && (
                <div className="space-y-5 text-center">
                  <motion.div initial={{ scale: 0.6, rotate: -10 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 160, damping: 12 }} className="relative mx-auto grid size-24 place-items-center">
                    <span className="absolute inset-0 rounded-full" style={{ background: "radial-gradient(circle, color-mix(in srgb, var(--ok) 35%, transparent), transparent 70%)" }} />
                    <Mark size={64} animated />
                  </motion.div>
                  <div><div className="flex items-center justify-center gap-2 text-xl font-extrabold"><CheckCircle2 className="size-5 text-(--ok)" />Console ready</div><p className="mt-1 text-sm muted">Setup is complete and this page is now closed. Opening the Console…</p></div>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      )}
    </AuthShell>
  );
}
