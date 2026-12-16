"use client";
import { FormEvent, Suspense, use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ArrowRight, BadgeCheck, Briefcase, CheckCircle2, Clock, KeyRound, ShieldCheck, Ticket, User } from "lucide-react";
import { COUNTRIES, DIAL_CODES, LANGUAGES, REGISTRATION_FIELDS, passwordProblems, type FieldRule, type RegistrationField } from "@sampbidx/core";
import { Button, Field } from "@/components/ui";
import { api, post, ApiError } from "@/lib/api";
import { cx } from "@/lib/format";
import { Mark } from "@/components/brand/Logo";
import { AuthShell } from "@/components/auth/AuthShell";
import { Alert, OtpInput, PasswordInput, StrengthMeter, finishSignIn, useCountdown } from "@/components/auth/forms";
import type { AuthVariant } from "@/components/auth/Scenes";

type Level = "super" | "manager" | "executive";
interface Options { invitation: { level: Level; organisation: string; workspace: string | null; email: string | null; expiresAt: string } | null; rules: Record<string, FieldRule>; publicSignup: boolean; emailDelivery: boolean }
const VARIANT: Record<Level, AuthVariant> = { super: "super", manager: "manager", executive: "executive" };
const LEVEL_NAME: Record<Level, string> = { super: "Super Workspace", manager: "Bid Manager", executive: "Bid Executive" };
const STEPS = [
  { key: "personal", label: "You", icon: <User className="size-4" /> },
  { key: "professional", label: "Company", icon: <Briefcase className="size-4" /> },
  { key: "account", label: "Sign-in", icon: <KeyRound className="size-4" /> },
  { key: "consent", label: "Confirm", icon: <ShieldCheck className="size-4" /> },
] as const;

