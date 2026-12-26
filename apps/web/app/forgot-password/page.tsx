"use client";
import { FormEvent, Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, CheckCircle2, KeyRound, Mail, MailCheck } from "lucide-react";
import { post, ApiError } from "@/lib/api";
import { Mark } from "@/components/brand/Logo";
import { AuthShell } from "@/components/auth/AuthShell";
import { AuthButton, AuthField } from "@/components/auth/fields";
import { Alert, OtpInput, PasswordField, StrengthMeter, useCountdown } from "@/components/auth/forms";

const STEPS = ["Email", "Code", "New password", "Done"];

function Forgot() {
  const isConsole = useSearchParams().get("ws") === "console";
  const signInHref = isConsole ? "/console/login" : "/login";
  const [noMail, setNoMail] = useState(false);
  const [step, setStep] = useState(0);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [token, setToken] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState(0);
  const left = useCountdown(sentAt ? 60 : 0, sentAt);

  const run = async (f: () => Promise<void>) => { setBusy(true); setErr(null); try { await f(); } catch (e) { setErr(e instanceof ApiError ? (e.fields.length ? e.fields.map((x) => x.message).join(". ") : e.message) : "Something went wrong. Try again."); } setBusy(false); };
  const send = (e?: FormEvent) => { e?.preventDefault(); if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setErr("Enter the email address of your account"); return run(async () => { const r = await post<{ message: string; deliveryAvailable?: boolean }>("/auth/forgot-password", { email: email.trim() }); setInfo(r.message); setNoMail(r.deliveryAvailable === false); setSentAt(Date.now()); setCode(""); setStep(1); }); };
  const verify = (e: FormEvent) => { e.preventDefault(); if (code.length !== 6) return setErr("Enter all 6 digits"); return run(async () => { const r = await post<{ resetToken: string }>("/auth/password/verify", { email: email.trim(), code }); setToken(r.resetToken); setStep(2); }); };
  const reset = (e: FormEvent) => { e.preventDefault(); if (pw !== pw2) return setErr("The passwords do not match"); return run(async () => { await post("/auth/password/reset", { resetToken: token, newPassword: pw, confirmPassword: pw2 }); setStep(3); }); };

  return (
    <AuthShell variant={isConsole ? "console" : "app"}>
      <Link href={signInHref} className="mb-4 inline-flex items-center gap-1 text-xs font-semibold muted hover:text-(--text)"><ArrowLeft className="size-3.5" />Back to sign in</Link>
      <h1 className="text-2xl font-extrabold tracking-tight">Reset your password</h1>
      <div className="my-5 flex items-center gap-2" aria-label={`Step ${step + 1} of 4`}>
        {STEPS.map((s, i) => <div key={s} className="flex flex-1 items-center gap-2"><span className="step-dot" data-state={i < step ? "done" : i === step ? "current" : "todo"}>{i < step ? "✓" : i + 1}</span>{i < STEPS.length - 1 && <span className="h-0.5 flex-1 rounded" style={{ background: i < step ? "var(--accent)" : "var(--border)" }} />}</div>)}
      </div>
      <AnimatePresence mode="wait">
        <motion.div key={step} initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.25 }}>
          {step === 0 && (
            <form onSubmit={send} noValidate className="space-y-4">
              <p className="text-sm muted">Enter the email you sign in with. We will email you a 6-digit code and a reset link. Either one works, once, for 10 minutes.</p>
              <AuthField label="Email" icon={<Mail />} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
              {err && <Alert>{err}</Alert>}
              <AuthButton type="submit" busy={busy} icon={<MailCheck />}>Send reset code</AuthButton>
            </form>
          )}
          {step === 1 && (
            <form onSubmit={verify} noValidate className="space-y-4">
              {info && <Alert tone="info">{info}</Alert>}
              {isConsole && noMail && <Alert tone="info">The platform mail server is not set up, so no code can be e-mailed. Whoever runs the server can issue a temporary Console password with: pnpm --filter @sampbidx/api owner:reset-password</Alert>}
              <OtpInput value={code} onChange={(v) => { setCode(v); setErr(null); }} invalid={!!err} />
              {err && <Alert>{err}</Alert>}
              <AuthButton type="submit" busy={busy} disabled={code.length !== 6}>Confirm code</AuthButton>
              <button type="button" disabled={left > 0 || busy} onClick={() => send()} className="w-full text-center text-xs font-semibold text-(--accent) disabled:text-(--muted)">{left > 0 ? `Send a new code in ${left}s` : "Send a new code"}</button>
            </form>
          )}
          {step === 2 && (
            <form onSubmit={reset} noValidate className="space-y-4">
              <PasswordField label="New password" value={pw} onChange={setPw} autoFocus />
              <StrengthMeter password={pw} context={[email.split("@")[0]]} />
              <PasswordField label="Confirm new password" value={pw2} onChange={setPw2} error={pw2 && pw2 !== pw ? "The passwords do not match" : undefined} />
              {err && <Alert>{err}</Alert>}
              <AuthButton type="submit" busy={busy} icon={<KeyRound />}>Save new password</AuthButton>
            </form>
          )}
          {step === 3 && (
            <div className="space-y-5 text-center">
              <motion.div initial={{ scale: 0.6, rotate: -10 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 160, damping: 12 }} className="relative mx-auto grid size-24 place-items-center">
                <span className="absolute inset-0 rounded-full" style={{ background: "radial-gradient(circle, color-mix(in srgb, var(--ok) 35%, transparent), transparent 70%)" }} />
                <Mark size={64} animated />
              </motion.div>
              <div><div className="flex items-center justify-center gap-2 text-xl font-extrabold"><CheckCircle2 className="size-5 text-(--ok)" />Password changed</div><p className="mt-1 text-sm muted">Every device that was signed in has been signed out. Sign in with your new password.</p></div>
              <Link href={signInHref} className="ab"><span className="ab-in"><span>Go to sign in</span></span></Link>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </AuthShell>
  );
}
export default function Page() { return <Suspense><Forgot /></Suspense>; }
