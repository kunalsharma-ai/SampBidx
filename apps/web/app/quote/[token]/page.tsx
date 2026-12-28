"use client";
import { use, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, BadgeCheck, Building2, KeyRound, Mail, PencilLine } from "lucide-react";
import { HumanCheck, type Captcha } from "@/components/auth/HumanCheck";
import { COUNTRY_OPTIONS, One, Picker } from "@/components/features/ops/bits";
import { Notice } from "@/components/features/quotes/portal/Notice";
import { PortalPage } from "@/components/features/quotes/portal/shell";
import { VendorSpace } from "@/components/features/quotes/portal/VendorSpace";
import type { VendorView } from "@/components/features/quotes/portal/answer";
import { Button, Empty, Field, Input, Skeleton, Textarea, errorText } from "@/components/ui";
import { ApiError, post } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import { useApi } from "@/lib/hooks";

interface Landing { organisation: string; logoUrl: string | null; ref: string; title: string; deadline: string; open: boolean; newVendors: boolean; captcha: Captcha | null }
interface Session { session: string; known: boolean }
const fieldsOf = (e: unknown) => Object.fromEntries(e instanceof ApiError ? e.fields.map((f) => [f.path, f.message]) : []);

/** The shared link of a request: prove the e-mail address, confirm or register the company, then quote. */
export default function SharedLink({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params); const slot = `sbx-quote-${token.slice(-12)}`; const { data: l, error } = useApi<Landing>(`/public/quote/${token}`); const [s, setS] = useState<Session | null>(null); const [ready, setReady] = useState(false); const [ended, setEnded] = useState(false);
  useEffect(() => { try { const v = sessionStorage.getItem(slot); if (v) setS(JSON.parse(v) as Session); } catch { /* private mode */ } setReady(true); }, [slot]);
  const keep = (v: Session | null) => { setS(v); try { if (v) sessionStorage.setItem(slot, JSON.stringify(v)); else sessionStorage.removeItem(slot); } catch { /* private mode */ } };
  const base = s?.known ? `/public/vendor/${s.session}` : null; const { data: d, error: lost, mutate } = useApi<VendorView>(base); useEffect(() => { if (lost && (lost as ApiError).status === 404) { keep(null); setEnded(true); } }, [lost]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <PortalPage organisation={l?.organisation} logoUrl={l?.logoUrl} reference={l?.ref} title={l?.title} deadline={d?.ownDeadline ?? l?.deadline} open={l?.open}>
      {error ? <div className="vq-panel p-6"><Empty title="This link is not available any more" text="Ask the company that sent it to you for a new one." /></div>
        : !l || !ready || (s?.known && !d && !lost) ? <Skeleton className="h-96" />
        : s?.known && d ? <VendorSpace base={base!} data={d} reload={() => mutate()} />
        : s ? <Register l={l} session={s.session} done={() => keep({ ...s, known: true })} />
        : <>{ended && <div className="mb-4"><Notice tone="info">Your session has ended. Confirm your e-mail address again. Your draft is still there.</Notice></div>}<Enter l={l} token={token} done={(v) => { setEnded(false); keep(v); }} /></>}
    </PortalPage>
  );
}

function Enter({ l, token, done }: { l: Landing; token: string; done: (s: Session) => void }) {
  const [email, setEmail] = useState(""); const [code, setCode] = useState(""); const [at, setAt] = useState<"email" | "code">("email"); const [busy, setBusy] = useState(false); const [bad, setBad] = useState(""); const box = useRef<HTMLInputElement>(null);
  const ask = async () => { setBusy(true); setBad(""); try { await post(`/public/quote/${token}/code`, { email }); setAt("code"); setCode(""); setTimeout(() => box.current?.focus(), 250); } catch (e) { setBad(errorText(e)); } setBusy(false); };
  const check = async (c = code) => { setBusy(true); setBad(""); try { const r = await post<Session>(`/public/quote/${token}/verify`, { email, code: c }); done({ session: r.session, known: r.known }); } catch (e) { setBad(errorText(e)); setBusy(false); } };
  const steps = [[Mail, "Confirm your e-mail", "We send you a code. No account and no password."], [Building2, l.newVendors ? "Check or add your company" : "Check your company", l.newVendors ? "Known vendors find their details filled in. New ones add them here." : "Your details are already filled in."], [PencilLine, "Send your quotation", "Prices, timeline and documents, step by step. Drafts are saved."]] as const;
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <section className="vq-panel p-6 shadow-(--shadow) sm:p-8"><AnimatePresence mode="wait" initial={false}>
        {at === "email" ? <motion.form key="e" initial={{ opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} onSubmit={(e) => { e.preventDefault(); void ask(); }} className="space-y-5"><span className="vq-ico"><Mail className="size-5" /></span><div><h2 className="text-2xl font-extrabold">Open the request</h2><p className="mt-1.5 text-sm muted">{l.open ? "Enter your business e-mail address. It keeps the request and your prices private." : `${new Date(l.deadline) < new Date() ? `This request closed on ${fmtDateTime(l.deadline)}.` : "This request is closed for new quotations."} Vendors who took part can still open their quotation.`}</p></div><Field label="Business e-mail" required error={bad || undefined}><Input type="email" autoComplete="email" autoFocus required maxLength={200} value={email} onChange={(e) => { setEmail(e.target.value); setBad(""); }} /></Field><Button size="lg" className="w-full" type="submit" loading={busy}>Send me the code<ArrowRight className="size-4 rtl:rotate-180" /></Button></motion.form>
          : <motion.form key="c" initial={{ opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} onSubmit={(e) => { e.preventDefault(); void check(); }} className="space-y-5"><span className="vq-ico"><KeyRound className="size-5" /></span><div><h2 className="text-2xl font-extrabold">Enter the code</h2><p className="mt-1.5 break-words text-sm muted">We sent 6 digits to <b className="text-(--text)" data-no-translate>{email}</b>. They work for 10 minutes.</p></div><Field label="Code" required icon={null} error={bad || undefined}><Input ref={box} className="vq-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => { const v = e.target.value.replace(/\D/g, ""); setCode(v); setBad(""); if (v.length === 6 && !busy) void check(v); }} /></Field><Button size="lg" className="w-full" type="submit" loading={busy} disabled={code.length !== 6}>Continue</Button><div className="flex flex-wrap justify-between gap-2 text-sm font-bold text-(--accent)"><button type="button" onClick={() => { setAt("email"); setBad(""); }}>Use another address</button><button type="button" disabled={busy} onClick={() => void ask()}>Send a new code</button></div></motion.form>}
      </AnimatePresence></section>
      <ol className="vq-panel divide-y px-6 sm:px-8">{steps.map(([I, t, x], i) => <motion.li key={t} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.35 + i * 0.1 }} className="flex gap-4 py-6"><span className="vq-ico"><I className="size-5" /></span><span className="min-w-0"><b className="block">{t}</b><span className="mt-1 block text-sm muted">{x}</span></span></motion.li>)}</ol>
    </div>
  );
}

