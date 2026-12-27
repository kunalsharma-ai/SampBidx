"use client";
import { FormEvent, ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ArrowRight, AtSign, Briefcase, Building2, CalendarClock, Check, Clock, Factory, Globe, IdCard, KeyRound, Link2, Mail, MailWarning, MapPin, MapPinned, Phone, Rocket, ShieldCheck, Ticket, UserRound } from "lucide-react";
import { COUNTRIES, DIAL_CODES, LANGUAGES, REGISTRATION_FIELDS, passwordProblems, usernameFor, type FieldRule, type RegistrationField } from "@sampbidx/core";
import { Modal } from "@/components/ui";
import { DialPicker } from "@/components/features/PhoneInput";
import { api, post, ApiError } from "@/lib/api";
import { cx, fmtDate } from "@/lib/format";
import { AuthButton, AuthCombo, AuthField, AuthSelect } from "./fields";
import { Alert, Entering, OtpInput, PasswordField, StrengthMeter, finishSignIn, useCountdown } from "./forms";
import { HumanCheck, type Captcha } from "./HumanCheck";

type Level = "super" | "admin" | "member";
interface Options { invitation: { level: Level; organisation: string; team: string | null; email: string | null; expiresAt: string } | null; rules: Record<string, FieldRule>; publicSignup: boolean; emailDelivery: boolean; free?: { plan: string; trialDays: number | null } | null; captcha?: Captcha | null }
interface Pending { registrationId: string; email: string; needsApproval: boolean; codeWaiting?: boolean }
interface Result { status: string; stage?: string; ref?: string; welcomeEmail?: "accepted" | "waiting" | "failed"; account?: { workspace: string; address: string; username: string | null; email: string; plan: string; trialStartsAt: string; trialEndsAt: string | null } }

const LEVEL_NAME: Record<Level, string> = { super: "Super Admin", admin: "Admin", member: "Member" };
const NAMES = ["firstName", "lastName"];
/** The order people expect: themselves, their company with its place, then the sign-in. */
const STEPS: { key: string; label: string; icon: ReactNode; fields: string[] }[] = [
  { key: "you", label: "You", icon: <UserRound />, fields: ["email", "mobile", "language", "designation", "department"] },
  { key: "company", label: "Company", icon: <Building2 />, fields: ["companyName", "industry", "businessType", "country", "state", "city", "postalCode", "address", "website"] },
  { key: "account", label: "Sign-in", icon: <KeyRound />, fields: ["username", "terms", "privacy", "marketing"] },
];
const ICON: Record<string, ReactNode> = { email: <Mail />, mobile: <Phone />, designation: <IdCard />, department: <Briefcase />, companyName: <Building2 />, industry: <Factory />, businessType: <Briefcase />, website: <Link2 />, country: <Globe />, state: <MapPinned />, city: <MapPin />, username: <AtSign />, language: <Globe />, postalCode: <MapPin />, address: <MapPin /> };
const FILL: Record<string, string> = { email: "email", companyName: "organization", designation: "organization-title", website: "url", address: "street-address", postalCode: "postal-code", username: "username" };
const PLACES = [...COUNTRIES].filter((c, i, a) => a.findIndex((x) => x.code === c.code) === i).sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ value: c.code, text: c.name }));
const KEEP = "sbx-signup";
const field = (k: string) => REGISTRATION_FIELDS.find((f) => f.key === k) as RegistrationField;

