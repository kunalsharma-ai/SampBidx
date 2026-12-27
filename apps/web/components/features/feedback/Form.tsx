"use client";
import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useSWRConfig } from "swr";
import { AlertTriangle, ArrowRight, Check, Copy, EyeOff, History, Info, MonitorUp, Plus, Send, ShieldCheck, Trash2, Undo2 } from "lucide-react";
import { checkAnswer, feedbackAccept, feedbackFileKind, fieldsOfCategory, isBuiltinField, moduleOfRoute } from "@sampbidx/core";
import { ApiError, post } from "@/lib/api";
import { fmtDateTime, cx } from "@/lib/format";
import { toBase64 } from "@/lib/upload";
import { APP } from "@/lib/routing";
import { Button, DropZone, Field, Input, PickedFiles, Select, Textarea, Toggle, errorText } from "@/components/ui";
import { CategoryMark, FeedbackSign, RatingPick, StatusPill, isFeedbackKey, openFeedback, type FeedbackField, type FormStart, type Setup } from "./shared";
import { canRecord, startRecording, useScreen } from "./record";

interface Draft { category: string; title: string; subject: string; module: string; description: string; priority: string; rating: number | null; answers: Record<string, string | boolean>; anonymous: boolean; files: File[]; recording: File | null }
const EMPTY: Draft = { category: "", title: "", subject: "", module: "", description: "", priority: "", rating: null, answers: {}, anonymous: false, files: [], recording: null };
/** What was typed stays while the panel is closed and while the person moves to another page. A new sign-in loads the page and empties it. */
let kept: Draft | null = null;
interface Receipt { id: string; ref: string; title: string; category: string; status: string; createdAt: string; anonymous: boolean; hidden: boolean }

/** Browser, system, kind of device and size of the window. Never cookies, addresses with their parameters, or anything typed elsewhere. */
function technical(route: string) {
  const ua = navigator.userAgent; const v = (r: RegExp) => ua.match(r)?.[1]; const browser = v(/Edg\/(\d+)/) ? `Edge ${v(/Edg\/(\d+)/)}` : v(/OPR\/(\d+)/) ? `Opera ${v(/OPR\/(\d+)/)}` : v(/Firefox\/(\d+)/) ? `Firefox ${v(/Firefox\/(\d+)/)}` : v(/Chrome\/(\d+)/) ? `Chrome ${v(/Chrome\/(\d+)/)}` : v(/Version\/(\d+).*Safari/) ? `Safari ${v(/Version\/(\d+)/)}` : "Unknown";
  const system = /Windows/.test(ua) ? "Windows" : /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "Unknown"; const w = window.innerWidth;
  return { browser, system, device: /iPad|Tablet/.test(ua) || (w >= 640 && w < 1024 && navigator.maxTouchPoints > 0) ? "Tablet" : /Mobi|iPhone|Android/.test(ua) ? "Phone" : "Computer", screen: `${w} × ${window.innerHeight}`, language: navigator.language, version: process.env.NEXT_PUBLIC_APP_VERSION ?? "", route };
}

/** A part of the form that is not one single field, with the same look as `Field`. */
function Block({ label, hint, error, required, children }: { label: string; hint?: string; error?: string; required?: boolean; children: ReactNode }) {
  return <div role="group" aria-label={label} className={cx("fld min-w-0", error && "fld-bad")}><div className="mb-1.5 text-[0.8rem] font-semibold">{label}{required && <span aria-hidden className="text-(--bad)"> *</span>}</div>{hint && <p className="-mt-1 mb-2 text-xs muted">{hint}</p>}{children}{error && <p role="alert" className="mt-1.5 flex items-center gap-1 text-xs font-medium text-(--bad)"><AlertTriangle aria-hidden className="size-3.5" />{error}</p>}</div>;
}

