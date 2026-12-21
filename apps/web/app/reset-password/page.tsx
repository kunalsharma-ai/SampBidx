"use client";
import { FormEvent, Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, CheckCircle2, KeyRound, LinkIcon, TimerOff } from "lucide-react";
import { Button, Field } from "@/components/ui";
import { api, post, ApiError } from "@/lib/api";
import { Mark } from "@/components/brand/Logo";
import { AuthShell } from "@/components/auth/AuthShell";
import { Alert, PasswordInput, StrengthMeter } from "@/components/auth/forms";
import type { AuthVariant } from "@/components/auth/Scenes";

/** Opened from the reset link in the "forgot password" email. The link works once and expires after 10 minutes. */
function Reset() {
  const q = useSearchParams();
  const token = q.get("token") ?? "";
  const wsq = q.get("ws");
  const ws: AuthVariant = wsq === "manager" || wsq === "executive" || wsq === "console" ? wsq : "super";
  const signInHref = ws === "console" ? "/console/login" : `/login?ws=${ws}`;
  const forgotHref = `/forgot-password?ws=${ws}`;
  const [state, setState] = useState<"checking" | "ready" | "invalid" | "done">("checking");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!token) { setState("invalid"); return; }
    api<{ valid: boolean; email?: string }>(`/auth/password/link?token=${encodeURIComponent(token)}`)
      .then((r) => { if (r.valid) { setEmail(r.email ?? ""); setState("ready"); } else setState("invalid"); })
      .catch(() => setState("invalid"));
  }, [token]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pw !== pw2) return setErr("The passwords do not match");
    setBusy(true); setErr(null);
    try { await post("/auth/password/reset", { resetToken: token, newPassword: pw, confirmPassword: pw2 }); setState("done"); }
    catch (er) {
      if (er instanceof ApiError && /expired|used|invalid/i.test(er.message)) setState("invalid");
      setErr(er instanceof ApiError ? (er.fields.length ? er.fields.map((x) => x.message).join(". ") : er.message) : "Something went wrong. Try again.");
    }
    setBusy(false);
  };
  return (
    <AuthShell variant={ws}>
      <Link href={signInHref} className="mb-4 inline-flex items-center gap-1 text-xs font-semibold muted hover:text-(--text)"><ArrowLeft className="size-3.5" />Back to sign in</Link>
      <h1 className="text-2xl font-extrabold tracking-tight">Choose a new password</h1>
      <AnimatePresence mode="wait">
        <motion.div key={state} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.22 }} className="mt-5">
          {state === "checking" && <p className="flex items-center gap-2 text-sm muted"><LinkIcon className="size-4 animate-pulse" />Checking your link…</p>}
          {state === "invalid" && (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-(--radius-sm) border p-4"><TimerOff className="mt-0.5 size-5 shrink-0 text-(--warn)" /><div><div className="font-bold">This link no longer works</div><p className="text-sm muted">Reset links work once and expire after 10 minutes. Ask for a new one.</p></div></div>
              <Link href={forgotHref}><Button size="lg" className="w-full">Send me a new link</Button></Link>
            </div>
          )}
          {state === "ready" && (
            <form onSubmit={submit} noValidate className="space-y-4">
              {email && <p className="text-sm muted">For the account <b className="text-(--text)" data-no-translate>{email}</b></p>}
              <Field label="New password"><PasswordInput value={pw} onChange={setPw} autoComplete="new-password" autoFocus /></Field>
              <StrengthMeter password={pw} />
              <Field label="Confirm new password"><PasswordInput value={pw2} onChange={setPw2} autoComplete="new-password" invalid={!!pw2 && pw2 !== pw} /></Field>
              {err && <Alert>{err}</Alert>}
              <Button type="submit" size="lg" className="btn-glow w-full" loading={busy} icon={<KeyRound className="size-4" />}>Save new password</Button>
            </form>
          )}
          {state === "done" && (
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
export default function Page() { return <Suspense><Reset /></Suspense>; }
