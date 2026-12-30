"use client";
import { ExtraInputs, useExtraFields } from "../ExtraFields";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { TatChoice } from "../desk/TatPanel";
import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, CheckCircle2, ClipboardPaste, FileText, Plus, Upload, Building2, ClipboardList, Globe2, Paperclip, MessagesSquare, type LucideIcon } from "lucide-react";
import { BID_CATEGORIES, countryByCode, formatPeople, formatQuantity, isPassed, knownFormat, qualitativeInText, RESEARCH, specParts, type BidChoice, type EnabledEntry } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, Textarea, errorText, useToast, FormSection, type SectionTone } from "@/components/ui";
import { canDo, canUse, useApi, useMe } from "@/lib/hooks";
import { api, post } from "@/lib/api";
import { fmtMoney, numLocale } from "@/lib/format";
import { FileList, FileMeta, PRIORITY_OPTIONS, UploadButton, dayEnd, dayStart, fromLocal, isPastDay, nowLocal, toLocal } from "../ops/bits";
import { DupList, type Dup } from "../ops/RfqForm";
import { MasterMany, MasterOne, CurrencyOne } from "../MasterPick";
import { ClientPick, fromContact, type Client, type ClientValue, type NewClientStart } from "./ClientPick";
import { specNumber, totalAt, useCardPrices, type OwnPrices, type Spec } from "./SpecTable";
import { OwnerPick, useOwners } from "../performance/OwnerPick";
import { BidDrafts, DraftState, useBidDraft } from "./Drafts";
import { StepBar, Steps } from "./Steps";
import { ChooseScope, choiceProblem, NO_CHOICE, tidyChoice } from "../catalogue/ChooseScope";
import { namesOf, researchGroups, researchPlan, researchRows, syncLines, withCountries } from "../catalogue/lines";
import { ServiceLines } from "../catalogue/ServiceLines";
import { EntryIcon, useCatalogue } from "../catalogue/look";
import { ServicePick } from "./ServicePick";
import { TargetGroups, useGroups } from "./TargetGroups";
import { RecipientBoard } from "../contacts/RecipientBoard";
import { useBidRecipients, type KeptRecipients } from "../contacts/useBidRecipients";

/** The client's own mail, so that the quotation and the follow-ups answer it. */
type ClientMail = { source: string; messageId: string; subject: string; fromEmail?: string | null; fromName?: string | null };
type Read = { chain?: ClientMail | null;
  subject?: string; senderName?: string; senderEmail?: string; receivedAt?: string; body: string; attachments: FileMeta[]; skipped: string[]; client: { id: string; name: string } | null; contactId: string | null; contactPhone: string | null; countries: string[]; sampleSize: number | null; loi: number | null; ir: number | null; audience: string | null; age: string | null;
  category: string | null; industry: string | null; languages: string[]; methodology: string | null; gender: string | null; segment: string | null; countrySamples: Record<string, number>; dueDate: string | null; budget: string | null; currency: string | null; duration: string | null; conflicts: string[]; missing: string[];
};
const EMPTY = { title: "", category: "quantitative", projectCategory: "", industry: "", currency: "USD", dueAt: "", priority: "NORMAL", receivedAt: "", tat: "", timeline: "", budget: "", targetCompletes: "", description: "", notes: "", relationshipOwnerId: "", estimatedValue: "", expectedRevenue: "" };
type Form = typeof EMPTY;
const FREE_MAIL = /^(gmail|outlook|hotmail|yahoo|icloud|live|proton|protonmail|aol|gmx|web|rediffmail)\./i;
/** "dana@orbit-foods.com" suggests "Orbit Foods"; the person can change it before saving. */
const companyFrom = (mail?: string | null) => { const d = mail?.split("@")[1]; return !d || FREE_MAIL.test(d) ? "" : d.split(".")[0].replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()); };
const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));

const LOOK: Record<string, [LucideIcon, SectionTone]> = { Client: [Building2, "company"], Project: [ClipboardList, "text"], "Attachments (optional)": [Paperclip, "skills"], "Target groups and countries": [Globe2, "place"], "Services and countries": [Globe2, "place"] };
function Part({ title, hint, children, done }: { title: string; hint?: string; children: ReactNode; done?: boolean }) {
  const [Icon, tone] = LOOK[title] ?? [ClipboardList, "text"];
  return <FormSection title={title} text={hint} icon={Icon} tone={tone} cols={1} aside={done && <CheckCircle2 aria-label="Complete" className="size-5 shrink-0 text-(--ok)" />}><div className="min-w-0">{children}</div></FormSection>;
}