export function FeedbackForm({ setup, start, onDone, onLeave }: { setup: Setup; start?: FormStart; onDone?: () => void; /** A link in the confirmation was followed, or a screen recording began */ onLeave?: () => void }) {
  const path = usePathname() ?? ""; const { mutate } = useSWRConfig(); const moduleField = setup.fields.find((f) => f.key === "module");
  const guess = useMemo(() => { const m = moduleOfRoute(path); return m && moduleField?.options.includes(m) && !/^\/app\/feedback/.test(path) ? m : ""; }, [path, moduleField]);
  const [d, setD] = useState<Draft>(() => { const base = kept ?? { ...EMPTY, module: guess }; return { ...base, category: start?.category ?? base.category, title: start?.title ?? base.title, description: start?.description ?? base.description, rating: start?.rating ?? base.rating }; });
  const [errors, setErrors] = useState<Record<string, string>>({}); const [busy, setBusy] = useState<string | null>(null); const [fail, setFail] = useState(""); const [done, setDone] = useState<Receipt | null>(null); const box = useRef<HTMLFormElement>(null);
  // One key for one submission: a second click, or a second try after an interrupted connection, saves nothing twice
  const key = useRef(""); const sending = useRef(false); const uploaded = useRef(new Map<File, string>()); useEffect(() => { kept = done ? null : d; }, [d, done]);
  const set = (x: Partial<Draft>, ...clear: string[]) => { setD((o) => ({ ...o, ...x })); if (clear.length) setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !clear.includes(k)))); };
  const cat = setup.categories.find((c) => c.key === d.category); const fields = cat ? fieldsOfCategory(setup, cat.key) : []; const f = setup.files;

  const check = () => {
    const e: Record<string, string> = {}; if (!cat) e.category = "Choose a category"; const need = (k: string, empty: boolean, text: string) => { if (empty && fields.find((x) => x.key === k)?.required) e[k] = text; };
    need("title", !d.title.trim(), "Please enter a title"); if (d.title.trim() && d.title.trim().length < 3) e.title = "At least 3 characters"; if (d.description.trim().length < 5) e.description = "Please describe it in a few words"; need("subject", !d.subject.trim(), "Please enter a subject"); need("module", !d.module, "Choose the part it is about"); need("priority", !d.priority, "Choose a priority"); need("rating", d.rating === null, "Please give a rating"); need("files", !d.files.length, "Please add a file"); need("recording", !d.recording, "Please add a recording");
    for (const x of fields) if (!isBuiltinField(x.key)) { const r = checkAnswer(x, d.answers[x.key]); if ("problem" in r) e[`answers.${x.key}`] = r.problem; } return e;
  };
  const show = (e: Record<string, string>) => { setErrors(e); requestAnimationFrame(() => { const el = box.current?.querySelector<HTMLElement>(".fld-bad"); el?.scrollIntoView({ block: "center", behavior: "smooth" }); el?.querySelector<HTMLElement>("input,textarea,button")?.focus({ preventScroll: true }); }); };
  const upload = async (x: File) => { const had = uploaded.current.get(x); if (had) return had; const r = await post<{ id: string }>("/feedback/files", { name: x.name, mime: x.type || "application/octet-stream", dataBase64: await toBase64(x) }); uploaded.current.set(x, r.id); return r.id; };
  const submit = async () => {
    if (sending.current) return; setFail(""); const e = check(); if (Object.keys(e).length) return show(e); sending.current = true; key.current ||= crypto.randomUUID();
    try {
      const has = (k: string) => fields.some((x) => x.key === k); const files = has("files") ? d.files : [], recording = has("recording") ? d.recording : null; if (files.length || recording) setBusy("Uploading files"); const fileIds: string[] = []; for (const x of files) fileIds.push(await upload(x)); const recordingId = recording ? await upload(recording) : null; setBusy("Saving your feedback");
      const r = await post<Receipt>("/feedback", { submitKey: key.current, category: d.category, title: d.title, subject: d.subject || null, module: d.module || null, description: d.description, priority: d.priority || null, rating: d.rating, answers: Object.fromEntries(Object.entries(d.answers).filter(([k, v]) => v !== "" && has(k))), anonymous: d.anonymous, fileIds, recordingId, context: setup.technical && !d.anonymous ? technical(path) : {} });
      // Only an answer with a reference means that it was saved
      if (!r.ref || !r.id) throw new Error("The server did not confirm that your feedback was saved. Please try again."); key.current = ""; uploaded.current.clear(); setDone(r); void mutate(isFeedbackKey);
    } catch (err) { const list = err instanceof ApiError ? err.fields : []; if (list.length) show(Object.fromEntries(list.map((x) => [x.path, x.message]))); setFail(list.length ? "Please check the highlighted fields" : errorText(err)); }
    finally { sending.current = false; setBusy(null); }
  };
  if (done) return <Thanks setup={setup} r={done} onAgain={() => { setD({ ...EMPTY, module: guess }); setErrors({}); setFail(""); setDone(null); }} onDone={onDone} onLeave={onLeave} />;

  const one = (x: FeedbackField) => {
    const e = errors[x.key] ?? errors[`answers.${x.key}`], common = { label: x.label, hint: x.help || undefined, error: e, required: x.required, optional: false };
    if (x.key === "title" || x.key === "subject") return <Field key={x.key} {...common}><Input value={d[x.key]} maxLength={x.key === "title" ? 160 : 200} onChange={(ev) => set({ [x.key]: ev.target.value }, x.key)} /></Field>;
    if (x.key === "description") return <Field key={x.key} {...common}><Textarea rows={5} maxLength={8000} value={d.description} onChange={(ev) => set({ description: ev.target.value }, x.key)} /></Field>;
    if (x.key === "module") return <Field key={x.key} {...common}><Select value={d.module} onChange={(ev) => set({ module: ev.target.value }, x.key)}><option value="">Choose</option>{x.options.map((o) => <option key={o} value={o}>{o}</option>)}</Select></Field>;
    if (x.key === "priority") return <Block key={x.key} {...common}><div role="radiogroup" aria-label={x.label} className="grid grid-cols-2 gap-2 sm:grid-cols-4">{setup.priorities.map((p) => <button key={p.key} type="button" role="radio" aria-checked={d.priority === p.key} onClick={() => set({ priority: d.priority === p.key ? "" : p.key }, x.key)} className="fb-choice" style={{ "--tone": p.tone } as React.CSSProperties}><i aria-hidden className="fb-dot" />{p.name}</button>)}</div></Block>;
    if (x.key === "rating") return setup.ratings.stars || setup.ratings.emoji || setup.ratings.words ? <Block key={x.key} {...common}><RatingPick label={x.label} ratings={setup.ratings} value={d.rating} onChange={(v) => set({ rating: v }, x.key)} /></Block> : null;
    if (x.key === "files") return !f ? null : <Block key={x.key} {...common}><DropZone small multiple label={x.label} accept={feedbackAccept(f.kinds)} title="Add files" text={`Up to ${f.maxCount} files, ${f.maxMb} MB each`} disabled={d.files.length >= f.maxCount} onFiles={(l) => { const good: File[] = [], bad: string[] = []; for (const y of l) { const k = feedbackFileKind(y.name); if (!k || !f.kinds.includes(k)) bad.push(`${y.name}: this kind of file is not allowed`); else if (y.size > f.maxMb * 1048576) bad.push(`${y.name}: larger than ${f.maxMb} MB`); else if (d.files.length + good.length >= f.maxCount) bad.push(`At most ${f.maxCount} files`); else good.push(y); } set({ files: [...d.files, ...good] }); setErrors((o) => { const { files: _, ...rest } = o; return bad.length ? { ...rest, files: bad.join(". ") } : rest; }); }} />{d.files.length > 0 && <PickedFiles files={d.files} onRemove={(i) => set({ files: d.files.filter((_, n) => n !== i) }, x.key)} />}</Block>;
    if (x.key === "recording") return !f ? null : <Block key={x.key} {...common}><Recorder value={d.recording} seconds={f.recordingSeconds} maxMb={f.maxMb} onChange={(v) => set({ recording: v }, x.key)} onStart={() => onLeave?.()} /></Block>;
    const v = d.answers[x.key], put = (y: string | boolean) => set({ answers: { ...d.answers, [x.key]: y } }, `answers.${x.key}`);
    if (x.type === "yesno") return <Block key={x.key} {...common}><div role="radiogroup" aria-label={x.label} className="flex gap-2">{([["Yes", true], ["No", false]] as const).map(([t, y]) => <button key={t} type="button" role="radio" aria-checked={v === y} onClick={() => put(y)} className="fb-choice min-w-20">{t}</button>)}</div></Block>;
    return <Field key={x.key} {...common}>{x.type === "long" ? <Textarea rows={3} maxLength={5000} value={String(v ?? "")} onChange={(ev) => put(ev.target.value)} /> : x.type === "choice" ? <Select value={String(v ?? "")} onChange={(ev) => put(ev.target.value)}><option value="">Choose</option>{x.options.map((o) => <option key={o} value={o}>{o}</option>)}</Select> : <Input type={x.type === "number" ? "number" : x.type === "date" ? "date" : "text"} maxLength={300} value={String(v ?? "")} onChange={(ev) => put(ev.target.value)} />}</Field>;
  };
  return (
    <form ref={box} noValidate className="fb-form space-y-5" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <Block label="What is it about?" required error={errors.category}><div role="radiogroup" aria-label="Category" className="grid gap-2 sm:grid-cols-2">{setup.categories.map((c) => <button key={c.key} type="button" role="radio" aria-checked={d.category === c.key} title={c.text} onClick={() => set({ category: c.key }, "category")} className="fb-cat" style={{ "--tone": c.tone } as React.CSSProperties}><CategoryMark c={c} size={30} /><span className="min-w-0 flex-1 text-start leading-tight">{c.name}</span>{d.category === c.key && <Check aria-hidden className="size-4 shrink-0" />}</button>)}</div></Block>
      <AnimatePresence initial={false} mode="popLayout">{cat ? <motion.div key={cat.key} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }} className="space-y-5"><p className="text-sm muted">{cat.text}</p>{fields.map(one)}</motion.div> : <motion.p key="none" className="rounded-2xl border border-dashed p-4 text-center text-sm muted">Choose a category and the matching questions appear here.</motion.p>}</AnimatePresence>
      <section aria-label="Sent with your feedback" className="rounded-2xl border bg-(--surface-2) p-4 text-sm">
        {setup.anonymous && <div className="mb-3 flex items-start gap-3 border-b pb-3"><Toggle checked={d.anonymous} onChange={(v) => set({ anonymous: v })} label="Send without my name" /><div className="min-w-0"><b className="flex items-center gap-1.5"><EyeOff aria-hidden className="size-4" />Send without my name</b><p className="mt-0.5 text-xs muted">Nobody who works on it sees your name, e-mail address, workspace or role. Your company is shown. The system keeps the link to your account, so that only you find the answer under My Feedback.</p></div></div>}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">{d.anonymous ? <div className="col-span-2 font-semibold">Anonymous, <span data-no-translate>{setup.me.company}</span></div> : <><Known label="Name">{setup.me.name}</Known><Known label="Registered e-mail">{setup.me.email}</Known><Known label="Workspace">{setup.me.workspace ? `${setup.me.workspace}, ${setup.me.company}` : setup.me.company}</Known><div className="min-w-0"><dt className="text-xs muted">Role</dt><dd className="font-semibold">{{ super: "Super Admin", admin: "Admin", member: "Member" }[setup.me.role] ?? setup.me.role}</dd></div></>}</dl>
        <p className="mt-3 flex items-start gap-1.5 text-xs muted"><ShieldCheck aria-hidden className="mt-px size-3.5 shrink-0" /><span>{setup.companyReads ? "The SampBidx team and the administrators of your company who look after feedback can read it." : "The SampBidx team can read it."}{" "}{setup.technical && !d.anonymous && <span>Your browser, device and this page are sent with it. Never passwords or access keys.</span>}</span></p>
      </section>
      {fail && <p role="alert" className="flex items-start gap-2 rounded-2xl border border-(--bad)/40 bg-(--bad)/10 px-4 py-3 text-sm font-semibold text-(--bad)"><AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />{fail}</p>}
      <div className="fb-send"><Button type="submit" size="lg" loading={!!busy} disabled={!setup.may.send} icon={<Send aria-hidden className="size-4 rtl:-scale-x-100" />} className="w-full">{busy ?? "Submit feedback"}</Button>{!setup.may.send && <p className="mt-2 text-center text-xs muted">You may read your feedback, but not send any. Ask your administrator.</p>}</div>
    </form>
  );
}
function Known({ label, children }: { label: string; children: string }) { return <div className="min-w-0"><dt className="text-xs muted">{label}</dt><dd className="font-semibold break-words" data-no-translate>{children}</dd></div>; }

