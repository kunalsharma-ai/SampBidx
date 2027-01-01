"use client";
import { useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { CheckCircle2, Paperclip, Send, X } from "lucide-react";
import { HumanCheck, type Captcha } from "@/components/auth/HumanCheck";
import { ApiError, post } from "@/lib/api";
import { toBase64 } from "@/lib/upload";
import { began as visit, track } from "./Measure";

export type Topic = "SUPPORT" | "DEMO" | "SALES";
const NAMES: Record<Topic, string> = { SUPPORT: "Support", DEMO: "Request a demo", SALES: "Sales and billing" };
const TEXT: Record<Topic, { subject: string; message: string }> = { SUPPORT: { subject: "", message: "What would you like to know?" }, DEMO: { subject: "Demo of SampBidx", message: "How many people work on bids, and what would you like to see?" }, SALES: { subject: "Question about plans", message: "How many people will use SampBidx, and what do you need?" } };
const MB = 1024 * 1024, KINDS = /\.(pdf|png|jpe?g|webp|gif|docx?|xlsx?|csv|txt)$/i;

/** One form for support, demos and sales. The server checks everything again and stores the enquiry before it sends any mail. */
export function EnquiryForm({ topics, first, files: mayFiles, company, phone, captcha, compact, subject = "" }: { topics: Topic[]; first?: Topic; files: boolean; company?: boolean; phone?: boolean; captcha: Captcha | null; compact?: boolean; subject?: string }) {
  const id = useId(), path = usePathname(), began = useRef(0), box = useRef<HTMLDivElement>(null), start = first && topics.includes(first) ? first : topics[0];
  const [topic, setTopic] = useState<Topic>(start), [f, setF] = useState({ name: "", email: "", company: "", phone: "", subject: subject || TEXT[start]?.subject || "", message: "", website: "" }), [files, setFiles] = useState<File[]>([]);
  const [bad, setBad] = useState<Record<string, string>>({}), [error, setError] = useState(""), [busy, setBusy] = useState(false), [human, setHuman] = useState<string>(), [done, setDone] = useState<{ ref: string | null; message: string; answerTime: string } | null>(null);
  useEffect(() => { began.current = Date.now(); }, []);
  const change = (t: Topic) => { setTopic(t); setF((o) => ({ ...o, subject: !o.subject || Object.values(TEXT).some((x) => x.subject === o.subject) ? TEXT[t].subject : o.subject })); };
  const add = (l: FileList | null) => {
    const all = [...files, ...Array.from(l ?? [])]; const say = (m: string) => setBad((b) => ({ ...b, files: m }));
    if (all.length > 3) return say("Add at most 3 files"); const odd = all.find((x) => !KINDS.test(x.name)); if (odd) return say(`${odd.name}: use PDF, pictures, Word, Excel, CSV or text`);
    if (all.some((x) => x.size > 5 * MB) || all.reduce((n, x) => n + x.size, 0) > 8 * MB) return say("Files can be 5 MB each and 8 MB together"); say(""); setFiles(all);
  };
  const send = async () => {
    const e: Record<string, string> = {}; if (f.name.trim().length < 2) e.name = "Please enter your name"; if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) e.email = "Please enter a valid e-mail address"; if (f.subject.trim().length < 3) e.subject = "Please enter a subject"; if (f.message.trim().length < 10) e.message = "Please describe your question in a few words";
    setBad(e); setError(""); if (Object.keys(e).length) { requestAnimationFrame(() => box.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus()); return; }
    setBusy(true);
    try {
      const sent = await Promise.all(files.map(async (x) => ({ name: x.name, mime: x.type, dataBase64: await toBase64(x) })));
      setDone(await post("/public/site/enquiries", { kind: topic, ...f, files: sent, page: path, ...visit(), took: Date.now() - began.current, captcha: human })); track("generate_lead", { kind: topic });
    } catch (x) { setBad(Object.fromEntries(x instanceof ApiError ? x.fields.map((p) => [p.path.split(".")[0], p.message]) : [])); setError(x instanceof Error ? x.message : "Your message could not be sent. Please try again."); } finally { setBusy(false); }
  };
  if (done) return <div className="s-done" role="status"><CheckCircle2 aria-hidden /><h3>Your message has been sent</h3><p>{done.message}</p>{done.answerTime && <p>{done.answerTime}</p>}{done.ref && <p>Your reference is <b>{done.ref}</b>.</p>}<button type="button" className="s-btn soft" onClick={() => { setDone(null); setFiles([]); setF((o) => ({ ...o, subject: TEXT[topic].subject, message: "" })); began.current = Date.now(); }}>Send another message</button></div>;
  const field = (k: "name" | "email" | "company" | "phone" | "subject", label: string, o: { type?: string; auto?: string; need?: boolean } = {}) => (
    <div className="f"><label htmlFor={id + k}>{label}{!o.need && <small>optional</small>}</label><input id={id + k} type={o.type ?? "text"} autoComplete={o.auto ?? "off"} value={f[k]} maxLength={160} required={o.need} aria-invalid={!!bad[k]} aria-describedby={bad[k] ? `${id + k}-e` : undefined} onChange={(e) => setF({ ...f, [k]: e.target.value })} />{bad[k] && <em id={`${id + k}-e`}>{bad[k]}</em>}</div>
  );
  return (
    <div ref={box} className={`s-form ${compact ? "compact" : ""}`} data-dock-away={compact ? undefined : true}>
      {topics.length > 1 && <div className="s-pills" role="group" aria-label="What is it about?">{topics.map((t) => <button key={t} type="button" aria-pressed={topic === t} onClick={() => change(t)}>{NAMES[t]}</button>)}</div>}
      <form noValidate onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <div className="two">{field("name", "Name", { auto: "name", need: true })}{field("email", "E-mail", { type: "email", auto: "email", need: true })}</div>
        {(company || phone) && <div className="two">{company && field("company", "Company", { auto: "organization" })}{phone && field("phone", "Phone", { type: "tel", auto: "tel" })}</div>}
        {field("subject", "Subject", { need: true })}
        <div className="f"><label htmlFor={`${id}m`}>Question</label><textarea id={`${id}m`} rows={compact ? 4 : 6} maxLength={5000} placeholder={TEXT[topic]?.message} value={f.message} aria-invalid={!!bad.message} aria-describedby={bad.message ? `${id}m-e` : undefined} onChange={(e) => setF({ ...f, message: e.target.value })} />{bad.message && <em id={`${id}m-e`}>{bad.message}</em>}</div>
        <div className="s-hp" aria-hidden="true"><label>Website<input tabIndex={-1} autoComplete="off" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} /></label></div>
        {mayFiles && <div className="f files"><label className="pick"><Paperclip className="size-4" aria-hidden />Add files<input type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.doc,.docx,.xls,.xlsx,.csv,.txt" onChange={(e) => { add(e.target.files); e.target.value = ""; }} /></label><small>Optional, up to 3 files</small>
          {files.map((x, i) => <span key={x.name + i} className="file">{x.name}<button type="button" aria-label={`Remove ${x.name}`} onClick={() => setFiles(files.filter((_, n) => n !== i))}><X className="size-3.5" /></button></span>)}{bad.files && <em role="alert">{bad.files}</em>}</div>}
        {captcha && <HumanCheck {...captcha} onAnswer={setHuman} />}
        {error && <p className="err" role="alert">{error}</p>}
        <button type="submit" className="s-btn main big" disabled={busy}><Send className="size-4" aria-hidden />{busy ? "Sending" : topic === "DEMO" ? "Request the demo" : "Submit enquiry"}</button>
        <p className="fine">We use your details only to answer you. See our <a href="/privacy-policy">privacy policy</a>.</p>
      </form>
    </div>
  );
}
