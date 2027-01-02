"use client";
import { FormEvent, Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { Building2, CheckCircle2, KeyRound, LinkIcon, TimerOff } from "lucide-react";
import { Badge } from "@/components/ui";
import { api, post, ApiError } from "@/lib/api";
import { Mark } from "@/components/brand/Logo";
import { AuthShell } from "@/components/auth/AuthShell";
import { AuthButton } from "@/components/auth/fields";
import { Alert, PasswordField, StrengthMeter } from "@/components/auth/forms";
import { SampledgeButtons, type SignInOptions } from "@/components/auth/LoginForm";

type Look = { valid: true; purpose: "INVITE" | "RESET"; name: string; email: string; organisation: string; role: string; expiresAt: string } | { valid: false; reason: string };
const WHY: Record<string, [string, string]> = {
  expired: ["This link has expired", "Ask the person who invited you to send the invitation again. You will get a new link by e-mail."],
  used: ["This link was already used", "Your password is set. Sign in with your e-mail address and the password you chose."],
  replaced: ["This link was replaced or withdrawn", "Use the newest e-mail you received. If there is none, ask your administrator to send a new one."],
  closed: ["This account is not active", "Ask your administrator to activate your account or your organisation first."],
  unknown: ["This link is not complete", "Open the button in your e-mail again, or copy the whole address into your browser."],
};

/** Opened from an invitation or password e-mail: the person chooses their own password, which activates the account. */
function Activate() {
  const token = useSearchParams().get("token") ?? "";
  const [d, setD] = useState<Look | null>(null);
  const [done, setDone] = useState(false);
  const [sso, setSso] = useState<SignInOptions | null>(null);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!token) { setD({ valid: false, reason: "unknown" }); return; }
    post<Look>("/auth/activation/check", { token }).then(setD).catch((e) => { setD({ valid: false, reason: "unknown" }); setErr(e instanceof ApiError ? e.message : null); });
    api<{ sso: SignInOptions }>("/auth/options").then((o) => setSso(o.sso.sampguard ? o.sso : null)).catch(() => undefined);
  }, [token]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pw !== pw2) return setErr("The passwords do not match");
    setBusy(true); setErr(null);
    try { await post("/auth/activation/complete", { token, password: pw, confirmPassword: pw2 }); setDone(true); }
    catch (er) { setErr(er instanceof ApiError ? (er.fields.length ? er.fields.map((x) => x.message).join(". ") : er.message) : "Something went wrong. Try again."); }
    setBusy(false);
  };
  const reset = d?.valid && d.purpose === "RESET";
  const why = d && !d.valid ? WHY[d.reason] ?? WHY.unknown : null;
  return (
    <AuthShell variant="app">
      <AnimatePresence mode="wait">
        <motion.div key={done ? "done" : d ? (d.valid ? "form" : "bad") : "wait"} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.22 }}>
          {!d && <p className="flex items-center gap-2 text-sm muted"><LinkIcon className="size-4 animate-pulse" />Checking your link…</p>}
          {why && (
            <div className="space-y-5">
              <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight"><TimerOff className="size-6 shrink-0 text-(--warn)" />{why[0]}</h1>
              <p className="text-sm muted">{why[1]}</p>
              {err && <Alert>{err}</Alert>}
              <Link href="/login" className="ab"><span className="ab-in"><span>Go to sign in</span></span></Link>
            </div>
          )}
          {d?.valid && !done && (
            <form onSubmit={submit} noValidate className="space-y-4">
              <div>
                <h1 className="text-2xl font-extrabold tracking-tight">{reset ? "Choose a new password" : "Activate your account"}</h1>
                <p className="mt-1 text-sm muted">{reset ? "Your administrator reset your password." : "Choose your own password to finish. Nobody else will see it."}</p>
              </div>
              <div className="flex items-start gap-3 rounded-(--radius-sm) border bg-(--surface-2) p-4">
                <Building2 className="mt-0.5 size-5 shrink-0 text-(--accent)" />
                <div className="min-w-0 text-sm"><div className="flex flex-wrap items-center gap-2 font-bold"><span data-no-translate>{d.organisation}</span><Badge tone="accent">{d.role}</Badge></div><div data-no-translate>{d.name}</div><div className="break-all muted" data-no-translate>{d.email}</div></div>
              </div>
              {sso && !reset && <><SampledgeButtons sso={{ ...sso, buttons: [] }} email={d.email} /><p className="text-center text-sm muted">or choose a password for SampBidx</p></>}
              <PasswordField label="Password" value={pw} onChange={setPw} autoFocus />
              <StrengthMeter password={pw} context={[d.email, d.name]} />
              <PasswordField label="Repeat the password" value={pw2} onChange={setPw2} error={pw2 && pw2 !== pw ? "The passwords do not match" : undefined} />
              {err && <Alert>{err}</Alert>}
              <AuthButton type="submit" busy={busy} disabled={!pw || !pw2} icon={<KeyRound />}>{reset ? "Save new password" : "Activate my account"}</AuthButton>
            </form>
          )}
          {done && d?.valid && (
            <div className="space-y-5 text-center">
              <motion.div initial={{ scale: 0.6, rotate: -10 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 160, damping: 12 }} className="mx-auto grid size-24 place-items-center"><Mark size={64} animated /></motion.div>
              <div><div className="flex items-center justify-center gap-2 text-xl font-extrabold"><CheckCircle2 className="size-5 text-(--ok)" />{reset ? "Password changed" : "Your account is active"}</div><p className="mt-1 text-sm muted"><span>Sign in with</span> <b className="text-(--text)" data-no-translate>{d.email}</b> <span>and the password you just chose.</span></p></div>
              <Link href="/login" className="ab"><span className="ab-in"><span>Go to sign in</span></span></Link>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </AuthShell>
  );
}
export default function Page() { return <Suspense><Activate /></Suspense>; }