/** Shown only after the server confirmed that the submission is saved. */
function Thanks({ setup, r, onAgain, onDone, onLeave }: { setup: Setup; r: Receipt; onAgain: () => void; onDone?: () => void; onLeave?: () => void }) {
  const [copied, setCopied] = useState(false); const c = setup.categories.find((x) => x.key === r.category); const top = useRef<HTMLDivElement>(null); useEffect(() => { top.current?.focus({ preventScroll: true }); top.current?.scrollIntoView({ block: "nearest" }); }, []);
  return (
    <div ref={top} tabIndex={-1} role="status" className="fb-thanks bare text-center">
      <div aria-hidden className="fb-confetti">{Array.from({ length: 18 }, (_, i) => <i key={i} style={{ "--i": i, "--x": `${((i * 47) % 100) - 50}`, "--h": `${(i * 67) % 360}` } as React.CSSProperties} />)}</div>
      <motion.div initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 220, damping: 14 }} className="relative mx-auto w-fit"><FeedbackSign size={104} /><motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 420, damping: 16, delay: 0.35 }} className="absolute -bottom-1 -end-1 grid size-10 place-items-center rounded-full bg-[#15803d] text-[#fff] shadow-lg ring-4 ring-(--surface-solid)"><Check aria-hidden className="size-6" strokeWidth={3} /></motion.span></motion.div>
      <h2 className="mt-5 text-2xl font-extrabold tracking-tight">{setup.texts.thanksTitle}</h2><p className="mx-auto mt-2 max-w-md text-sm muted">{setup.texts.thanksText}</p>
      <dl className="mx-auto mt-6 grid max-w-md grid-cols-2 gap-4 rounded-2xl border bg-(--surface-2) p-4 text-start text-sm">
        <div className="col-span-2 flex items-center justify-between gap-3"><div><dt className="text-xs muted">Feedback Reference ID</dt><dd className="text-xl font-extrabold tracking-tight" data-no-translate>{r.ref}</dd></div><Button type="button" size="sm" variant="outline" icon={copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} onClick={() => navigator.clipboard?.writeText(r.ref).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => undefined)}>{copied ? "Copied" : "Copy"}</Button></div>
        <div><dt className="text-xs muted">Submitted</dt><dd className="font-semibold">{fmtDateTime(r.createdAt)}</dd></div><div><dt className="text-xs muted">Current status</dt><dd className="mt-0.5"><StatusPill list={setup.statuses} value={r.status} /></dd></div><div className="col-span-2"><dt className="text-xs muted">Category</dt><dd className="mt-1 flex items-center gap-2 font-semibold"><CategoryMark c={c} size={26} />{c?.name}</dd></div>
      </dl>
      {r.hidden && <p className="mx-auto mt-3 flex max-w-md items-start gap-2 text-start text-xs muted"><Info aria-hidden className="size-4 shrink-0" />Something in your text looked like a password or an access key. It was taken out before saving.</p>}
      <div className="mt-6 flex flex-wrap justify-center gap-2"><Link href={`${APP}/feedback/${r.id}`} onClick={onLeave} className="fb-link-main">View submission details<ArrowRight aria-hidden className="size-4 rtl:rotate-180" /></Link><Link href={`${APP}/feedback/mine`} onClick={onLeave} className="fb-link"><History aria-hidden className="size-4" />My Feedback</Link><Button type="button" variant="ghost" icon={<Plus className="size-4" />} onClick={onAgain}>Send more feedback</Button>{onDone && <Button type="button" variant="ghost" onClick={onDone}>Close</Button>}</div>
    </div>
  );
}

