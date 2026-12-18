"use client";
import { FormEvent, Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, CheckCircle2, KeyRound, Mail, MailCheck } from "lucide-react";
import { Button, Field } from "@/components/ui";
import { post, ApiError } from "@/lib/api";
import { Mark } from "@/components/brand/Logo";
import { AuthShell } from "@/components/auth/AuthShell";
import { Alert, OtpInput, PasswordInput, StrengthMeter, rememberedWorkspace, useCountdown } from "@/components/auth/forms";
import type { AuthVariant } from "@/components/auth/Scenes";

const STEPS = ["Email", "Code", "New password", "Done"];

function Forgot() {
  const q = useSearchParams().get("ws");
  const [ws, setWs] = useState<AuthVariant>("super");
  useEffect(() => setWs(q === "manager" || q === "executive" || q === "super" || q === "console" ? q : rememberedWorkspace()), [q]);
  const isConsole = ws === "console";
  const signInHref = isConsole ? "/console/login" : `/login?ws=${ws}`;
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
    <AuthShell variant={ws}>
      <Link href={signInHref} className="mb-4 inline-flex items-center gap-1 text-xs font-semibold muted hover:text-(--text)"><ArrowLeft className="size-3.5" />Back to sign in</Link>
      <h1 className="text-2xl font-extrabold tracking-tight">Reset your password</h1>
      <div className="my-5 flex items-center gap-2" aria-label={`Step ${step + 1} of 4`}>
        {STEPS.map((s, i) => <div key={s} className="flex flex-1 items-center gap-2"><span className="step-dot" data-state={i < step ? "done" : i === step ? "current" : "todo"}>{i < step ? "✓" : i + 1}</span>{i < STEPS.length - 1 && <span className="h-0.5 flex-1 rounded" style={{ background: i < step ? "var(--accent)" : "var(--border)" }} />}</div>)}
      </div>
      <AnimatePresence mode="wait">
        <motion.div key={step} initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.25 }}>
          {step === 0 && (
            <form onSubmit={send} noValidate className="space-y-4">
              <p className="text-sm muted">{isConsole ? "Enter the Console email. We will send a 6-digit code to confirm it is you. Two-step verification is still asked when you sign in." : "Enter the email you sign in with. We will send a 6-digit code to confirm it is you."}</p>
              <Field label="Email"><div className="relative"><Mail className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><input className="inp w-full ps-9" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus /></div></Field>
              {err && <Alert>{err}</Alert>}
              <Button type="submit" size="lg" className="btn-glow w-full" loading={busy} icon={<MailCheck className="size-4" />}>Send reset code</Button>
            </form>
          )}
          {step === 1 && (
            <form onSubmit={verify} noValidate className="space-y-4">
              {info && <Alert tone="info">{info}</Alert>}
              {isConsole && noMail && <Alert tone="info">The platform mail server is not set up, so no code can be e-mailed. Whoever runs the server can issue a temporary Console password with: pnpm --filter @sampbidx/api owner:reset-password</Alert>}
              <OtpInput value={code} onChange={(v) => { setCode(v); setErr(null); }} invalid={!!err} />
              {err && <Alert>{err}</Alert>}
              <Button type="submit" size="lg" className="btn-glow w-full" loading={busy} disabled={code.length !== 6}>Confirm code</Button>
              <button type="button" disabled={left > 0 || busy} onClick={() => send()} className="w-full text-center text-xs font-semibold text-(--accent) disabled:text-(--muted)">{left > 0 ? `Send a new code in ${left}s` : "Send a new code"}</button>
            </form>
          )}
          {step === 2 && (
            <form onSubmit={reset} noValidate className="space-y-4">
              <Field label="New password"><PasswordInput value={pw} onChange={setPw} autoComplete="new-password" autoFocus /></Field>
              <StrengthMeter password={pw} context={[email.split("@")[0]]} />
              <Field label="Confirm new password"><PasswordInput value={pw2} onChange={setPw2} autoComplete="new-password" invalid={!!pw2 && pw2 !== pw} /></Field>
              {err && <Alert>{err}</Alert>}
              <Button type="submit" size="lg" className="btn-glow w-full" loading={busy} icon={<KeyRound className="size-4" />}>Save new password</Button>
            </form>
          )}
          {step === 3 && (
            <div className="space-y-5 text-center">
              <motion.div initial={{ scale: 0.6, rotate: -10 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 160, damping: 12 }} className="relative mx-auto grid size-24 place-items-center">
                <span className="absolute inset-0 rounded-full" style={{ background: "radial-gradient(circle, color-mix(in srgb, var(--ok) 35%, transparent), transparent 70%)" }} />
                <Mark size={64} animated />
              </motion.div>
              <div><div className="flex items-center justify-center gap-2 text-xl font-extrabold"><CheckCircle2 className="size-5 text-(--ok)" />Password changed</div><p className="mt-1 text-sm muted">Every device that was signed in has been signed out. Sign in with your new password.</p></div>
              <Link href={signInHref}><Button size="lg" className="w-full">Go to sign in</Button></Link>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </AuthShell>
  );
}
export default function Page() { return <Suspense><Forgot /></Suspense>; }