function Wizard({ levelParam }: { levelParam: string }) {
  const router = useRouter();
  const qCode = useSearchParams().get("code") ?? "";
  const byInvite = levelParam === "invite";
  const [level, setLevel] = useState<Level>(levelParam === "manager" || levelParam === "executive" ? levelParam : "super");
  const needsCode = byInvite || level !== "super";
  const [code, setCode] = useState(qCode);
  const [opts, setOpts] = useState<Options | null>(null);
  const [codeErr, setCodeErr] = useState<string | null>(null);
  const [step, setStep] = useState(needsCode && !qCode ? -1 : 0);
  const [v, setV] = useState<Record<string, string | boolean>>({ dialCode: "+91", country: "IN", language: "en" });
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reg, setReg] = useState<{ registrationId: string; email: string; needsApproval: boolean } | null>(null);
  const [otp, setOtp] = useState("");
  const [remember, setRemember] = useState(true);
  const [sentAt, setSentAt] = useState(0);
  const [done, setDone] = useState<{ status: string; ref?: string } | null>(null);
  const left = useCountdown(sentAt ? 60 : 0, sentAt);

  const loadOptions = async (c?: string) => {
    try {
      const o = await api<Options>(`/auth/signup/options${c ? `?code=${encodeURIComponent(c)}` : ""}`);
      setOpts(o);
      if (o.invitation) { setLevel(o.invitation.level); if (o.invitation.email) setV((x) => ({ ...x, email: o.invitation!.email as string })); setStep(0); }
      return o;
    } catch (e) { setCodeErr(e instanceof ApiError ? e.message : "Could not check the code"); return null; }
  };
  useEffect(() => { void loadOptions(needsCode ? qCode || undefined : undefined); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const rules = opts?.rules ?? {};
  const visible = (f: RegistrationField) => (rules[f.key] ?? f.defaultRule) !== "hidden";
  const required = (f: RegistrationField) => (rules[f.key] ?? f.defaultRule) === "required";
  const groupFields = (g: string) => REGISTRATION_FIELDS.filter((f) => f.group === g && visible(f));
  const set = (k: string, val: string | boolean) => { setV((x) => ({ ...x, [k]: val })); setFieldErr((e) => { const n = { ...e }; delete n[k]; return n; }); };

  const validate = (g: string) => {
    const e: Record<string, string> = {};
    for (const f of groupFields(g)) {
      const val = v[f.key];
      if (f.type === "checkbox") { if (required(f) && val !== true) e[f.key] = "Please accept to continue"; continue; }
      const s = typeof val === "string" ? val.trim() : "";
      if (!s) { if (required(f)) e[f.key] = "Required"; continue; }
      if (f.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) e[f.key] = "Enter a valid email";
      if (f.type === "tel" && !/^[0-9 ()-]{5,20}$/.test(s)) e[f.key] = "Digits only, without the country code";
      if (f.key === "username" && !/^[a-z0-9](?:[a-z0-9._-]{1,30}[a-z0-9])$/.test(s.toLowerCase())) e[f.key] = "3-32 lowercase letters, numbers, . _ -";
    }
    if (g === "account") {
      if (!pw) e.password = "Required";
      else if (passwordProblems(pw, undefined, [String(v.email ?? "").split("@")[0], String(v.firstName ?? ""), String(v.lastName ?? "")]).length) e.password = "Choose a password that meets every rule below";
      if (pw !== pw2) e.confirmPassword = "The passwords do not match";
    }
    setFieldErr(e);
    return !Object.keys(e).length;
  };

  const next = () => { setErr(null); if (validate(STEPS[step].key)) setStep((s) => s + 1); };
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!validate("consent")) return;
    setBusy(true); setErr(null);
    try {
      const r = await post<{ registrationId: string; email: string; needsApproval: boolean; level: Level }>("/auth/signup", { level, invitationCode: needsCode ? code : undefined, values: v, password: pw, confirmPassword: pw2 });
      setReg(r); setSentAt(Date.now()); setStep(4);
    } catch (ex) {
      const ae = ex as ApiError;
      if (ae.fields?.length) {
        const fe: Record<string, string> = {}; ae.fields.forEach((f) => (fe[f.path] = f.message)); setFieldErr(fe);
        const first = REGISTRATION_FIELDS.find((f) => fe[f.key]);
        const idx = first ? STEPS.findIndex((s) => s.key === first.group) : fe.password || fe.confirmPassword ? 2 : -1;
        if (idx >= 0) setStep(idx);
      }
      setErr(ae.message ?? "Could not create the account");
    }
    setBusy(false);
  };
  const verify = async (e: FormEvent) => {
    e.preventDefault();
    if (!reg || otp.length !== 6) return;
    setBusy(true); setErr(null);
    try {
      const r = await post<{ status: string; stage?: string; ref?: string }>(`/auth/signup/${reg.registrationId}/verify`, { code: otp, remember });
      setDone(r); setStep(5);
      if (r.status === "ACTIVE") setTimeout(() => finishSignIn(r.stage ?? "FULL", false, router.push), 2200);
    } catch (ex) { setErr((ex as ApiError).message); setOtp(""); }
    setBusy(false);
  };
  const resend = async () => { if (!reg) return; try { await post(`/auth/signup/${reg.registrationId}/resend`); setSentAt(Date.now()); } catch (ex) { setErr((ex as ApiError).message); } };

  const control = (f: RegistrationField) => {
    const id = `f-${f.key}`;
    const val = v[f.key];
    const common = { id, "aria-invalid": !!fieldErr[f.key] || undefined, className: cx("inp w-full", fieldErr[f.key] && "border-(--bad)!") };
    const locked = f.key === "email" && !!opts?.invitation?.email;
    let input: React.ReactNode;
    if (f.type === "country") input = <select {...common} value={String(val ?? "")} onChange={(e) => set(f.key, e.target.value)}><option value="">Choose…</option>{[...COUNTRIES].filter((c, i, a) => a.findIndex((x) => x.code === c.code) === i).sort((a, b) => a.name.localeCompare(b.name)).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select>;
    else if (f.type === "dial") input = <select {...common} value={String(val ?? "")} onChange={(e) => set(f.key, e.target.value)}>{[...DIAL_CODES].sort((a, b) => a.name.localeCompare(b.name)).map((c) => <option key={c.code} value={c.dial}>{c.name} {c.dial}</option>)}</select>;
    else if (f.type === "language") input = <select {...common} value={String(val ?? "en")} onChange={(e) => set(f.key, e.target.value)}>{LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.native}</option>)}</select>;
    else if (f.type === "select") input = <select {...common} value={String(val ?? "")} onChange={(e) => set(f.key, e.target.value)}><option value="">Choose…</option>{f.options?.map((o) => <option key={o}>{o}</option>)}</select>;
    else if (f.type === "textarea") input = <textarea {...common} rows={2} maxLength={f.max} value={String(val ?? "")} onChange={(e) => set(f.key, e.target.value)} />;
    else if (f.type === "checkbox") return (
      <label key={f.key} className="flex cursor-pointer items-start gap-3 rounded-(--radius-sm) border p-3 text-sm transition hover:border-(--accent)" style={fieldErr[f.key] ? { borderColor: "var(--bad)" } : undefined}>
        <input type="checkbox" className="mt-0.5 size-4 accent-(--accent)" checked={val === true} onChange={(e) => set(f.key, e.target.checked)} />
        <span>{f.label}{required(f) && <span className="text-(--bad)"> *</span>}{fieldErr[f.key] && <span className="block text-xs text-(--bad)">{fieldErr[f.key]}</span>}</span>
      </label>
    );
    else input = <input {...common} type={f.type === "email" ? "email" : f.type === "tel" ? "tel" : f.type === "url" ? "url" : "text"} maxLength={f.max} readOnly={locked} autoComplete={({ firstName: "given-name", lastName: "family-name", email: "email", mobile: "tel-national", companyName: "organization", designation: "organization-title", website: "url", address: "street-address", city: "address-level2", state: "address-level1", postalCode: "postal-code", username: "username" } as Record<string, string>)[f.key]} value={String(val ?? "")} onChange={(e) => set(f.key, e.target.value)} />;
    return <div key={f.key} className={cx(f.type === "textarea" && "sm:col-span-2")}><Field label={`${f.label}${required(f) ? " *" : ""}`} error={fieldErr[f.key]}>{input}</Field></div>;
  };

  const variant = VARIANT[level];
  const orgLine = opts?.invitation ? `${opts.invitation.organisation}${opts.invitation.workspace ? ` · ${opts.invitation.workspace}` : ""}` : null;

  return (
    <AuthShell variant={variant} wide>
      <Link href="/signup" className="mb-4 inline-flex items-center gap-1 text-xs font-semibold muted hover:text-(--text)"><ArrowLeft className="size-3.5" />All sign-up options</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{level === "super" && !opts?.invitation ? "Request your Super Workspace" : `Create your ${LEVEL_NAME[level]} account`}</h1>
          <p className="mt-1 text-sm muted">{orgLine ? <>Invited to <b className="text-(--text)">{orgLine}</b></> : level === "super" ? "Tell us about you and your company. We verify your email, then the SampBidX team approves the workspace." : "Enter the invitation code you received."}</p>
        </div>
        {opts?.invitation && <span className="auth-chip" style={{ color: "var(--accent)" }}><BadgeCheck className="size-4" />Invitation valid</span>}
      </div>

      {step >= 0 && step < 4 && (
        <ol className="my-6 grid grid-cols-4 gap-2" aria-label="Progress">
          {STEPS.map((s, i) => (
            <li key={s.key} className="flex flex-col items-center gap-1.5 text-center">
              <span className="step-dot" data-state={i < step ? "done" : i === step ? "current" : "todo"}>{i < step ? "✓" : s.icon}</span>
              <span className={cx("text-[11px] font-bold", i === step ? "text-(--accent)" : "muted")}>{s.label}</span>
            </li>
          ))}
        </ol>
      )}

      <AnimatePresence mode="wait">
        <motion.div key={step} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.25 }}>
          {step === -1 && (
            <form className="mt-6 space-y-4" onSubmit={async (e) => { e.preventDefault(); setCodeErr(null); setBusy(true); const o = await loadOptions(code.trim()); setBusy(false); if (o && !o.invitation) setCodeErr("Enter your invitation code"); }}>
              <Field label="Invitation code" error={codeErr ?? undefined}><div className="relative"><Ticket className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><input className="inp w-full ps-9 font-mono uppercase tracking-widest" placeholder="SBX-XXXX-XXXX-XXXX" value={code} onChange={(e) => setCode(e.target.value)} autoFocus /></div></Field>
              <p className="text-xs muted">{level === "manager" ? "Your Super Workspace administrator creates Bid Manager invitations." : "Your Bid Manager or Super Workspace administrator creates Bid Executive invitations."} The code decides your workspace and role.</p>
              <Button type="submit" size="lg" className="btn-glow w-full" loading={busy} disabled={!code.trim()}>Check code</Button>
            </form>
          )}
          {step >= 0 && step <= 1 && (
            <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); next(); }} noValidate>
              <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">{groupFields(STEPS[step].key).map(control)}</div>
              <div className="flex justify-between gap-2 pt-2">
                <Button type="button" variant="ghost" disabled={step === 0} onClick={() => setStep((s) => s - 1)} icon={<ArrowLeft className="size-4" />}>Back</Button>
                <Button type="submit" icon={<ArrowRight className="size-4" />}>Continue</Button>
              </div>
            </form>
          )}
          {step === 2 && (
            <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); next(); }} noValidate>
              <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">{groupFields("account").map(control)}</div>
              <Field label="Password *" error={fieldErr.password}><PasswordInput value={pw} onChange={setPw} autoComplete="new-password" invalid={!!fieldErr.password} /></Field>
              <StrengthMeter password={pw} context={[String(v.email ?? "").split("@")[0], String(v.firstName ?? ""), String(v.lastName ?? "")]} />
              <Field label="Confirm password *" error={fieldErr.confirmPassword}><PasswordInput value={pw2} onChange={setPw2} autoComplete="new-password" invalid={!!pw2 && pw2 !== pw} /></Field>
              <div className="flex justify-between gap-2 pt-2">
                <Button type="button" variant="ghost" onClick={() => setStep(1)} icon={<ArrowLeft className="size-4" />}>Back</Button>
                <Button type="submit" icon={<ArrowRight className="size-4" />}>Continue</Button>
              </div>
            </form>
          )}
          {step === 3 && (
            <form className="space-y-4" onSubmit={submit} noValidate>
              <div className="grid gap-2 rounded-(--radius-sm) border p-4 text-sm sm:grid-cols-2">
                <div><span className="muted">Name</span><div className="font-bold">{[v.firstName, v.lastName].filter(Boolean).join(" ")}</div></div>
                <div><span className="muted">Email</span><div className="font-bold break-all">{String(v.email ?? "")}</div></div>
                <div><span className="muted">Company</span><div className="font-bold">{String(v.companyName ?? opts?.invitation?.organisation ?? "-")}</div></div>
                <div><span className="muted">Joining as</span><div className="font-bold">{LEVEL_NAME[level]}{opts?.invitation?.workspace ? ` · ${opts.invitation.workspace}` : ""}</div></div>
              </div>
              <div className="space-y-2">{groupFields("consent").map(control)}</div>
              {!opts?.emailDelivery && <Alert tone="info">E-mail verification is not set up on this server yet, so the next step may not be able to send your code.</Alert>}
              {err && <Alert>{err}</Alert>}
              <div className="flex justify-between gap-2 pt-2">
                <Button type="button" variant="ghost" onClick={() => setStep(2)} icon={<ArrowLeft className="size-4" />}>Back</Button>
                <Button type="submit" className="btn-glow" loading={busy} icon={<ShieldCheck className="size-4" />}>Create account</Button>
              </div>
            </form>
          )}
          {step === 4 && reg && (
            <form className="mx-auto mt-6 max-w-sm space-y-5 text-center" onSubmit={verify}>
              <motion.div initial={{ scale: 0.7 }} animate={{ scale: 1 }} className="mx-auto w-fit"><Mark size={56} animated /></motion.div>
              <div><h2 className="text-xl font-extrabold">Check your email</h2><p className="mt-1 text-sm muted">We sent a 6-digit code to <b className="text-(--text)">{reg.email}</b>. It expires in 10 minutes.</p></div>
              <OtpInput value={otp} onChange={(x) => { setOtp(x); setErr(null); }} invalid={!!err} />
              {!reg.needsApproval && <label className="flex items-center justify-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-(--accent)" checked={remember} onChange={(e) => setRemember(e.target.checked)} />Remember me on this device</label>}
              {err && <Alert>{err}</Alert>}
              <Button type="submit" size="lg" className="btn-glow w-full" loading={busy} disabled={otp.length !== 6}>Verify email</Button>
              <button type="button" disabled={left > 0} onClick={resend} className="text-xs font-semibold text-(--accent) disabled:text-(--muted)">{left > 0 ? `Send a new code in ${left}s` : "Send a new code"}</button>
            </form>
          )}
          {step === 5 && done && (
            <div className="mx-auto mt-16 max-w-md space-y-5 text-center">
              <motion.div initial={{ scale: 0.5, rotate: -12 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 150, damping: 11 }} className="relative mx-auto grid size-28 place-items-center">
                <span className="absolute inset-0 animate-ping rounded-full opacity-30" style={{ background: "var(--accent)" }} />
                <Mark size={72} animated />
              </motion.div>
              {done.status === "ACTIVE" ? (
                <div><div className="flex items-center justify-center gap-2 text-2xl font-extrabold"><CheckCircle2 className="size-6 text-(--ok)" />Your account is ready</div><p className="mt-1 text-sm muted">Opening your workspace…</p></div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-center gap-2 text-2xl font-extrabold"><Clock className="size-6 text-(--accent)" />Request received</div>
                  <p className="text-sm muted">Your email is verified. The SampBidX team will review request <b className="font-mono text-(--text)">{done.ref}</b> and e-mail you when your workspace is ready. You will sign in with the password you just chose.</p>
                  <Link href="/login?ws=super"><Button variant="ghost">Back to sign in</Button></Link>
                </div>
              )}
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </AuthShell>
  );
}

export default function Page({ params }: { params: Promise<{ level: string }> }) {
  const { level } = use(params);
  return <Suspense><Wizard levelParam={level} /></Suspense>;
}