/** Opens an empty form, or the draft in the address. "New bid" in the header starts afresh, also from within a draft. */
export function NewBid({ base }: { base: string }) {
  const at = useSearchParams().get("draft"); const [seen, setSeen] = useState(at); const [own, setOwn] = useState(at); const [n, setN] = useState(0);
  if (at !== seen) { setSeen(at); if (at !== own) { setOwn(at); setN(n + 1); } }
  return <BidForm key={n} base={base} draft={own} onSaved={setOwn} />;
}

/** The choice of the first step in one line, with the way back to it. */
function ChoiceLine({ industry, names, onEdit }: { industry?: EnabledEntry; names: string[]; onEdit: () => void }) {
  return industry ? <div className="card flex flex-wrap items-center gap-3 p-4"><EntryIcon e={industry} size={40} /><div className="min-w-0 flex-1 basis-48"><b className="block break-words leading-snug">{industry.name}</b><span className="line-clamp-2 text-xs muted">{names.join(", ")}</span></div><Button size="sm" variant="outline" onClick={onEdit}>Change</Button></div> : null;
}

type Kept = { f: Form; client: ClientValue; rows: Spec[]; own: OwnPrices; groups: ReturnType<typeof useGroups>["pending"]; files: FileMeta[]; paste: string; step?: number; mail?: KeptRecipients | null; chain?: ClientMail | null; choice?: BidChoice };
/** The one form for a new bid: number, client, project, countries with live card prices. A request that came in from outside opens here filled in (?from=). What is typed is kept as a draft all the time. */
function BidForm({ base, draft, onSaved }: { base: string; draft: string | null; onSaved: (id: string) => void }) {
  const from = useSearchParams().get("from"); const router = useRouter(); const toast = useToast(); const { data: me } = useMe();
  const { data: next } = useApi<{ ref: string }>(from ? null : "/bid-form/next", { refreshInterval: 60_000 });
  const { data: rq, error } = useApi<Record<string, unknown> & { id: string; ref: string; bids: { id: string; ref: string }[] }>(from ? `/rfqs/${from}` : null);
  const [f, setF] = useState<Form>(() => ({ ...EMPTY, receivedAt: nowLocal(), dueAt: dayEnd() })); const [client, setClient] = useState<ClientValue>({ clientId: "", ...fromContact() }); const [rows, setRows] = useState<Spec[]>([]); const [files, setFiles] = useState<FileMeta[]>([]);
  const asked = useSearchParams().get("way") === "paste"; const [paste, setPaste] = useState(""); const [read, setRead] = useState<Read | null>(null); const [talks, setTalks] = useState<ReturnType<typeof qualitativeInText> | null>(null); const [open, setOpen] = useState(asked); const [busy, setBusy] = useState(""); const [dups, setDups] = useState<Dup[] | null>(null); const [second, setSecond] = useState<{ id: string; ref: string } | null>(null);
  const eml = useRef<HTMLInputElement>(null); const loaded = useRef(false);
  const [step, setStep] = useState(0); const [choice, setChoice] = useState<BidChoice>(NO_CHOICE); const [tried, setTried] = useState(false); const cat = useCatalogue(); const entries = cat.data?.entries; const services = !!choice.industryKey && choice.industryKey !== RESEARCH;
  const go = (n: number) => { setStep(n); window.scrollTo({ top: 0 }); };
  const [own, setOwn] = useState<OwnPrices>({}); const owners = useOwners(f.relationshipOwnerId); const { data: names } = useApi<{ id: string; name: string }[]>("/companies?kind=clients");
  const prices = useCardPrices(rows, { clientId: client.clientId || null, currency: f.currency, category: f.category });
  const groups = useGroups(rows, setRows, f.category);
  const mail = useBidRecipients(client, setClient); const extra = useExtraFields("bid");
  const [chain, setChain] = useState<ClientMail | null>(null);
  const kept: Kept = { choice, chain, f, client, rows, own, groups: groups.pending, files, paste, step, mail: mail.kept };
  const [opened] = useState(draft);
  const saver = useBidDraft<Kept>({ id: opened, from, ready: !from || !!rq, value: kept, title: f.title, client: client.clientId ? names?.find((x) => x.id === client.clientId)?.name ?? null : null, onSaved, onOpen: (k) => {
    // A draft from an earlier day gets today's date where its own has passed.
    setF({ ...EMPTY, ...k.f, ...(from ? {} : { receivedAt: isPastDay(k.f.receivedAt) ? nowLocal() : k.f.receivedAt }), dueAt: isPastDay(k.f.dueAt) ? dayEnd() : k.f.dueAt }); setClient(k.client); setRows(k.rows); setOwn(k.own); groups.restore(k.groups); setFiles(k.files); setPaste(k.paste); setChain(k.chain ?? null); setChoice(k.choice ?? { ...NO_CHOICE, industryKey: RESEARCH }); setStep(k.choice ? k.step ?? 0 : 0); mail.restore(k.mail ?? null);
  } });
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setF((o) => ({ ...o, [k]: e.target.value })); const put = (k: keyof Form) => (v: string) => setF((o) => ({ ...o, [k]: v }));

  useEffect(() => {
    if (!rq || loaded.current || opened) return; loaded.current = true;
    const sp = (rq.spec ?? {}) as Record<string, unknown>; const ex = (rq.extracted ?? {}) as { category?: { value: string } };
    /* eslint-disable react-hooks/set-state-in-effect */
    setF({ title: s(rq.title), category: ex.category?.value ?? "quantitative", projectCategory: s(rq.projectCategory), industry: s(rq.industry), currency: s(rq.currency) || s((rq.client as { currency?: string } | null)?.currency) || "USD", dueAt: toLocal(rq.dueAt as string) || dayEnd(), priority: s(rq.priority) || "NORMAL", receivedAt: toLocal(rq.receivedAt as string), timeline: s(sp.timeline), budget: s(rq.budget), targetCompletes: s(sp.targetCompletes), description: s(rq.description), tat: "", notes: s(sp.notes), relationshipOwnerId: s(rq.relationshipOwnerId), estimatedValue: s(rq.estimatedValue), expectedRevenue: s(rq.expectedRevenue) });
    setClient({ clientId: s(rq.clientId), contactId: "", contactName: s(rq.contactName), contactEmail: s(rq.contactEmail), contactPhone: s(rq.contactPhone) });
    const v = Object.fromEntries(["loi", "ir", "audience", "methodology", "languages"].filter((k) => s(sp[k]) !== "").map((k) => [k, sp[k]])); const codes = (rq.countries as string[]) ?? [];
    setRows(codes.map((c) => ({ country: c, values: { ...v, ...(codes.length === 1 && sp.sampleSize ? { sampleSize: sp.sampleSize } : {}) }, overridden: [], locked: false })));
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [rq]);

  // "New bid" on the page of a client: that client is chosen already
  const pre = useSearchParams().get("client"); const taken = useRef(false);
  useEffect(() => { if (!pre || from || opened || taken.current) return; taken.current = true; void api<Client>(`/bid-form/clients/${encodeURIComponent(pre)}`).then((c) => { const now = c.contacts.filter((x) => x.status !== "INACTIVE"); setClient({ clientId: c.id, ...fromContact(now.find((x) => x.isPrimary) ?? now[0]) }); setF((o) => ({ ...o, currency: c.currency || o.currency, industry: o.industry || (c.industry ?? ""), relationshipOwnerId: c.relationshipOwnerId ?? o.relationshipOwnerId })); }).catch((e) => toast({ tone: "bad", text: errorText(e) })); }, [pre, from, opened, toast]);

  const take = async (body: object, text: string) => {
    setBusy("read");
    try {
      const r = await post<Read>("/bid-form/read", body); setRead(r); if (r.chain) setChain(r.chain); if (text) setPaste(text); else setPaste(r.body); setFiles((x) => [...x, ...r.attachments]);
      const or = (v: unknown, old: string) => s(v) || old;
      setF((o) => ({ ...o, title: o.title || (r.subject ?? "").replace(/^((re|fw|fwd)\s*:\s*)+/i, "").slice(0, 200), category: services ? "other" : or(r.category, o.category), industry: or(r.industry, o.industry), currency: or(r.currency, o.currency), dueAt: r.dueDate && !isPastDay(`${r.dueDate}T18:00`) ? `${r.dueDate}T18:00` : o.dueAt, budget: or(r.budget, o.budget), description: o.description || r.body }));
      const cat = r.category ?? f.category; const known = r.methodology ? knownFormat(r.methodology) : null; const q = qualitativeInText(r.body); const single = r.countries.length === 1;
      const clean = (v: Record<string, unknown>) => Object.fromEntries(Object.entries(v).filter(([, x]) => s(x) !== "")); const who = { audience: r.audience, age: r.age, gender: r.gender, languages: r.languages.length === 1 ? r.languages[0] : null };
      const isQual = !!known?.parts.includes("qualitative") && !known.parts.includes("quantitative");
      const survey = clean({ segment: r.segment, loi: r.loi, ir: r.ir, ...who, methodology: isQual ? null : r.methodology });
      // Numbers of a qualitative study are for the whole project, so they are only filled in when there is one country or a figure is written next to each.
      const fgd = known?.key === "fgd" || (!isQual && (q.sessions !== null || /\b(fgds?|focus groups?)\b/i.test(r.body))); const talks = clean({ methodology: isQual ? r.methodology : null, ...who, ...(fgd ? { perSession: q.perSession, ...(single ? { sessions: q.sessions } : {}) } : single ? { sampleSize: q.interviews } : {}), ...(known && !known.fields.includes("duration") ? {} : { duration: q.duration }) });
      if (services) setRows((o) => withCountries(o, [...new Set([...o.map((x) => x.country), ...r.countries])], namesOf(choice, entries ?? []), entries ?? []));
      else setRows((o) => [...new Set([...o.map((x) => x.country), ...r.countries])].map((c) => { const old = o.find((x) => x.country === c); const each = q.byCountry[c] ? { ...talks, [fgd ? "sessions" : "sampleSize"]: q.byCountry[c] } : talks; const n = r.countrySamples[c] ?? (single ? r.sampleSize : null); const base = { country: c, overridden: old?.overridden ?? [], locked: old?.locked ?? false };
        if (cat === "qualitative") return { ...base, values: { ...(old?.values ?? {}), ...each } };
        const have = old?.values ?? {}; const both = cat === "mixed" ? { part: "quantitative", groups: { ...((have.groups as object) ?? {}), g2: { part: "qualitative", ...each } } } : {};
        return { ...base, values: { ...have, ...survey, ...(n ? { sampleSize: n } : {}), ...both } }; }));
      if (!services && (cat === "qualitative" || cat === "mixed")) setTalks(q); if (r.category) groups.reset();
      if (r.client) { const c = await api<Client>(`/bid-form/clients/${r.client.id}`); setClient({ clientId: c.id, ...fromContact(c.contacts.find((x) => x.id === r.contactId) ?? c.contacts[0]) }); }
      toast({ tone: r.skipped.length ? "info" : "ok", text: r.skipped.length ? `Read, but not every attachment could be stored: ${r.skipped.join("; ")}` : "Specifications filled in. Check them before you save." });
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy("");
  };
  const named = useMemo(() => namesOf(choice, entries ?? []), [choice, entries]); const missingScope = choiceProblem(choice, entries, me?.level);
  /** Leaves the first step: study type, target groups or service lines follow from the chosen services. */
  const takeChoice = () => {
    if (missingScope) { setTried(true); return; }
    const c = tidyChoice(choice, entries!); setChoice(c); setTried(false); const was = rows.some((x) => specParts(x.country, x.values, "other").some((p) => p.values.svc));
    if (services) { setF((o) => ({ ...o, category: "other" })); groups.reset(); const next = syncLines(rows, namesOf(c, entries!), entries!); if (JSON.stringify(next.map((x) => x.country)) !== JSON.stringify(rows.map((x) => x.country)) || !was) setOwn({}); setRows(next); }
    else {
      const plan = researchPlan(c, entries!); const category = plan.category ?? (was ? "quantitative" : f.category); if (category !== f.category || was) setOwn({});
      setF((o) => ({ ...o, category })); if (rows.length) setRows(researchRows(rows, plan.groups, category)); if (plan.groups.length || was) groups.restore(researchGroups(plan.groups));
    }
    go(1);
  };
  const parts = rows.flatMap((r) => specParts(r.country, r.values, f.category));
  const same = (k: string) => { const v = [...new Set(parts.map((r) => s(r.values[k])))]; return v.length === 1 && v[0] ? v[0] : ""; };
  const list = (k: string) => [...new Set(parts.flatMap((r) => s(r.values[k]).split(/\s*,\s*/)).filter(Boolean))].join(", ");
  const save = async (o: { confirmDuplicate?: boolean; confirmSecondBid?: boolean } = {}) => {
    setBusy("save"); setDups(null); setSecond(null); await saver.pause();
    const typed = Object.entries(own).filter(([c, v]) => Number(v) > 0 && parts.some((p) => p.key === c));
    try {
      const b = await post<{ id: string; ref: string }>("/bids", { draftId: saver.id, ...extra.body,
        title: f.title, clientId: client.clientId, category: f.category, choice: tidyChoice(choice, entries ?? []), ...(Number(f.tat) > 0 ? { tatMinutes: Number(f.tat) } : {}), industry: f.industry || undefined, currency: f.currency, dueAt: fromLocal(f.dueAt) ?? undefined, rfqId: from ?? undefined,
        specs: rows.map(({ country, values, overridden, locked }) => ({ country, overridden, locked, values: Object.fromEntries(Object.entries(values).filter(([, v]) => v !== "" && v !== null)) })),
        ...(mail.value.to.length ? { recipients: mail.value } : {}),
        ...(typed.length ? { prices: Object.fromEntries(typed) } : {}),
        request: { ...(chain ? { chain } : {}),
          relationshipOwnerId: f.relationshipOwnerId || undefined, estimatedValue: f.estimatedValue || null, expectedRevenue: f.expectedRevenue || null,
          ...(from ? {} : { source: read ? "PASTE" : "MANUAL", sourceText: paste || null, emailSubject: read?.subject ?? null, senderName: read?.senderName ?? null, senderEmail: read?.senderEmail ?? null }),
          contactName: client.contactName || null, contactEmail: client.contactEmail || null, contactPhone: client.contactPhone || null, projectCategory: f.projectCategory || null, priority: f.priority, ...(from ? {} : { receivedAt: fromLocal(f.receivedAt) ?? undefined }), budget: f.budget || null, description: f.description || null, attachmentIds: files.map((x) => x.id),
          spec: { sampleSize: services ? null : parts.reduce((a, p) => a + (isPassed(p.values.feasibility) ? 0 : formatPeople(p.values, p.part) ?? 0), 0) || null, loi: specNumber(same("loi")), ir: specNumber(same("ir")), audience: list("audience").slice(0, 2000), methodology: list("methodology").slice(0, 500), languages: list("languages").slice(0, 300), timeline: f.timeline, targetCompletes: f.targetCompletes, notes: f.notes },
        }, ...o,
      });
      saver.done(); toast({ tone: "ok", text: `${b.ref} created` }); router.push(canUse(me, "view_selling") ? `${base}/bids/${b.id}/send?step=pricing` : `${base}/bids/${b.id}`);
    } catch (e) { const x = (e as { body?: { duplicates?: Dup[]; existingBid?: { id: string; ref: string } } }).body; if (x?.duplicates) setDups(x.duplicates); else if (x?.existingBid) setSecond(x.existingBid); else toast({ tone: "bad", text: errorText(e) }); setBusy(""); saver.resume(); }
  };
  if (saver.lost) return <div className="card"><Empty icon={<FileText className="size-7" />} title="This draft is no longer there" text="It was deleted, or the bid has been created from it." action={<Link href={`${base}/bids`}><Button>Bids</Button></Link>} /></div>;
  if (opened && !saver.ready) return <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-96" /></div>;
  if (from && error) return <div className="card p-6 text-sm">{errorText(error)}</div>;
  if (from && !rq) return <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-96" /></div>;
  const total = totalAt(rows, prices.q, own, null, f.category);
  const empty = parts.filter((p) => !formatQuantity(p.values, p.part) && !isPassed(p.values.feasibility)).map((p) => countryByCode(p.country)?.name ?? p.country);
  const missing = [!client.clientId && "Choose the company", !f.relationshipOwnerId && (owners.items.length > 0 || owners.canAdd) && "Choose the Business Relationship Owner", mail.refused.length > 0 && "Use only saved contacts of this client", f.title.trim().length < 3 && "Enter a title", isPastDay(f.dueAt) && "The submission deadline has passed", !from && isPastDay(f.receivedAt) && "The received date is in the past", extra.missing].filter(Boolean) as string[]; const ready = !missing.length;
  const start: NewClientStart = { name: s(rq?.clientCompany) || companyFrom(read?.senderEmail ?? s(rq?.contactEmail)), person: read?.senderName ?? s(rq?.contactName), email: read?.senderEmail ?? s(rq?.contactEmail), phone: read?.contactPhone ?? s(rq?.contactPhone) };
  const ref = rq?.ref?.startsWith("BID-") || !rq ? rq?.ref ?? next?.ref : null;
  return (
    <div>
      <Link href={`${base}/bids`} className="mb-4 inline-flex items-center gap-1.5 text-sm muted hover:text-(--text)"><ArrowLeft className="size-4" />Bids</Link>
      <PageHeader title="New bid" subtitle="Six short steps. Nothing goes to the client before you have seen the PDF and the e-mail." actions={<div className="card flex items-center gap-3 px-4 py-2.5"><span className="text-xs muted">Bid ID</span><b className="whitespace-nowrap font-mono text-lg text-(--accent)" data-testid="bid-ref">{ref ?? rq?.ref ?? "…"}</b></div>} />
      <Steps at={(["scope", "details", "countries"] as const)[step]} reach={missingScope ? "scope" : ready ? "countries" : "details"} onGo={(k) => (step === 0 ? (missingScope ? undefined : takeChoice()) : go(k === "scope" ? 0 : k === "details" ? 1 : 2))} />
      {step === 0 && <div className="flex flex-col gap-5">{!opened && !from && !saver.savedAt && <div className="empty:hidden max-sm:order-last"><BidDrafts base={base} compact /></div>}<div className="cat"><div className="cat-hero p-6 sm:p-8"><h2 className="text-xl font-extrabold tracking-tight sm:text-2xl">What does the client need?</h2><p className="mt-1.5 max-w-2xl text-sm">Choose the industry first. Products, services, questions and rate cards then follow by themselves.</p></div></div><ChooseScope value={choice} onChange={(c) => { setChoice(c); setTried(false); }} show={tried} /></div>}
      {step === 1 && <div className="space-y-5">
        {entries && <ChoiceLine industry={entries.find((e) => e.key === choice.industryKey)} names={[...named.products, ...named.services].map((x) => x.name)} onEdit={() => go(0)} />}
        <details className="card overflow-hidden" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
          <summary className="flex cursor-pointer select-none items-center gap-3 p-5"><ClipboardPaste className="size-5 text-(--accent)" /><span><b>Paste the client&apos;s e-mail or specifications</b><span className="block text-xs muted">Optional. Click here, and countries, sample, audience, deadline and more are filled in by themselves.</span></span></summary>
          <div className="grid gap-4 border-t p-5 lg:grid-cols-[minmax(0,1fr)_minmax(260px,360px)]">
            <Textarea aria-label="E-mail or specifications" className="min-h-40 text-sm" value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={"Online survey, US 500 and Germany 300, LOI 15 min, IR 30%, females 25-54, English and German, deadline 15 January…"} />
            <div className="space-y-3"><div className="flex flex-wrap gap-2"><Button disabled={paste.trim().length < 5} loading={busy === "read"} onClick={() => take({ text: paste }, paste)}>Fill the form</Button>
              <input ref={eml} hidden type="file" accept=".eml,message/rfc822" onChange={async (e) => { const x = e.target.files?.[0]; e.target.value = ""; if (!x) return; const b = await new Promise<string>((r) => { const rd = new FileReader(); rd.onload = () => r(String(rd.result).split(",")[1] ?? ""); rd.readAsDataURL(x); }); await take({ emlBase64: b }, ""); }} /><Button variant="soft" icon={<Upload className="size-4" />} onClick={() => eml.current?.click()}>Open an .eml file</Button></div>
              {!read ? <p className="text-xs muted">Values are read by fixed rules inside SampBidX. Anything not in the text stays empty.</p> : <div className="space-y-2 text-xs">
                {read.senderEmail && <p><b data-no-translate>{read.senderName} {read.senderEmail}</b> {read.client ? <Badge tone="ok">Known client</Badge> : <Badge tone="warn">New client: use + below</Badge>}</p>}
                {read.languages.length > 1 && <p><span className="muted">Languages found:</span> <b>{read.languages.join(", ")}</b>. <span>Choose one for each country.</span></p>}
                {read.sampleSize && read.countries.length > 1 && !Object.keys(read.countrySamples).length && <p><span className="muted">Sample found:</span> <b>{read.sampleSize.toLocaleString(numLocale())}</b>. <span>Split it across the countries below.</span></p>}
                {talks && read.countries.length > 1 && !Object.keys(talks.byCountry).length && (talks.sessions || talks.interviews) && <p><span className="muted">Found for the whole project:</span> <b>{[talks.sessions && `${talks.sessions} groups`, talks.interviews && `${talks.interviews} interviews`].filter(Boolean).join(", ")}</b>. <span>Split it across the countries below.</span></p>}
                {read.dueDate && isPastDay(`${read.dueDate}T18:00`) && <p className="flex gap-1.5 text-(--warn)"><AlertTriangle className="size-3.5 shrink-0" /><span>The deadline in the text has already passed.</span></p>}
                {read.conflicts.map((c) => <p key={c} className="flex gap-1.5 text-(--warn)"><AlertTriangle className="size-3.5 shrink-0" />{c}</p>)}
                {read.missing.length > 0 && <p className="muted">Not in the text: {read.missing.join(", ")}</p>}</div>}
            </div>
          </div>
        </details>
        {chain && <div className="card flex flex-wrap items-center gap-3 border-(--accent)! p-4 text-sm" data-chain-found><MessagesSquare className="size-5 shrink-0 text-(--accent)" /><div className="min-w-0 flex-1"><b>The bid will answer the client&apos;s e-mail</b><div className="text-xs muted"><span>Same conversation:</span> <span className="font-semibold" data-no-translate>{chain.subject}</span></div></div><Button size="sm" variant="ghost" onClick={() => setChain(null)}>Do not use</Button></div>}
        <Part title="Client" done={!!client.clientId && !!f.relationshipOwnerId} hint="Choose the company and the contact person. E-mail and phone fill in by themselves.">
          <ClientPick value={client} onChange={setClient} start={start} mailError={mail.mainRefused ? "Not a saved contact of this client. Choose a saved contact, or ask an administrator for the right to add client contacts." : undefined} onClient={(c) => setF((o) => ({ ...o, currency: read?.currency || c.currency, industry: o.industry || c.industry || "", relationshipOwnerId: o.relationshipOwnerId || (owners.items.some((x) => x.id === c.relationshipOwnerId) ? c.relationshipOwnerId! : "") }))} />
          <div className="mt-4 border-t pt-4"><OwnerPick value={f.relationshipOwnerId} onChange={put("relationshipOwnerId")} /></div>
          {!client.clientId && start.name && <p className="mt-3 text-sm"><span className="muted">Not in your list yet:</span> <b data-no-translate>{start.name}</b>. <span className="muted">Press + to add it with the details found.</span></p>}
        </Part>
        {mail.client && <RecipientBoard client={mail.client} people={mail.people} value={mail.value} onChange={mail.change} onCreate={mail.create} mayAdd={canDo(me, "client_contacts", "create")} mayManage={canDo(me, "client_contacts", "manage")}
          note={mail.refused.length ? <span role="alert" className="text-(--bad)"><span>Not saved contacts of this client. Remove them or choose a saved contact:</span> <b data-no-translate>{mail.refused.join(", ")}</b></span> : mail.chosen || !mail.value.to.length ? undefined : <span className="muted">Suggested from the contact directory. Change it when somebody else should get the e-mails.</span>} />}
        <Part title="Project" done={f.title.trim().length > 2}>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Field required label="Bid title" className="sm:col-span-2"><Input value={f.title} onChange={set("title")} placeholder="Snack usage study, US and Germany" /></Field>
            {!services && !researchPlan(choice, entries ?? []).category && <Field label="Study type"><Select value={f.category} onChange={(e) => { setF((o) => ({ ...o, category: e.target.value })); setOwn({}); groups.study(e.target.value); }}>{Object.entries(BID_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>}
            {!services && !researchPlan(choice, entries ?? []).groups.length && f.category !== "mixed" && groups.groups.length === 1 && <Field label="Service / methodology"><ServicePick part={groups.groups[0].part} value={groups.groups[0].service} onChange={(v) => { setOwn({}); groups.change(groups.groups[0], { service: v }); }} /></Field>}
            <Field label="Currency"><CurrencyOne value={f.currency} onChange={put("currency")} /></Field>
            <Field label="Received"><Input type="datetime-local" disabled={!!from} min={dayStart()} value={f.receivedAt} onChange={set("receivedAt")} /></Field>
            <Field label="Submission deadline" error={isPastDay(f.dueAt) ? "Choose today or a later day" : undefined}><Input type="datetime-local" min={dayStart()} value={f.dueAt} onChange={set("dueAt")} /></Field>
            {canUse(me, "tat", "edit") && !from && <TatChoice value={f.tat} onChange={put("tat")} />}
          </div>
          <details className="mt-4 rounded-xl border p-4"><summary className="cursor-pointer select-none text-sm font-semibold">More details for the PDF (optional)</summary><div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Field label="Project category"><MasterOne list="projectCategories" label="Project category" value={f.projectCategory} onChange={put("projectCategory")} /></Field>
            <Field label="Industries"><MasterMany list="industries" label="Industries" value={f.industry} onChange={put("industry")} /></Field>
            <Field label="Priority"><Select value={f.priority} disabled={!!from && me?.level === "member"} onChange={set("priority")}>{PRIORITY_OPTIONS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</Select></Field>
            {!services && <Field label="Fieldwork timeline"><MasterOne list="timelines" label="Fieldwork timeline" value={f.timeline} onChange={put("timeline")} /></Field>}
            <Field label="Client's budget" hint="Only for your team, never in the PDF."><Input inputMode="decimal" value={f.budget} onChange={(e) => put("budget")(e.target.value.replace(/[^\d.]/g, ""))} /></Field><Field label="Estimated project value" hint="Potential business until the quotation is ready."><Input inputMode="decimal" value={f.estimatedValue} onChange={(e) => put("estimatedValue")(e.target.value.replace(/[^\d.]/g, ""))} /></Field><Field label="Expected revenue" hint="What you expect to bill. Never counted as revenue."><Input inputMode="decimal" value={f.expectedRevenue} onChange={(e) => put("expectedRevenue")(e.target.value.replace(/[^\d.]/g, ""))} /></Field>{!services && <Field label="Target completes per group"><Input value={f.targetCompletes} onChange={set("targetCompletes")} /></Field>}
            <Field label="Project description" className="sm:col-span-2" hint={paste && f.description && paste.replace(/\s+/g, " ").includes(f.description.replace(/\s+/g, " ").trim()) ? "This is the client's own text, so it is not printed. Write your own words to have it in the PDF." : "Printed in the PDF."}><Textarea value={f.description} onChange={set("description")} /></Field><Field label="Other requirements" className="sm:col-span-2" hint="Printed in the PDF."><Textarea value={f.notes} onChange={set("notes")} /></Field></div></details>
        </Part>
        {extra.fields.length > 0 && <Part title="Additional details"><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><ExtraInputs x={extra} /></div></Part>}
        {canDo(me, "rfqs", "edit") && !from && <Part title="Attachments (optional)"><div className="flex flex-wrap items-center gap-3"><UploadButton scope="rfq" onDone={(x) => setFiles((o) => [...o, ...x])} />{!files.length && <span className="text-xs muted">PDF, Word, Excel, PowerPoint, images and more, up to 8 MB each.</span>}</div>{files.length > 0 && <div className="mt-3"><FileList files={files} onRemove={(id) => setFiles(files.filter((x) => x.id !== id))} /></div>}</Part>}
      </div>}
      {step === 2 && services && <Part title="Services and countries" done={parts.length > 0 && !empty.length} hint="Enter how much of each service is needed. A matching rate card fills in the price and says why."><ServiceLines rows={rows} setRows={setRows} scope={named} entries={entries ?? []} editable currency={f.currency} prices={prices} own={own} setOwn={canUse(me, "view_selling") ? setOwn : undefined} /></Part>}
      {step === 2 && !services && <Part title="Target groups and countries" done={parts.length > 0 && parts.every((p) => formatQuantity(p.values, p.part) || isPassed(p.values.feasibility))} hint="The columns fit the service you choose. Use “Apply to…” under a column name to set one value for all or for selected countries.">
          <div className="-mx-4 -mb-4 sm:-mx-5 sm:-mb-5"><TargetGroups serviceAbove rows={rows} setRows={setRows} category={f.category} state={groups} editable clientId={client.clientId || null} currency={f.currency} prices={prices} own={own} setOwn={canUse(me, "view_selling") ? setOwn : undefined} /></div>
        </Part>}
      <StepBar back={step ? () => go(step - 1) : undefined} label="Next" busy={busy === "save"} disabled={step === 0 ? !choice.industryKey : step === 1 ? !ready : !parts.length || !!missingScope} onNext={() => (step === 0 ? takeChoice() : step === 1 ? go(2) : void save())}
        note={step === 0 ? (missingScope && entries && (choice.industryKey || tried) ? <span className="text-(--warn)">{missingScope}</span> : null) : step === 1 && missing.length > 0 ? <span className="text-(--warn)">{missing.map((m, i) => <span key={m}>{i > 0 && ", "}<span>{m}</span></span>)}</span> : step === 2 && !parts.length ? <span className="text-(--warn)">Choose at least one country</span> : step === 2 && empty.length > 0 ? <span className="text-(--warn)"><span>{services ? "No quantity yet:" : "No sample yet:"}</span> {[...new Set(empty)].slice(0, 4).join(", ")}{new Set(empty).size > 4 && "…"}</span> : step === 2 && total > 0 ? <><span className="muted">Total of the countries</span> <b className="text-lg tabular-nums">{fmtMoney(total, f.currency)}</b></> : null}><DraftState s={saver} /></StepBar>
      <Modal open={!!dups} onClose={() => setDups(null)} title="This may be a duplicate" footer={<><Button variant="ghost" onClick={() => setDups(null)}>Go back</Button><Button icon={<Plus className="size-4" />} onClick={() => save({ confirmDuplicate: true })}>Create a separate bid</Button></>}><div className="space-y-3"><p className="text-sm">Save it only if it is a different request. It will be marked as a possible duplicate.</p><DupList dups={dups ?? []} base={base} /></div></Modal>
      <Modal open={!!second} onClose={() => setSecond(null)} title="This request already has a bid" footer={<><Button variant="ghost" onClick={() => setSecond(null)}>Go back</Button><Button onClick={() => save({ confirmSecondBid: true, confirmDuplicate: true })}>Create a second bid</Button></>}><p className="text-sm"><span>Open</span> {second && <Link className="font-semibold text-(--accent)" href={`${base}/bids/${second.id}`}>{second.ref}</Link>}<span>, or create a second one for a separate offer.</span></p></Modal>
    </div>
  );
}
