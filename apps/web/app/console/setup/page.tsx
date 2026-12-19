"use client";
import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ArrowRight, AtSign, CheckCircle2, KeyRound, ShieldCheck, Terminal, User } from "lucide-react";
import { Button, Field } from "@/components/ui";
import { api, post, ApiError } from "@/lib/api";
import { Mark } from "@/components/brand/Logo";
import { AuthShell } from "@/components/auth/AuthShell";
import { Alert, GREET_FLAG, PasswordInput, StrengthMeter } from "@/components/auth/forms";
import type { Me } from "@/lib/types";

const STEPS = ["Setup code", "Your details", "Done"];
type Status = { required: boolean };

/**
 * First-run Console Admin setup. Open only while no Console Admin exists. The admin enters their own email, full name
 * and password; creating the admin signs them straight in, and from then on they sign in with that email at /console/login. Two-step verification is optional and turned on later in Console Settings or My Security.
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
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});

  useEffect(() => {
    (async () => {
      const me = await api<Me>("/auth/me").catch(() => null);
      if (me?.level === "console" && me.stage === "FULL") { router.replace("/console"); return; }
      const s = await api<Status>("/auth/console/setup").catch(() => ({ required: false }) as Status);
      setState(s.required ? "open" : "closed");
    })();
  }, [router]);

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
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setErr("Enter a valid email address");
    if (pw !== pw2) return setErr("The passwords do not match");
    setBusy(true); setErr(null); setFieldErr({});
    try {
      await post<{ stage: string }>("/auth/console/setup", { code, name, email: email.trim(), password: pw, confirmPassword: pw2 });
      setPw(""); setPw2(""); setStep(2);
      sessionStorage.setItem(GREET_FLAG, String(Date.now()));
      setTimeout(() => router.push("/console"), 1600);
    } catch (e) { fail(e); }
    setBusy(false);
  };

  return (
    <AuthShell variant="console">
      {state === "loading" && <div className="h-64 animate-pulse rounded-(--radius) bg-(--surface-2)" />}
      {state === "closed" && (
        <div className="space-y-4">
          <h1 className="font-mono text-2xl font-extrabold uppercase tracking-wider">Setup complete</h1>
          <p className="text-sm muted">A Console Admin already exists, so this setup page is closed. Sign in with the email you chose during setup. To start over with a new Console Admin, run the Console reset command on the server.</p>
          <Link href="/console/login"><Button size="lg" className="w-full" icon={<ShieldCheck className="size-4" />}>Go to Console sign-in</Button></Link>
        </div>
      )}
      {state === "open" && (
        <div>
          <h1 className="font-mono text-2xl font-extrabold uppercase tracking-wider">Console setup</h1>
          <p className="mt-1 text-sm muted">Create the SampBidX Console Admin with your own email. This page is available only until the Console Admin exists.</p>
          <div className="my-5 flex items-center gap-2" aria-label={`Step ${step + 1} of 3`}>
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
                  <Field label="Your email (you sign in with this)" error={fieldErr.email}>
                    <div className="relative"><AtSign className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><input type="email" className="inp w-full ps-9" autoComplete="email" inputMode="email" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></div>
                  </Field>
                  <Field label="Password"><PasswordInput value={pw} onChange={setPw} autoComplete="new-password" invalid={!!fieldErr.password} /></Field>
                  <StrengthMeter password={pw} context={[...name.split(/\s+/), email.split("@")[0]]} />
                  <Field label="Confirm password"><PasswordInput value={pw2} onChange={setPw2} autoComplete="new-password" invalid={!!pw2 && pw2 !== pw} /></Field>
                  {err && <Alert>{err}</Alert>}
                  <Button type="submit" size="lg" className="btn-glow w-full" loading={busy} icon={<KeyRound className="size-4" />}>Create Console Admin</Button>
                </form>
              )}
              {step === 2 && (
                <div className="space-y-5 text-center">
                  <motion.div initial={{ scale: 0.6, rotate: -10 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 160, damping: 12 }} className="relative mx-auto grid size-24 place-items-center">
                    <span className="absolute inset-0 rounded-full" style={{ background: "radial-gradient(circle, color-mix(in srgb, var(--ok) 35%, transparent), transparent 70%)" }} />
                    <Mark size={64} animated />
                  </motion.div>
                  <div><div className="flex items-center justify-center gap-2 text-xl font-extrabold"><CheckCircle2 className="size-5 text-(--ok)" />Console ready</div><p className="mt-1 text-sm muted">Setup is complete and this page is now closed. Opening the Console…</p><p className="mt-2 text-sm">From now on, sign in to the Console with this email:</p><p className="text-sm font-bold" data-no-translate>{email.trim().toLowerCase()}</p><p className="mt-2 text-xs muted">You can turn on two-step verification any time in Console Settings.</p></div>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      )}
    </AuthShell>
  );
}
