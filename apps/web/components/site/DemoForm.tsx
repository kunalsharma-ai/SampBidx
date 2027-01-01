"use client";
import { useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { CalendarCheck, CheckCircle2 } from "lucide-react";
import { COUNTRIES, DEMO_DAYS_AHEAD, DEMO_INDUSTRIES, DEMO_TIMES } from "@sampbidx/core";
import { HumanCheck, type Captcha } from "@/components/auth/HumanCheck";
import { ApiError, post } from "@/lib/api";
import { began as visit, track } from "./Measure";

const EMPTY = { name: "", email: "", company: "", phone: "", country: "", industry: "", message: "", wishDate: "", wishTime: "", website: "" };
type Key = keyof typeof EMPTY;
const NAMES = [...COUNTRIES].sort((a, b) => a.name.localeCompare(b.name));
const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const nice = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

/** A request for a demo with a wished day and time. The team confirms it by e-mail; nothing is booked by itself. */
export function DemoForm({ captcha }: { captcha: Captcha | null }) {
  const id = useId(), path = usePathname(), start = useRef(0), box = useRef<HTMLDivElement>(null), [f, setF] = useState(EMPTY), [bad, setBad] = useState<Partial<Record<Key, string>>>({}), [error, setError] = useState(""), [busy, setBusy] = useState(false), [human, setHuman] = useState<string>(), [zone, setZone] = useState(""), [span, setSpan] = useState({ min: "", max: "" }), [done, setDone] = useState<{ ref: string | null; message: string; answerTime: string } | null>(null);
  useEffect(() => {
    start.current = Date.now(); setZone(Intl.DateTimeFormat().resolvedOptions().timeZone ?? "");
    const a = new Date(), b = new Date(); a.setDate(a.getDate() + 1); b.setDate(b.getDate() + DEMO_DAYS_AHEAD); setSpan({ min: day(a), max: day(b) });
    const region = (navigator.language.split("-")[1] ?? "").toUpperCase(); if (COUNTRIES.some((c) => c.code === region)) setF((o) => ({ ...o, country: o.country || region }));
  }, []);
  useEffect(() => { if (done) { box.current?.scrollIntoView({ block: "center" }); box.current?.focus(); } }, [done]);
  const check = () => {
    const e: Partial<Record<Key, string>> = {}, has = (k: Key, n: number, m: string) => { if (f[k].trim().length < n) e[k] = m; };
    has("name", 2, "Please enter your full name"); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = "Please enter a valid e-mail address"; has("company", 2, "Please enter your company"); if (f.phone.replace(/\D/g, "").length < 6) e.phone = "Please enter a contact number"; has("country", 2, "Please choose your country"); has("industry", 2, "Please choose your industry");
    has("message", 10, "Please tell us in a few words what you need"); if (!f.wishDate || f.wishDate < span.min || f.wishDate > span.max) e.wishDate = `Please choose a day from tomorrow, at most ${DEMO_DAYS_AHEAD} days ahead`; has("wishTime", 2, "Please choose a time"); return e;
  };
  const send = async () => {
    const e = check(); setBad(e); setError(""); if (Object.keys(e).length) { requestAnimationFrame(() => box.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus()); return; }
    setBusy(true);
    try { setDone(await post("/public/site/enquiries", { kind: "DEMO", ...f, subject: `Demo for ${f.company.trim()}`.slice(0, 160), timeZone: zone, page: path, ...visit(), took: Date.now() - start.current, captcha: human })); track("generate_lead", { kind: "DEMO" }); }
    catch (x) { setBad(Object.fromEntries(x instanceof ApiError ? x.fields.map((p) => [p.path.split(".")[0], p.message]) : [])); setError(x instanceof Error ? x.message : "Your request could not be sent. Please try again."); } finally { setBusy(false); }
  };
  if (done) return <div ref={box} tabIndex={-1} className="s-form s-done" role="status" data-dock-away><CheckCircle2 aria-hidden /><h2>Your request has reached us</h2><p>You asked for <b>{nice(f.wishDate)}, {f.wishTime}</b>{zone && ` (${zone})`}. We write to <b>{f.email}</b> to confirm the time or to suggest another one.</p>{done.answerTime && <p>{done.answerTime}</p>}{done.ref && <p>Your reference is <b>{done.ref}</b>.</p>}</div>;
  const about = (k: Key) => ({ id: id + k, value: f[k], "aria-invalid": !!bad[k], "aria-describedby": bad[k] ? `${id + k}-e` : undefined, required: true, onChange: (e: { target: { value: string } }) => { setF({ ...f, [k]: e.target.value }); if (bad[k]) setBad({ ...bad, [k]: undefined }); } });
  const wrap = (k: Key, label: string, inner: React.ReactNode) => <div className="f"><label htmlFor={id + k}>{label}</label>{inner}{bad[k] && <em id={`${id + k}-e`}>{bad[k]}</em>}</div>;
  const field = (k: Key, label: string, type: string, auto: string) => wrap(k, label, <input type={type} autoComplete={auto} maxLength={k === "phone" ? 40 : 120} {...about(k)} />);
  const choose = (k: Key, label: string, first: string, l: readonly (readonly [string, string])[], auto = "off") => wrap(k, label, <select autoComplete={auto} {...about(k)}><option value="" disabled>{first}</option>{l.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>);
  return (
    <div ref={box} className="s-form" data-dock-away><form noValidate onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <div className="two">{field("name", "Full name", "text", "name")}{field("email", "Business e-mail", "email", "email")}</div>
      <div className="two">{field("company", "Company name", "text", "organization")}{field("phone", "Contact number", "tel", "tel")}</div>
      <div className="two">{choose("country", "Country", "Choose a country", NAMES.map((c) => [c.code, c.name]), "country")}{choose("industry", "Industry", "Choose an industry", DEMO_INDUSTRIES.map((x) => [x, x]))}</div>
      {wrap("message", "Business requirements", <textarea rows={5} maxLength={5000} placeholder="How many people work on bids, and what would you like to see?" {...about("message")} />)}
      <div className="two">{wrap("wishDate", "Preferred date", <input type="date" min={span.min} max={span.max} {...about("wishDate")} />)}{choose("wishTime", "Preferred time", "Choose a time", DEMO_TIMES.map((x) => [x, x]))}</div>
      {zone && <p className="fine">Times are in your time zone, {zone.replace(/_/g, " ")}.</p>}
      <div className="s-hp" aria-hidden="true"><label>Website<input tabIndex={-1} autoComplete="off" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} /></label></div>
      {captcha && <HumanCheck {...captcha} onAnswer={setHuman} />}{error && <p className="err" role="alert">{error}</p>}
      <button type="submit" className="s-btn main big" disabled={busy}><CalendarCheck className="size-4" aria-hidden />{busy ? "Sending" : "Book My Free Demo"}</button>
      <p className="fine">We use your details only for this demo. See our <a href="/privacy-policy">privacy policy</a>.</p>
    </form></div>
  );
}
