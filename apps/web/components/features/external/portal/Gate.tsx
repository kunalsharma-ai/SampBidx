"use client";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { motion } from "motion/react";
import { ArrowLeft, ArrowRight, Check, KeyRound, LogOut, MailCheck, ShieldCheck, UserRound } from "lucide-react";
import { EXT_SIDE_LABEL, type ExtSide } from "@sampbidx/core";
import { Logo } from "@/components/brand/Logo";
import { AuthButton, AuthField, useAwake } from "@/components/auth/fields";
import { Alert, OtpInput, PasswordField, StrengthMeter } from "@/components/auth/forms";
import { PublicLanguagePicker } from "@/components/PageTranslator";
import { Empty, errorText } from "@/components/ui";
import { ApiError, post } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import type { PortalMe } from "./context";

export interface Brand { side: ExtSide; sideLabel: string; workspace: string; company: { name: string; logoUrl: string | null }; host: { name: string; logoUrl: string | null } }
export function Mark({ name, logo, className }: { name: string; logo?: string | null; className?: string }) {
  const [broken, setBroken] = useState(false); const letters = name.split(/\s+/).slice(0, 2).map((x) => x[0] ?? "").join("").toUpperCase();
  // eslint-disable-next-line @next/next/no-img-element
  return <span className={`xp-mark ${className ?? ""}`} aria-hidden data-no-translate>{logo && !broken ? <img src={logo} alt="" onError={() => setBroken(true)} /> : letters}</span>;
}
export const Root = ({ side, children, className }: { side: ExtSide; children: ReactNode; className?: string }) => <div className={`ws ws-public xp mode-light ${className ?? ""}`} data-side={side}>{children}</div>;
export const Loading = ({ side }: { side: ExtSide }) => <Root side={side}><div className="xp-load" role="status" aria-label="Loading"><div className="grid justify-items-center gap-6"><span className="xp-logo !px-4 !py-2.5"><Logo animated height={38} /></span><i aria-hidden /><p className="text-sm font-semibold">Your workspace opens</p></div></div></Root>;