export function SignupForm({ onLogin, invited, code: given = "" }: { onLogin?: () => void; /** Joining an organisation with a code */ invited?: boolean; code?: string }) {
  const [opts, setOpts] = useState<Options | null>(null);
  const [code, setCode] = useState(given); const [codeErr, setCodeErr] = useState<string>();
  const [step, setStep] = useState(0);
  const [v, setV] = useState<Record<string, string | boolean>>({ country: "IN", language: "en" });
  const [dial, setDial] = useState("IN"); const dialTouched = useRef(false);
  const [pw, setPw] = useState(""); const [pw2, setPw2] = useState("");
  const [bad, setBad] = useState<Record<string, string>>({});
  const [err, setErr] = useState<{ n: number; text: string } | null>(null);
  const [busy, setBusy] = useState(false); const running = useRef(false);
  const [reg, setReg] = useState<Pending | null>(null); const [sentAt, setSentAt] = useState(0); const [otp, setOtp] = useState("");
  const [done, setDone] = useState<Result | null>(null); const [entering, setEntering] = useState(false);
  const [name, setName] = useState<{ ok: boolean; text: string; suggestion?: string } | null>(null); const nameTouched = useRef(false);
  const [legal, setLegal] = useState<{ terms: string | null; privacy: string | null } | null>(null); const [reading, setReading] = useState<"terms" | "privacy" | null>(null);
  const [human, setHuman] = useState<string>(); const [humanTry, setHumanTry] = useState(0);
  const left = useCountdown(sentAt ? 60 : 0, sentAt); const top = useRef<HTMLDivElement>(null);
  const say = (text: string | null) => setErr((x) => (text ? { n: (x?.n ?? 0) + 1, text } : null));

  const loadOptions = async (c?: string) => {
    try {
      const o = await api<Options>(`/auth/signup/options${c ? `?code=${encodeURIComponent(c)}` : ""}`);
      if (invited && !o.invitation) { setCodeErr("Enter your invitation code"); return; }
      setOpts(o); if (o.invitation?.email) setV((x) => ({ ...x, email: o.invitation!.email as string }));
    } catch (e) { if (invited) setCodeErr(e instanceof ApiError ? e.message : "Could not check the code"); else say("The sign-up page could not be loaded. Check your connection and reload the page."); }
  };
  useEffect(() => {
    if (!invited || given) void loadOptions(given || undefined);
    api<{ terms: string | null; privacy: string | null }>("/auth/legal").then(setLegal).catch(() => undefined);
    // Reloading the page while waiting for the code must not cost the person their sign-up. No password is kept here.
    try { const k = JSON.parse(sessionStorage.getItem(KEEP) ?? "null") as (Pending & { at: number }) | null; if (k && Date.now() - k.at < 30 * 60_000 && !given) setReg(k); } catch { /* ignore */ }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const rule = (k: string): FieldRule => opts?.rules[k] ?? field(k).defaultRule;
  const steps = useMemo(() => STEPS.map((s) => ({ ...s, fields: s.fields.filter((k) => opts && rule(k) !== "hidden") })).filter((s) => s.key !== "company" || s.fields.length), [opts]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: string, val: string | boolean) => { setV((x) => ({ ...x, [k]: val })); setBad((e) => { if (!e[k]) return e; const n = { ...e }; delete n[k]; return n; }); };
  const str = (k: string) => String(v[k] ?? "").trim();
  const context = [str("email").split("@")[0], ...str("fullName").split(/\s+/)];

  // A free username is proposed from the name, and what the person types is checked while they type.
  const proposed = useRef({ from: "", name: "" });
  const [asks, askAgain] = useState(0);
  useEffect(() => {
    if (step !== steps.length - 1 || rule("username") === "hidden" || !opts) return;
    const wanted = nameTouched.current ? str("username").toLowerCase() : usernameFor(str("fullName"), str("email")); if (!wanted) { setName(null); return; }
    // The proposal itself changes the field. It was checked already, so asking again would swap the two names forever.
    if (!nameTouched.current && proposed.current.from === wanted && proposed.current.name === str("username")) return;
    // Filling in the proposal runs this again; asking only then keeps it to one request, also on a slow device.
    if (!nameTouched.current && str("username") !== wanted) { set("username", wanted); return; }
    let on = true;
    const t = setTimeout(() => api<{ valid: boolean; available: boolean; suggestion: string | null }>(`/auth/signup/username?u=${encodeURIComponent(wanted)}`).then((r) => {
      if (!on) return;
      if (!nameTouched.current) proposed.current = { from: wanted, name: r.available ? wanted : r.suggestion ?? wanted };
      if (r.available) setName({ ok: true, text: "This username is free" });
      else if (!r.valid) setName({ ok: false, text: "Use 3 to 32 lowercase letters, numbers, dots, dashes or underscores" });
      else if (!nameTouched.current && r.suggestion) set("username", r.suggestion), setName({ ok: true, text: "This username is free" });
      else setName({ ok: false, text: "This username is taken.", suggestion: r.suggestion ?? undefined });
    }).catch(() => on && setName(null)), nameTouched.current ? 350 : 80);
    return () => { on = false; clearTimeout(t); };
  }, [step, v.username, opts, asks]); // eslint-disable-line react-hooks/exhaustive-deps

  const check = (i: number) => {
    const s = steps[i], e: Record<string, string> = {};
    if (s.key === "you" && str("fullName").length < 2) e.fullName = "Enter your full name";
    for (const k of s.fields) {
      const f = field(k), need = rule(k) === "required", x = str(k);
      if (f.type === "checkbox") { if (need && v[k] !== true) e[k] = "Please accept to continue"; }
      else if (!x) { if (need) e[k] = f.type === "select" || k === "country" ? "Choose one" : `Enter your ${f.label.toLowerCase()}`; }
      else if (f.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(x)) e[k] = "Enter a valid email address";
      else if (f.type === "tel" && !/^[0-9 ()-]{5,20}$/.test(x)) e[k] = "Digits only, without the country code";
      else if (f.type === "url" && !/^(https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i.test(x)) e[k] = "Enter a website such as example.com";
      else if (k === "username" && name && !name.ok) e[k] = name.text;
    }
    if (s.key === "account") {
      if (passwordProblems(pw, undefined, context).length) e.password = "Choose a password that meets every rule below";
      if (pw !== pw2) e.confirmPassword = "The passwords do not match"; else if (!pw2) e.confirmPassword = "Repeat your password";
    }
    setBad(e); focusFirst(e); return !Object.keys(e).length;
  };
  const focusFirst = (e: Record<string, string>) => { if (Object.keys(e).length) setTimeout(() => top.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(), 30); };
  const go = (n: number) => { say(null); setBad({}); setStep(n); top.current?.scrollIntoView({ block: "nearest" }); };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (step < steps.length - 1) { if (check(step)) go(step + 1); return; }
    if (running.current || !check(step)) return;
    if (opts?.captcha && !human) return say("Please confirm that you are human");
    running.current = true; setBusy(true); say(null);
    try {
      const values = Object.fromEntries(Object.entries(v).filter(([k]) => k !== "fullName" && !NAMES.includes(k) && rule(k) !== "hidden")); const dialRule = rule("dialCode") !== "hidden";
      const trap = top.current?.querySelector<HTMLInputElement>('input[name="website2"]')?.value;
      const r = await post<Pending>("/auth/signup", { level: "super", invitationCode: invited ? code.trim() : undefined, password: pw, confirmPassword: pw2, captcha: human, ...(trap ? { website2: trap } : {}),
        values: { ...values, fullName: str("fullName"), ...(dialRule ? { dialCode: DIAL_CODES.find((x) => x.code === dial)?.dial ?? "" } : {}) } });
      setReg(r); setSentAt(Date.now()); try { sessionStorage.setItem(KEEP, JSON.stringify({ registrationId: r.registrationId, email: r.email, needsApproval: r.needsApproval, codeWaiting: r.codeWaiting, at: Date.now() })); } catch { /* private window */ }
    } catch (x) {
      const a = x as ApiError; setHuman(undefined); setHumanTry((n) => n + 1);
      const f = Object.fromEntries((a.fields ?? []).map((p) => [p.path === "firstName" || p.path === "lastName" ? "fullName" : p.path === "dialCode" ? "mobile" : p.path, p.message]));
      // Somebody else took the name a moment ago: look for a free one instead of leaving the person to guess.
      const taken = !!f.username;
      if (taken) { if (!nameTouched.current) delete f.username; proposed.current = { from: "", name: "" }; askAgain((n) => n + 1); }
      const at = steps.findIndex((s) => s.fields.some((k) => f[k]) || (s.key === "you" && f.fullName)); if (at >= 0) setStep(at);
      const swapped = taken && !nameTouched.current;
      setBad(f); focusFirst(f); say(swapped ? "Somebody just took that username. Another free one is filled in, please try again." : a.message ?? "Could not create the account");
    }
    running.current = false; setBusy(false);
  };
  const verify = async (digits: string) => {
    if (!reg || digits.length !== 6 || running.current) return;
    running.current = true; setBusy(true); say(null);
    try { const r = await post<Result>(`/auth/signup/${reg.registrationId}/verify`, { code: digits, remember: false }); try { sessionStorage.removeItem(KEEP); } catch { /* ignore */ } setDone(r); }
    catch (x) { setOtp(""); say((x as ApiError).message); }
    running.current = false; setBusy(false);
  };
  const resend = async () => { if (!reg) return; say(null); try { const r = await post<{ codeWaiting?: boolean }>(`/auth/signup/${reg.registrationId}/resend`); setReg({ ...reg, codeWaiting: r.codeWaiting }); setSentAt(Date.now()); } catch (x) { say((x as ApiError).message); } };
  const startOver = () => { try { sessionStorage.removeItem(KEEP); } catch { /* ignore */ } setReg(null); setOtp(""); say(null); setStep(0); };
  const enter = async () => { setEntering(true); say(null); try { await finishSignIn(done?.stage ?? "FULL", false); } catch (x) { setEntering(false); say((x as ApiError).message); } };

  const control = (k: string) => {
    const f = field(k), error = bad[k], required = rule(k) === "required", common = { label: f.label, icon: ICON[k], error, required };
    if (f.type === "checkbox") return (
      <div key={k} className="sm:col-span-2">
        <label className="af-check"><input type="checkbox" checked={v[k] === true} aria-invalid={!!error || undefined} onChange={(e) => set(k, e.target.checked)} /><i aria-hidden /><span>{f.label}{required && <b className="text-(--bad)" aria-hidden> *</b>}</span>
          {(k === "terms" || k === "privacy") && legal?.[k] && <button type="button" className="px-link" onClick={(e) => { e.preventDefault(); setReading(k); }}>Read</button>}</label>
        {error && <p className="af-err ps-7">{error}</p>}
      </div>);
    if (k === "country") return <AuthCombo key={k} {...common} strict options={PLACES} value={str(k)} onChange={(c) => { if (c === v.country) return; setV((x) => ({ ...x, country: c, state: "", city: "" })); setBad({}); if (!dialTouched.current && !str("mobile") && DIAL_CODES.some((d) => d.code === c)) setDial(c); }} />;
    if (k === "state" || k === "city") {
      const q = (s: string) => `/auth/signup/places?list=${k === "state" ? "states" : "cities"}&country=${str("country")}${k === "city" && str("state") ? `&state=${encodeURIComponent(str("state"))}` : ""}&q=${encodeURIComponent(s)}`;
      return <AuthCombo key={`${k}${v.country}${k === "city" ? v.state : ""}`} {...common} value={String(v[k] ?? "")} onChange={(x) => set(k, x)} load={async (s) => (str("country") ? (await api<{ items: string[] }>(q(s))).items : [])} />;
    }
    if (k === "mobile") return <AuthField key={k} {...common} type="tel" dir="ltr" autoComplete="tel-national" maxLength={20} value={str(k) ? String(v[k]) : ""} onChange={(e) => set(k, e.target.value)}
      before={rule("dialCode") === "hidden" ? undefined : <DialPicker className="af-dial" code={dial} onChange={(c) => { dialTouched.current = true; setDial(c); }} />} />;
    if (f.type === "language") return <AuthSelect key={k} {...common} value={str(k)} onChange={(e) => set(k, e.target.value)}>{LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.native}</option>)}</AuthSelect>;
    if (f.type === "select") return <AuthSelect key={k} {...common} value={str(k)} onChange={(e) => set(k, e.target.value)}><option value="">Choose</option>{f.options?.map((o) => <option key={o}>{o}</option>)}</AuthSelect>;
    const wide = k === "address" || k === "username" || (k === "companyName");
    return <AuthField key={k} {...common} className={wide ? "sm:col-span-2" : undefined} type={f.type === "email" ? "email" : "text"} inputMode={f.type === "url" ? "url" : undefined} autoCapitalize={k === "username" || k === "email" ? "none" : undefined} spellCheck={false} maxLength={f.max}
      readOnly={k === "email" && !!opts?.invitation?.email} autoComplete={FILL[k]} value={String(v[k] ?? "")} onChange={(e) => { if (k === "username") nameTouched.current = true; set(k, k === "username" ? e.target.value.toLowerCase() : e.target.value); }}
      hint={k === "username" && name ? <span className={name.ok ? "text-(--ok)" : "text-(--bad)"}>{name.text}{name.suggestion && <> <button type="button" className="px-link" data-no-translate onClick={() => set("username", name.suggestion!)}>{name.suggestion}</button></>}</span> : k === "username" ? "\u00a0" : undefined} />;
  };

  const login = onLogin ? <a href="/login" onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); onLogin(); }}>Login</a> : <Link href="/login">Login</Link>;
  const error = err && <div key={err.n} className="px-shake"><Alert>{err.text}</Alert></div>;
  const closed = !invited && opts && !opts.publicSignup;
  const screen = done ? "done" : reg ? "verify" : invited && !opts ? "code" : closed ? "closed" : `step${step}`;
  const free = opts?.free, inv = opts?.invitation;

  return (
    <div className="px-form" ref={top}>
      <Entering on={entering} title="Welcome to SampBidx" text="Opening your workspace" />
      {!done && !reg && (
        <div className="px-title">
          <h1>{invited ? (inv ? `Create your ${LEVEL_NAME[inv.level]} account` : "Join your organisation") : "Create a free account"}</h1>
          <p>{inv ? <>Invited to <b className="text-(--text)" data-no-translate>{inv.organisation}{inv.team ? ` · ${inv.team}` : ""}</b></> : invited ? "Enter the invitation code you received." : opts && !free ? "We confirm your email, then the SampBidX team approves your organisation." : "Your own workspace, ready as soon as your email is confirmed."}</p>
          {free && <div className="px-perks"><span><Rocket /><span data-no-translate>{free.plan}</span> <span>plan</span></span>{free.trialDays && <span><CalendarClock /><b>{free.trialDays}</b> <span>days free trial</span></span>}</div>}
        </div>
      )}
      {!done && !reg && opts && !closed && (
        <ol className="px-steps" aria-label="Progress" style={{ "--at": steps.length > 1 ? step / (steps.length - 1) : 1 } as React.CSSProperties}>
          {steps.map((s, i) => <li key={s.key} data-state={i < step ? "done" : i === step ? "now" : undefined} aria-current={i === step ? "step" : undefined}><button type="button" disabled={i >= step} onClick={() => go(i)}><span>{i < step ? <Check /> : s.icon}</span>{s.label}</button></li>)}
        </ol>
      )}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={screen} initial={{ opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -18 }} transition={{ duration: 0.18 }}>
          {screen === "code" && (
            <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (!code.trim()) return setCodeErr("Enter your invitation code"); setCodeErr(undefined); setBusy(true); await loadOptions(code.trim()); setBusy(false); }}>
              <AuthField label="Invitation code" icon={<Ticket />} error={codeErr} placeholder="SBX-XXXX-XXXX-XXXX" className="[&_input]:font-mono [&_input]:uppercase [&_input]:tracking-wider" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} hint="An administrator of your organisation creates it. The code decides your role and team." />
              <AuthButton type="submit" busy={busy}>Check code</AuthButton>
            </form>
          )}
          {screen === "closed" && <Alert tone="info">Sign-up for new organisations is closed at the moment. If your organisation already uses SampBidx, ask its administrator for an invitation.</Alert>}
          {screen.startsWith("step") && (opts ? (
            <form onSubmit={submit} noValidate>
              <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
                {steps[step].key === "you" && <AuthField label="Full name" icon={<UserRound />} required className="sm:col-span-2" error={bad.fullName} autoComplete="name" maxLength={120} value={String(v.fullName ?? "")} onChange={(e) => set("fullName", e.target.value)} />}
                {steps[step].fields.filter((k) => field(k).type !== "checkbox").map(control)}
                {steps[step].key === "account" && <>
                  <PasswordField label="Password" required error={bad.password} value={pw} onChange={(x) => { setPw(x); setBad((b) => ({ ...b, password: "" })); }} />
                  <PasswordField label="Confirm password" required error={bad.confirmPassword || (pw2 && pw2 !== pw ? "The passwords do not match" : undefined)} value={pw2} onChange={(x) => { setPw2(x); setBad((b) => ({ ...b, confirmPassword: "" })); }} />
                  <div className="sm:col-span-2"><StrengthMeter password={pw} context={context} /></div>
                  {steps[step].fields.filter((k) => field(k).type === "checkbox").map(control)}
                  {opts.captcha && <div className="sm:col-span-2"><HumanCheck key={humanTry} {...opts.captcha} onAnswer={setHuman} /></div>}
                  {!opts.emailDelivery && <div className="sm:col-span-2"><Alert tone="info">E-mail verification is not set up on this server yet, so the next step may not be able to send your code.</Alert></div>}
                </>}
              </div>
              <div className="px-trap" aria-hidden><label>Leave this empty<input name="website2" tabIndex={-1} autoComplete="off" /></label></div>
              {err && <div className="mt-4">{error}</div>}
              <div className="mt-5 flex gap-3">
                {step > 0 && <button type="button" className="ab ghost" onClick={() => go(step - 1)}><span className="ab-in"><ArrowLeft /><span>Back</span></span></button>}
                <AuthButton type="submit" busy={busy} icon={step < steps.length - 1 ? <ArrowRight /> : <ShieldCheck />}>{step < steps.length - 1 ? "Continue" : busy ? "Creating your account" : "Create account"}</AuthButton>
              </div>
              <p className="mt-3 text-xs muted">Fields marked with * are needed.</p>
            </form>
          ) : err ? error : <div className="px-wait" aria-hidden><i /><i /><i /><i /></div>)}
          {screen === "verify" && reg && (
            <form className="mx-auto max-w-sm space-y-5 text-center" onSubmit={(e) => { e.preventDefault(); void verify(otp); }}>
              <div className="px-mail" aria-hidden><Mail /></div>
              <div className="px-title"><h1>Check your email</h1><p>{reg.codeWaiting ? "The mail server is slow at the moment. Your 6-digit code goes out as soon as it answers, to" : "We sent a 6-digit code to"} <b className="text-(--text) wrap-anywhere" data-no-translate>{reg.email}</b>. <span>It works for 10 minutes.</span></p></div>
              <OtpInput value={otp} onChange={(x) => { setOtp(x); if (x.length === 6) void verify(x); }} invalid={!!err} />
              {error}
              <AuthButton type="submit" busy={busy} disabled={otp.length !== 6} icon={<ShieldCheck />}>{busy ? (reg.needsApproval ? "Confirming your email" : "Setting up your workspace") : "Verify email"}</AuthButton>
              <div className="flex flex-wrap justify-center gap-x-5 gap-y-2"><button type="button" disabled={left > 0 || busy} onClick={resend} className="px-link">{left > 0 ? `Send a new code in ${left}s` : "Send a new code"}</button><button type="button" disabled={busy} onClick={startOver} className="px-link">Change my details</button></div>
            </form>
          )}
          {screen === "done" && done && (done.status === "ACTIVE" ? (
            <div className="space-y-5">
              <div className="px-welcome"><Burst /><div className="px-title"><h1>{done.account ? "Your workspace is ready" : "Your account is ready"}</h1>{done.account && <p data-no-translate>{done.account.workspace}</p>}</div></div>
              {done.account && (
                <ul className="px-facts">
                  <Fact i={0} icon={<Check />} name="Email confirmed" value={done.account.email} own />
                  <Fact i={1} icon={<Building2 />} name="Workspace address" value={done.account.address} own />
                  {done.account.username && <Fact i={2} icon={<AtSign />} name="Username" value={done.account.username} own />}
                  <Fact i={3} icon={<Rocket />} name="Plan" value={done.account.plan} own />
                  <Fact i={4} icon={<CalendarClock />} name="Free trial" value={done.account.trialEndsAt ? `${fmtDate(done.account.trialStartsAt)} – ${fmtDate(done.account.trialEndsAt)}` : "No end date"} own={!!done.account.trialEndsAt} />
                  <Fact i={5} warn={done.welcomeEmail === "failed"} icon={done.welcomeEmail === "failed" ? <MailWarning /> : <Mail />} name="Welcome e-mail" value={done.welcomeEmail === "accepted" ? "Handed to the mail server" : done.welcomeEmail === "failed" ? "Could not be sent. You can go on without it." : "On its way"} />
                </ul>
              )}
              {error}
              <AuthButton type="button" onClick={enter} busy={entering} icon={<ArrowRight />}>Open my workspace</AuthButton>
            </div>
          ) : (
            <div className="space-y-4 text-center">
              <div className="px-mail" aria-hidden><Clock /></div>
              <div className="px-title"><h1>Request received</h1><p>Your email is confirmed. The SampBidX team will review your request and e-mail you when your organisation is ready. You will sign in with the password you just chose.</p></div>
              {done.ref && <p className="font-mono text-sm font-bold" data-no-translate>{done.ref}</p>}
            </div>
          ))}
        </motion.div>
      </AnimatePresence>
      {!(done?.status === "ACTIVE") && <div className="px-switch"><span>Already have an account?</span> {login}{!invited && !reg && !done && <><br /><span>Have an invitation code?</span> <Link href="/signup/invite">Join your organisation</Link></>}</div>}
      {reading && legal?.[reading] && typeof document !== "undefined" && createPortal(<Modal open wide onClose={() => setReading(null)} title={reading === "terms" ? "Terms and Conditions" : "Privacy Policy"}><div className="whitespace-pre-wrap text-sm leading-relaxed">{legal[reading]}</div></Modal>, document.querySelector(".px") ?? document.body)}
    </div>
  );
}

function Fact({ i, icon, name, value, own, warn }: { i: number; icon: ReactNode; name: string; value: string; /** Data of the person, never translated */ own?: boolean; warn?: boolean }) {
  return <li className={cx(warn && "warn")} style={{ animationDelay: `${0.15 + i * 0.09}s` }}><i>{icon}</i><span>{name}</span><b data-no-translate={own || undefined}>{value}</b></li>;
}
/** One short burst, then it stands still. */
function Burst() {
  return <div className="px-burst" aria-hidden>{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ "--r": `${i * 25.7}deg`, "--l": `${58 + (i % 3) * 16}px`, background: `var(--accent${["", "-2", "-3", "-4"][i % 4]})` } as React.CSSProperties} />)}<svg viewBox="0 0 80 80"><circle pathLength="1" cx="40" cy="40" r="34" /><path pathLength="1" d="M25 41 L36 52 L56 30" /></svg></div>;
}