function Register({ l, session, done }: { l: Landing; session: string; done: () => void }) {
  const [v, setV] = useState({ company: "", contact: "", designation: "", phone: "", country: "", city: "", website: "", about: "", services: "", fax: "" }); const [covers, setCovers] = useState<string[]>([]); const [bad, setBad] = useState<Record<string, string>>({}); const [fail, setFail] = useState(""); const [busy, setBusy] = useState(false); const [human, setHuman] = useState<string>(); const started = useRef(Date.now());
  const f = (k: keyof typeof v, label: string, required?: boolean, type?: string) => <Field label={label} required={required} error={bad[k]}><Input type={type} maxLength={200} value={v[k]} onChange={(e) => { setV({ ...v, [k]: e.target.value }); setBad({ ...bad, [k]: "" }); }} /></Field>;
  const send = async () => { setBusy(true); setFail(""); try { await post(`/public/quote-session/${session}/register`, { ...v, services: v.services.split(/[,\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 30), countriesCovered: covers, took: Date.now() - started.current, captcha: human }); done(); } catch (e) { setBad(fieldsOf(e)); setFail(errorText(e)); setBusy(false); } };
  return (
    <form className="vq-panel p-6 shadow-(--shadow) sm:p-8" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <div className="mb-6 flex items-start gap-4"><span className="vq-ico"><BadgeCheck className="size-5" /></span><div className="min-w-0"><h2 className="text-2xl font-extrabold">Add your company</h2><p className="mt-1.5 max-w-2xl text-sm muted">Your e-mail address is confirmed. We do not know your company yet. {l.organisation} receives these details and checks them. You can quote right away.</p></div></div>
      <div className="grid gap-4 sm:grid-cols-2">{f("company", "Company name", true)}{f("contact", "Contact person", true)}{f("phone", "Phone with country code", true, "tel")}{f("designation", "Job title")}<Field label="Country" required error={bad.country}><One label="Country" options={COUNTRY_OPTIONS} value={v.country} onChange={(x) => { setV({ ...v, country: x }); setBad({ ...bad, country: "" }); }} /></Field>{f("city", "City", true)}{f("website", "Website")}{f("services", "Services, separated by commas")}<Field label="Countries you cover"><Picker multiple label="Countries you cover" options={COUNTRY_OPTIONS} value={covers} onChange={setCovers} /></Field></div>
      <div className="mt-4"><Field label="About your company" optional><Textarea rows={3} className="!min-h-20" maxLength={2000} value={v.about} onChange={(e) => setV({ ...v, about: e.target.value })} /></Field></div>
      <input type="text" name="fax" tabIndex={-1} aria-hidden autoComplete="off" className="absolute -start-[9999px] size-px opacity-0" value={v.fax} onChange={(e) => setV({ ...v, fax: e.target.value })} />
      {l.captcha && <div className="mt-4"><HumanCheck {...l.captcha} onAnswer={setHuman} /></div>}{fail && <div className="mt-4"><Notice>{fail}</Notice></div>}
      <div className="mt-6 flex justify-end"><Button size="lg" type="submit" loading={busy}>Register and open the request<ArrowRight className="size-4 rtl:rotate-180" /></Button></div>
    </form>
  );
}