const WORDS: Record<ExtSide, [string, string, string[]]> = {
  CLIENT: ["Your research projects, from the first request to the result", "Send a request, read the quotation and answer it with one click.", ["Send requests in a few minutes", "Compare, accept or change quotations", "Follow every project"]],
  VENDOR: ["Good work deserves good projects", "Read new requests, send your quotation and see at once how far it is.", ["Requests made for you", "Quotations with drafts and versions", "Awarded projects in one place"]],
};
/** Page around everything that happens before somebody is in. */
export function Gate({ side, slug, children, title, text }: { side: ExtSide; slug: string; title: string; text?: ReactNode; children: ReactNode }) {
  const { data: b, error } = useApi<Brand>(`/ext/${slug}/brand?side=${side}`, { shouldRetryOnError: false }), w = WORDS[side];
  if (error && !b) return <Root side={side}><div className="xp-gate p-4"><div className="xp-card m-auto"><Empty title="This workspace cannot be opened" text={errorText(error)} /></div></div></Root>;
  return (
    <Root side={side}><div className="xp-gate"><div className="mx-auto flex w-full max-w-7xl flex-col px-4 py-5 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><span className="xp-logo"><Logo height={28} /></span>{b && <><span aria-hidden className="h-8 w-px bg-white/30" /><Mark name={b.company.name} logo={b.company.logoUrl} /></>}</div><PublicLanguagePicker className="rounded-xl border border-white/30 bg-transparent px-2.5 py-2 text-sm font-semibold text-white outline-none [&_option]:text-black" /></header>
      <main className="grid flex-1 items-center gap-10 py-8 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="hidden min-w-0 text-white lg:block"><motion.p initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="text-sm font-bold text-white/85">{EXT_SIDE_LABEL[side]}</motion.p><motion.h2 initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.06 }} className="mt-2 max-w-xl text-4xl font-extrabold leading-[1.1] tracking-tight text-balance xl:text-5xl">{w[0]}</motion.h2><motion.p initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.12 }} className="mt-4 max-w-lg text-lg text-white/90">{w[1]}</motion.p>
          <ul className="mt-8 grid max-w-md gap-3 border-t border-white/20 pt-6">{w[2].map((x) => <li key={x} className="flex items-center gap-3 font-semibold"><span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-lg bg-white/15"><Check className="size-4" /></span>{x}</li>)}</ul></div>
        <motion.section initial={{ opacity: 0, y: 24, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: "spring", stiffness: 220, damping: 26 }} className="xp-card mx-auto">
          {b && <div className="mb-6 flex items-center gap-3 rounded-2xl bg-(--surface-2) p-3"><Mark name={b.company.name} logo={b.company.logoUrl} /><div className="min-w-0"><p className="break-words font-extrabold leading-tight" data-no-translate>{b.company.name}</p><p className="mt-0.5 break-words text-xs muted"><span>{b.sideLabel}</span> <span>of</span> <span data-no-translate>{b.host.name}</span></p></div></div>}
          <h1 className="text-2xl font-extrabold tracking-tight">{title}</h1>{text && <div className="mt-1.5 text-sm muted">{text}</div>}<div className="mt-6">{children}</div>
        </motion.section>
      </main>
      <footer className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-xs text-white/85"><span className="inline-flex items-center gap-1.5"><ShieldCheck aria-hidden className="size-4" />Each company sees only its own workspace</span><span>Powered by SampBidx</span></footer>
    </div></div></Root>
  );
}
const useSend = () => { const [busy, setBusy] = useState(false), [bad, setBad] = useState<string | null>(null), [fields, setFields] = useState<Record<string, string>>({}); return { busy, bad, fields, setBad, send: async (f: () => Promise<unknown>) => { setBusy(true); setBad(null); setFields({}); try { await f(); return true; } catch (e) { setBad(errorText(e)); setFields(e instanceof ApiError ? Object.fromEntries(e.fields.map((x) => [x.path, x.message])) : {}); return false; } finally { setBusy(false); } } }; };

export function Login({ side, slug, onIn }: { side: ExtSide; slug: string; onIn: () => Promise<unknown> }) {
  const [name, setName] = useState(""), [password, setPassword] = useState(""), [forgot, setForgot] = useState(false), [sent, setSent] = useState(false), { busy, bad, setBad, send } = useSend(), awake = useAwake();
  if (forgot) return <Gate side={side} slug={slug} title={sent ? "Look into your e-mails" : "Forgot your password?"} text={sent ? undefined : "We send you a link to choose a new one."}>{sent ? <div className="space-y-5"><Alert tone="ok">If this account exists, an e-mail is on its way. The link in it works once.</Alert><p className="flex items-start gap-2 text-sm muted"><MailCheck aria-hidden className="mt-0.5 size-4 shrink-0" /><span>Nothing there after a few minutes? Look into the spam folder, or ask your account manager.</span></p><AuthButton type="button" icon={<ArrowLeft className="size-4" />} onClick={() => { setForgot(false); setSent(false); }}>Back to sign in</AuthButton></div>
    : <form className="space-y-5" onSubmit={async (e) => { e.preventDefault(); if (await send(() => post(`/ext/${slug}/password/forgot`, { username: name }))) setSent(true); }}>{bad && <Alert>{bad}</Alert>}<AuthField label="Username or e-mail" icon={<UserRound />} autoComplete="username" required autoFocus value={name} onChange={(e) => setName(e.target.value)} /><AuthButton type="submit" busy={busy} disabled={!name.trim()}>Send the link</AuthButton><button type="button" className="px-link" onClick={() => { setForgot(false); setBad(null); }}>Back to sign in</button></form>}</Gate>;
  return <Gate side={side} slug={slug} title="Welcome back" text="Sign in with the username from your invitation."><form className="space-y-5" onSubmit={async (e) => { e.preventDefault(); await send(async () => { await post(`/ext/${slug}/login`, { username: name, password }); setPassword(""); await onIn(); }); }}>{bad && <Alert>{bad}</Alert>}<AuthField label="Username" icon={<UserRound />} autoComplete="username" autoCapitalize="none" spellCheck={false} required value={name} onChange={(e) => setName(e.target.value)} /><PasswordField label="Password" autoComplete="current-password" required value={password} onChange={setPassword} /><AuthButton type="submit" busy={busy} disabled={!awake || !name.trim() || !password} icon={<ArrowRight className="size-4 rtl:rotate-180" />}>Sign in</AuthButton><button type="button" className="px-link" onClick={() => { setForgot(true); setBad(null); }}>Forgot password?</button></form></Gate>;
}

function NewPassword({ context, current, busy, bad, fields, submit, label }: { context: string[]; current?: boolean; busy: boolean; bad: string | null; fields: Record<string, string>; submit: (current: string, next: string) => void; label: string }) {
  const [now, setNow] = useState(""), [a, setA] = useState(""), [b, setB] = useState(""), wrong = b && a !== b ? "The passwords are different" : undefined;
  return <form className="space-y-5" onSubmit={(e: FormEvent) => { e.preventDefault(); if (a === b) submit(now, a); }}>{bad && <Alert>{bad}</Alert>}{current && <PasswordField label="Temporary password" autoComplete="current-password" required autoFocus value={now} onChange={setNow} error={fields.currentPassword} />}<PasswordField label="New password" required value={a} onChange={setA} error={fields.newPassword} /><StrengthMeter password={a} context={context} /><PasswordField label="Confirm password" required value={b} onChange={setB} error={wrong} /><AuthButton type="submit" busy={busy} disabled={!a || a !== b || (current && !now)} icon={<KeyRound className="size-4" />}>{label}</AuthButton></form>;
}
/** The page behind the one-time link of an invitation or a forgotten password. The token stays in the part of the address that is never sent to a server. */
export function PasswordLink({ side, slug, onIn }: { side: ExtSide; slug: string; onIn: () => Promise<unknown> }) {
  const router = useRouter(), [token, setToken] = useState<string | null>(null), [who, setWho] = useState<{ name: string; username: string; kind: "INVITE" | "RESET" } | null>(null), [dead, setDead] = useState<string | null>(null), { busy, bad, fields, send } = useSend(), once = useRef(false), home = `/${side === "CLIENT" ? "client" : "vendor"}-workspace/${slug}`;
  useEffect(() => { if (once.current) return; once.current = true; const t = window.location.hash.slice(1); if (!t) return setDead("This link is not complete. Open it again from the e-mail."); setToken(t); post<typeof who>(`/ext/${slug}/password/open`, { token: t }).then(setWho).catch((e) => setDead(errorText(e))); }, [slug]);
  if (dead) return <Gate side={side} slug={slug} title="This link does not work"><div className="space-y-5"><Alert>{dead}</Alert><AuthButton type="button" onClick={() => router.replace(home)}>Go to sign in</AuthButton></div></Gate>;
  return <Gate side={side} slug={slug} title={who?.kind === "INVITE" ? "Welcome to your workspace" : "Choose a new password"} text={who && <><span data-no-translate>{who.name}</span>, <span>your username is</span> <b className="text-(--text)" data-no-translate>{who.username}</b></>}>{!who ? <p className="text-sm muted" role="status">One moment, the link is checked.</p> : <NewPassword label={who.kind === "INVITE" ? "Save and open my workspace" : "Save password"} context={[who.username, ...who.name.split(/\s+/)]} busy={busy} bad={bad} fields={fields} submit={(_, next) => void send(async () => { await post(`/ext/${slug}/password/choose`, { token, newPassword: next }); router.replace(home); await onIn(); })} />}</Gate>;
}

/** Between the password and the workspace: a new password, the code, or setting the code up. */
export function Stage({ side, slug, me, onIn, onOut }: { side: ExtSide; slug: string; me: PortalMe; onIn: () => Promise<unknown>; onOut: () => Promise<unknown> }) {
  const { busy, bad, fields, setBad, send } = useSend(), [code, setCode] = useState(""), out = <button type="button" className="px-link mt-6 inline-flex items-center gap-1.5" onClick={() => void onOut()}><LogOut aria-hidden className="size-4" />Sign out</button>;
  const verify = (path: string, c: string) => void send(async () => { await post(`/ext/${slug}/mfa/${path}`, { code: c }); await onIn(); }).then((ok) => { if (!ok) setCode(""); });
  if (me.stage === "PASSWORD_CHANGE") return <Gate side={side} slug={slug} title="Choose your own password" text="The first password was only temporary."><NewPassword current label="Save and continue" context={[me.username, ...me.name.split(/\s+/)]} busy={busy} bad={bad} fields={fields} submit={(currentPassword, newPassword) => void send(async () => { await post(`/ext/${slug}/password`, { currentPassword, newPassword }); await onIn(); })} />{out}</Gate>;
  if (me.stage === "MFA") return <Gate side={side} slug={slug} title="One more step" text="Enter the 6 digits from your authenticator app."><div className="space-y-5">{bad && <Alert>{bad}</Alert>}<OtpInput value={code} invalid={!!bad} onChange={(v) => { setCode(v); setBad(null); if (v.length === 6) verify("verify", v); }} /><AuthButton type="button" busy={busy} disabled={code.length < 6} onClick={() => verify("verify", code)}>Continue</AuthButton></div>{out}</Gate>;
  return <Gate side={side} slug={slug} title="Protect your account" text="This workspace asks for a code from an authenticator app at every sign-in."><MfaSetup slug={slug} busy={busy} bad={bad} code={code} setCode={(v) => { setCode(v); setBad(null); }} confirm={(c) => verify("confirm", c)} />{out}</Gate>;
}
export function MfaSetup({ slug, busy, bad, code, setCode, confirm }: { slug: string; busy: boolean; bad: string | null; code: string; setCode: (v: string) => void; confirm: (code: string) => void }) {
  const [s, setS] = useState<{ secret: string; svg: string } | null>(null), [fail, setFail] = useState<string | null>(null), once = useRef(false);
  useEffect(() => { if (once.current) return; once.current = true; post<{ secret: string; otpauthUrl: string }>(`/ext/${slug}/mfa/setup`).then(async (r) => setS({ secret: r.secret, svg: await QRCode.toString(r.otpauthUrl, { type: "svg", margin: 1 }) })).catch((e) => setFail(errorText(e))); }, [slug]);
  if (fail) return <Alert>{fail}</Alert>; if (!s) return <p role="status" className="text-sm muted">One moment.</p>;
  return <div className="space-y-5"><ol className="list-decimal space-y-2 ps-5 text-sm"><li>Open an authenticator app on your phone, for example Google Authenticator or Microsoft Authenticator.</li><li>Scan this picture, or type the key.</li><li>Enter the 6 digits the app shows.</li></ol><div role="img" aria-label="QR code for the authenticator app" className="mx-auto size-44 overflow-hidden rounded-2xl border bg-white p-2 [&_svg]:size-full" dangerouslySetInnerHTML={{ __html: s.svg }} /><p className="text-center text-xs font-bold tracking-wider wrap-anywhere" data-no-translate>{s.secret.replace(/(.{4})/g, "$1 ")}</p>{bad && <Alert>{bad}</Alert>}<OtpInput autoFocus={false} value={code} invalid={!!bad} onChange={(v) => { setCode(v); if (v.length === 6) confirm(v); }} /><AuthButton type="button" busy={busy} disabled={code.length < 6} onClick={() => confirm(code)}>Confirm</AuthButton></div>;
}