/** Shows the recording, or starts one. While it runs the form steps aside, so that the person can show what happens (see record.tsx). */
function Recorder({ value, onChange, seconds, maxMb, onStart }: { value: File | null; onChange: (f: File | null) => void; seconds: number; maxMb: number; onStart: () => void }) {
  const { problem } = useScreen(); const [can, setCan] = useState(true); const url = useMemo(() => (value ? URL.createObjectURL(value) : ""), [value]); useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]); useEffect(() => setCan(canRecord()), []);
  const start = async () => { if (await startRecording(seconds, maxMb, (f) => { kept = { ...(kept ?? EMPTY), recording: f ?? kept?.recording ?? null }; openFeedback(); })) onStart(); };
  if (value) return <div className="rounded-2xl border p-2"><video src={url} controls muted className="max-h-56 w-full rounded-xl bg-[#000]" /><div className="mt-2 flex justify-end gap-2"><Button type="button" size="sm" variant="ghost" icon={<Undo2 className="size-3.5" />} onClick={start}>Record again</Button><Button type="button" size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} onClick={() => onChange(null)}>Remove</Button></div></div>;
  return <div><Button type="button" variant="outline" disabled={!can} icon={<MonitorUp className="size-4" />} onClick={start} className="w-full">Record my screen</Button><p className="mt-1.5 text-xs muted">{can ? <><span>{`Up to ${seconds} seconds, without sound.`}</span> <span>This form steps aside and comes back when you stop.</span></> : "This browser cannot record the screen. Add a video or a screenshot as a file instead."}</p>{problem && <p role="alert" className="mt-1 text-xs font-medium text-(--bad)">{problem}</p>}</div>;
}
