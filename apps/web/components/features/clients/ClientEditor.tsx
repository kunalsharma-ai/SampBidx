"use client";
import { ExtraInputs, useExtraFields } from "../ExtraFields";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { AlertTriangle, ArrowLeft, ArrowRight, Building2, CheckCircle2, Clock, Factory, Globe2, Handshake, Lock, Mail, MapPin, Phone, Plus, Star, Trash2, Users, Wallet } from "lucide-react";
import { CONTACT_CATEGORIES, countryByCode } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, PageHeader, Select, Skeleton, Textarea, errorText, useToast } from "@/components/ui";
import { patch, post } from "@/lib/api";
import { canDo, useApi, useMe } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { cx } from "@/lib/format";
import { activePeople, type CompanyContact, type EditableCompany } from "../CompanyForm";
import { MasterOne, PlaceOne, newCountry, CurrencyOne } from "../MasterPick";
import { OwnerPick } from "../performance/OwnerPick";
import { PhoneInput } from "../PhoneInput";
import { CountryFlag } from "@/components/ui/CountryFlag";
import { COUNTRY_OPTIONS, One } from "../ops/bits";
import { Avatar, Confetti, RELATIONS, Ring, StepRail, relationLabel, tint, toneOf, type Step } from "./bits";

type Full = EditableCompany & { code: string; logoUrl: string | null; registrationNo: string | null };
const TEXT = ["name", "website", "industry", "entityType", "companySize", "clientCategory", "clientGroup", "country", "state", "city", "timeZone", "registeredAddress", "billingAddress", "taxId", "registrationNo", "paymentTerms", "notes"] as const;
type Values = Record<(typeof TEXT)[number], string> & { type: string; currency: string };
type Dup = { id: string; code: string; name: string; reason?: string };
type Person = CompanyContact & { uid: string };
const uid = () => Math.random().toString(36).slice(2);
const blank = (first: boolean): Person => ({ uid: uid(), name: "", email: "", designation: "", department: "", phone: "", kind: "GENERAL", isPrimary: first, defaultTo: first, defaultCc: false });
/** Fields that count for the ring. The name is the only one that is needed. */
const PARTS: (keyof Values)[][] = [["name", "website", "industry", "clientCategory", "entityType", "companySize"], ["country", "state", "city", "timeZone", "registeredAddress"], ["currency", "paymentTerms", "taxId"]];

export function ClientEditor() {
  const { data: me } = useMe(); const q = useSearchParams(); const id = q.get("edit");
  const { data, error } = useApi<Full>(id ? `/companies/${id}` : null, { revalidateIfStale: true });
  if (me && !canDo(me, "clients", "edit") && !canDo(me, "clients", "create")) return <Empty icon={<Lock className="size-6" />} title="Not available" text="You can read clients, but not add or change them." />;
  if (error) return <Empty title="Client not available" text={errorText(error)} action={<Link href={`${APP}/clients`}><Button variant="soft">Back to clients</Button></Link>} />;
  if (!me || (id && (!data || data.id !== id))) return <Skeleton className="h-96" />;
  return <Editor key={id ?? "new"} company={id ? data : undefined} contact={q.get("contact")} />;
}

function Editor({ company: c0, contact }: { company?: Full; contact: string | null }) {
  const { data: me } = useMe(); const mayPeople = canDo(me, "client_contacts", "create") || canDo(me, "client_contacts", "edit"), mayKind = canDo(me, "client_contacts", "manage");
  const extra = useExtraFields("client", c0?.id);
  const router = useRouter(); const toast = useToast(); const calm = useReducedMotion(); const top = useRef<HTMLDivElement>(null);
  const start = (): Values => ({ ...(Object.fromEntries(TEXT.map((k) => [k, c0?.[k] ?? ""])) as Record<(typeof TEXT)[number], string>), type: c0?.type ?? "CLIENT", currency: c0?.currency ?? "" });
  const [f, setF] = useState<Values>(start); const [people, setPeople] = useState<Person[]>(() => { const had = activePeople(c0).map((x) => ({ ...x, uid: x.id ?? uid() })); return !c0 || !had.length || contact === "new" ? [...had, blank(!had.length)] : had; });
  const [at, setAt] = useState(contact ? 3 : 0); const [dir, setDir] = useState(1); const [busy, setBusy] = useState(false); const [saved, setSaved] = useState<{ id: string; code: string; name: string } | null>(null);
  const [dups, setDups] = useState<Dup[]>([]); const [sure, setSure] = useState(false); const [owner, setOwner] = useState(""); const [touched, setTouched] = useState(false); const changed = useRef(false);
  const put = (p: Partial<Values>) => { changed.current = true; setF((x) => ({ ...x, ...p })); };
  const set = (k: keyof Values) => (e: { target: { value: string } }) => put({ [k]: e.target.value });
  const setP = (u: string, p: Partial<Person>) => { changed.current = true; setPeople((x) => x.map((y) => (y.uid === u ? { ...y, ...p } : y))); };

  // The list is searched while the person types, so a second copy is noticed before the work is done.
  const { name, website, taxId, registrationNo } = f, own = c0?.id;
  useEffect(() => {
    if (name.trim().length < 2) { setDups([]); return; }
    let off = false;
    const t = setTimeout(async () => { try { const r = await post<Dup[]>("/companies/check-duplicates", { name, website: website || null, taxId: taxId || null, registrationNo: registrationNo || null, excludeId: own }); if (!off) setDups(r); } catch { /* checked again when saving */ } }, 450);
    return () => { off = true; clearTimeout(t); };
  }, [name, website, taxId, registrationNo, own]);
  useEffect(() => { const w = (e: BeforeUnloadEvent) => { if (changed.current) e.preventDefault(); }; window.addEventListener("beforeunload", w); return () => window.removeEventListener("beforeunload", w); }, []);

  const real = people.filter((p) => p.name.trim() || p.email?.trim() || p.phone?.trim()), nameless = real.some((p) => !p.name.trim());
  const share = (keys: (keyof Values)[]) => Math.round((keys.filter((k) => f[k].trim()).length / keys.length) * 100);
  const person = real[0], pDone = person ? Math.round(([person.name, person.email, person.phone, person.designation].filter((x) => x?.trim()).length / 4) * 100) : 0;
  const steps: Step[] = [
    { key: "who", title: "Company", Icon: Building2, tone: "#6d4aff", done: share(PARTS[0]), bad: touched && name.trim().length < 2 }, { key: "where", title: "Location", Icon: Globe2, tone: "#0284c7", done: share(PARTS[1]) },
    { key: "terms", title: "Commercial", Icon: Handshake, tone: "#ea580c", done: share(PARTS[2]) }, { key: "people", title: "People", Icon: Users, tone: "#db2777", done: pDone, bad: touched && nameless },
  ];
  const all = [...PARTS.flat().map((k) => f[k]), person?.name, person?.email, person?.phone, person?.designation], percent = Math.round((all.filter((x) => x?.trim()).length / all.length) * 100);
  const go = (i: number) => { setDir(i > at ? 1 : -1); setAt(i); top.current?.scrollIntoView({ block: "nearest", behavior: calm ? "auto" : "smooth" }); };

  async function save() {
    setTouched(true);
    if (name.trim().length < 2) { go(0); toast({ tone: "bad", text: "Enter the company name" }); return; }
    if (extra.missing) { go(2); toast({ tone: "bad", text: extra.missing }); return; }
    if (nameless) { go(3); toast({ tone: "bad", text: "Enter a name for every contact, or remove the empty one." }); return; }
    if (!c0 && dups.length && !sure) { go(0); toast({ tone: "info", text: "This client may already be in your list" }); return; }
    setBusy(true);
    try {
      const contacts = real.map(({ uid: _u, ...p }) => ({ ...p, email: p.email || null, phone: p.phone || null, designation: p.designation || null, department: p.department || null }));
      if (contacts.length && !contacts.some((p) => p.isPrimary)) contacts[0].isPrimary = true;
      const body = { ...Object.fromEntries(TEXT.map((k) => [k, f[k].trim() || null])), type: f.type, currency: f.currency || "USD", ...(!c0 && owner ? { relationshipOwnerId: owner } : {}), ...(mayPeople ? { contacts } : {}), confirmDuplicate: sure || !!c0, ...extra.body };
      const r = c0 ? await patch<Full>(`/companies/${c0.id}`, { ...body, ...(mayPeople ? { removedContactIds: activePeople(c0).filter((x) => !contacts.some((y) => y.id === x.id)).map((x) => x.id) } : {}) }) : await post<Full>("/companies", body);
      changed.current = false;
      if (c0) { toast({ tone: "ok", text: "Changes saved" }); router.push(`${APP}/clients?open=${c0.id}`); return; }
      setSaved({ id: r.id, code: r.code, name: f.name.trim() });
    } catch (e) {
      const d = (e as { body?: { duplicates?: Dup[] } }).body?.duplicates;
      if (d) { setDups(d); go(0); } else toast({ tone: "bad", text: errorText(e) });
    }
    setBusy(false);
  }

  if (saved) return <Done saved={saved} onMore={() => { setF({ ...start() }); setOwner(""); setPeople([blank(true)]); setSaved(null); setDups([]); setSure(false); setTouched(false); setAt(0); }} />;
  const country = countryByCode(f.country);
  return (
    <div ref={top} className="scroll-mt-24">
      <PageHeader title={c0 ? "Edit client" : "New client"} subtitle={c0 ? <span data-no-translate>{c0.name} · {c0.code}</span> : "Start with the name. Everything else can follow when you know it."} actions={<Link href={c0 ? `${APP}/clients?open=${c0.id}` : `${APP}/clients`}><Button variant="ghost" icon={<ArrowLeft className="size-4 rtl:rotate-180" />}>{c0 ? "Back to the client" : "Back to clients"}</Button></Link>} />
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          <StepRail steps={steps} at={at} onGo={go} />
          <div className="card mt-3 overflow-hidden">
            <AnimatePresence mode="wait" initial={false} custom={dir}>
              <motion.section key={steps[at].key} aria-label={steps[at].title} initial={calm ? false : { opacity: 0, x: 26 * dir }} animate={{ opacity: 1, x: 0 }} exit={calm ? undefined : { opacity: 0, x: -26 * dir }} transition={{ duration: 0.18 }} className="p-5 sm:p-7">
                {at === 0 && <>
                  <Head Icon={Building2} tone="#6d4aff" title="Who is your new client?" text="We look through your list while you type, so nobody is added twice." />
                  <label className="block"><span className="sr-only">Company name</span><input autoFocus={!c0} value={f.name} maxLength={200} onChange={(e) => { setSure(false); put({ name: e.target.value }); }} placeholder="Company name" aria-invalid={(touched && name.trim().length < 2) || undefined} className="bare w-full rounded-none! border-b-2 border-(--border) bg-transparent pb-2 text-2xl font-extrabold tracking-tight transition focus:border-(--accent)! sm:text-3xl" /></label>
                  <AnimatePresence>{!!dups.length && !sure && <motion.div role="alert" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden"><div className="mt-4 rounded-2xl border border-(--warn)! bg-[color-mix(in_oklab,var(--warn)_10%,transparent)] p-4">
                    <div className="flex items-center gap-2 text-sm font-bold"><AlertTriangle className="size-4 shrink-0 text-(--warn)" /><span>Is it one of these? They are in your list already.</span></div>
                    <div className="mt-3 space-y-2">{dups.slice(0, 4).map((d) => <Link key={d.id} href={`${APP}/clients?open=${d.id}`} className="flex items-center gap-3 rounded-xl border bg-(--surface-solid) p-2.5 transition hover:border-(--accent)!"><Avatar name={d.name} className="size-9 text-xs" /><span className="min-w-0 flex-1"><b className="block truncate text-sm" data-no-translate>{d.name}</b><span className="text-xs muted" data-no-translate>{d.code}</span></span>{d.reason && <Badge tone="warn">{d.reason}</Badge>}</Link>)}</div>
                    <button type="button" onClick={() => setSure(true)} className="mt-3 text-sm font-semibold text-(--accent) hover:underline">No, this is a different company</button>
                  </div></motion.div>}</AnimatePresence>
                  <div role="radiogroup" aria-label="Relationship" className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">{RELATIONS.map((r) => { const on = f.type === r.key; return (
                    <button key={r.key} type="button" role="radio" aria-checked={on} onClick={() => put({ type: r.key })} style={tint(r.tone)} className={cx("relative rounded-2xl border-2 p-3.5 text-start transition hover:-translate-y-0.5", on ? "border-(--pick)! bg-[color-mix(in_oklab,var(--pick)_9%,transparent)] shadow-md" : "bg-(--surface-solid)")}>
                      <span className={cx("mb-2 grid size-9 place-items-center rounded-xl", on ? "pick-solid" : "pick-tile")}><r.Icon className="size-[18px]" /></span><b className="block text-sm leading-tight">{r.label}</b><span className="text-xs muted">{r.text}</span>
                      {on && <motion.span layoutId="relation" className="absolute end-3 top-3 text-(--pick)"><CheckCircle2 className="size-5" /></motion.span>}
                    </button>); })}</div>
                  {!c0 && <div className="mt-6"><OwnerPick optional value={owner} onChange={(v) => { changed.current = true; setOwner(v); }} /></div>}
                  <Grid>
                    <Field label="Website"><Input value={f.website} onChange={set("website")} placeholder="example.com" inputMode="url" /></Field>
                    <Field label="Industry"><MasterOne list="industries" label="Industry" value={f.industry} onChange={(v) => put({ industry: v })} /></Field>
                    <Field label="Business category"><MasterOne list="businessCategories" label="Business category" value={f.clientCategory} onChange={(v) => put({ clientCategory: v })} /></Field>
                    <Field label="Company type"><MasterOne list="companyTypes" label="Company type" value={f.entityType} onChange={(v) => put({ entityType: v })} /></Field>
                    <Field label="Company size"><MasterOne list="companySizes" label="Company size" value={f.companySize} onChange={(v) => put({ companySize: v })} /></Field>
                    <Field label="Client group" hint="The parent company, when there is one."><Input value={f.clientGroup} maxLength={80} onChange={set("clientGroup")} /></Field>
                  </Grid>
                </>}
                {at === 1 && <>
                  <Head Icon={Globe2} tone="#0284c7" title="Where are they?" text="Choose the city first if you like. The state, the country and the time zone follow." />
                  <Grid>
                    <Field label="Country"><One label="Country" options={COUNTRY_OPTIONS} value={f.country} onChange={(v) => put(newCountry(v))} /></Field>
                    <Field label="State or province"><PlaceOne list="states" label="State or province" country={f.country} value={f.state} onChange={(v) => put(v)} /></Field>
                    <Field label="City"><PlaceOne list="cities" label="City" country={f.country} state={f.state} value={f.city} onChange={(v) => put(v)} /></Field>
                    <Field label="Time zone"><MasterOne list="timeZones" label="Time zone" country={f.country} value={f.timeZone} onChange={(v) => put({ timeZone: v })} /></Field>
                    <Field label="Registered address" className="sm:col-span-2"><Textarea className="min-h-20" value={f.registeredAddress} onChange={set("registeredAddress")} /></Field>
                    <div className="sm:col-span-2"><Field label="Billing address"><Textarea className="min-h-20" value={f.billingAddress} onChange={set("billingAddress")} /></Field>{!!f.registeredAddress.trim() && f.billingAddress !== f.registeredAddress && <button type="button" onClick={() => put({ billingAddress: f.registeredAddress })} className="mt-1.5 text-xs font-semibold text-(--accent) hover:underline">Same as the registered address</button>}</div>
                  </Grid>
                </>}
                {at === 2 && <>
                  <Head Icon={Handshake} tone="#ea580c" title="How will you work together?" text="Quotations for this client start with these values." />
                  <div className="mb-5"><div className="mb-2 text-[0.8rem] font-semibold">Currency</div><div className="flex flex-wrap items-center gap-2">
                    {[...new Set([...(country ? [country.currency] : []), "USD", "EUR", "GBP", "INR"])].map((x) => <button key={x} type="button" aria-pressed={f.currency === x} onClick={() => put({ currency: x })} className={cx("rounded-full border px-4 py-2 text-sm font-bold transition hover:-translate-y-px", f.currency === x ? "border-transparent bg-(--accent) text-(--accent-ink) shadow-md" : "bg-(--surface-solid)")}><span data-no-translate>{x}</span>{country?.currency === x && <span className="ms-1.5 text-xs font-semibold opacity-80">local</span>}</button>)}
                    <CurrencyOne placeholder="Another currency" className="w-48" value={f.currency} onChange={(v) => put({ currency: v })} />
                  </div>{!f.currency && <p className="mt-2 text-xs muted">Without a choice the client starts with USD.</p>}</div>
                  <Grid>
                    <Field label="Payment terms"><MasterOne list="paymentTerms" label="Payment terms" value={f.paymentTerms} onChange={(v) => put({ paymentTerms: v })} /></Field>
                    <Field label="Tax ID"><Input value={f.taxId} maxLength={80} onChange={set("taxId")} /></Field>
                    <Field label="Registration number"><Input value={f.registrationNo} maxLength={80} onChange={set("registrationNo")} /></Field>
                    <Field label="Notes" hint="Only for your team." className="sm:col-span-2"><Textarea className="min-h-24" value={f.notes} onChange={set("notes")} /></Field>
                    <ExtraInputs x={extra} />
                  </Grid>
                </>}
                {at === 3 && <>
                  <Head Icon={Users} tone="#db2777" title="Who do you talk to?" text="The person with the star receives quotations first." />
                  {!mayPeople && <p className="rounded-xl bg-(--surface-2) px-4 py-3 text-sm muted">You may not add or change contacts. Ask your Super Admin for the right.</p>}
                  <div inert={!mayPeople} className={cx("space-y-4", !mayPeople && "opacity-60")}><AnimatePresence initial={false}>{people.map((p) => (
                    <motion.div key={p.uid} layout={!calm} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97 }} className={cx("rounded-2xl border-2 p-4", p.id && p.id === contact ? "border-(--accent)!" : "")}>
                      <div className="mb-4 flex items-center gap-3"><Avatar name={p.name || "?"} className="size-11 rounded-full! text-sm" /><div className="min-w-0 flex-1"><b className="block truncate">{p.name ? <span data-no-translate>{p.name}</span> : "New contact"}</b><span className="block truncate text-xs muted" data-no-translate>{[p.designation, p.department].filter(Boolean).join(" · ")}</span></div>
                        <button type="button" aria-pressed={p.isPrimary} aria-label="Primary contact" title="Primary contact" onClick={() => { changed.current = true; setPeople(people.map((x) => ({ ...x, isPrimary: x.uid === p.uid }))); }} className={cx("grid size-9 place-items-center rounded-full transition hover:bg-(--surface-2)", p.isPrimary ? "text-amber-500" : "muted")}><Star className={cx("size-5", p.isPrimary && "fill-current")} /></button>
                        <button type="button" aria-label="Remove contact" title="Remove contact" onClick={() => { changed.current = true; const rest = people.filter((x) => x.uid !== p.uid); if (p.isPrimary && rest[0]) rest[0] = { ...rest[0], isPrimary: true }; setPeople(rest); }} className="grid size-9 place-items-center rounded-full muted transition hover:bg-(--surface-2) hover:text-(--bad)"><Trash2 className="size-4" /></button></div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Field label="Name" error={touched && !p.name.trim() && real.includes(p) ? "Enter a name" : undefined}><Input value={p.name} maxLength={120} onChange={(e) => setP(p.uid, { name: e.target.value })} /></Field>
                        <Field label="Email"><Input type="email" value={p.email ?? ""} onChange={(e) => setP(p.uid, { email: e.target.value })} /></Field>
                        <Field label="Phone"><PhoneInput country={f.country} value={p.phone ?? ""} onChange={(phone) => setP(p.uid, { phone })} /></Field>
                        <Field label="Department"><MasterOne list="departments" label="Department" industry={f.industry} value={p.department ?? ""} onChange={(v) => setP(p.uid, { department: v, ...(v !== (p.department ?? "") && { designation: "" }) })} /></Field>
                        <Field label="Designation"><MasterOne list="designations" label="Designation" department={p.department ?? ""} value={p.designation ?? ""} onChange={(v) => setP(p.uid, { designation: v })} /></Field>
                        {!p.isPrimary && mayKind && <Field label="Contact type"><Select value={p.category ?? "CONTACT"} onChange={(e) => setP(p.uid, { category: e.target.value })}>{CONTACT_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</Select></Field>}
                      </div>
                    </motion.div>))}</AnimatePresence>
                    <button type="button" onClick={() => setPeople([...people, blank(!people.length)])} className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed py-4 text-sm font-bold text-(--accent) transition hover:border-(--accent)! hover:bg-(--surface-2)"><Plus className="size-4" />Add contact</button>
                  </div>
                </>}
              </motion.section>
            </AnimatePresence>
            <div className="flex flex-wrap items-center gap-2 border-t bg-(--surface-2) px-5 py-4 sm:px-7">
              {at > 0 && <Button variant="ghost" icon={<ArrowLeft className="size-4 rtl:rotate-180" />} onClick={() => go(at - 1)}>Back</Button>}<span className="flex-1" />
              {at < 3 && <Button variant="outline" onClick={() => go(at + 1)}>Next<ArrowRight className="size-4 rtl:rotate-180" /></Button>}
              <Button loading={busy} disabled={name.trim().length < 2} icon={<CheckCircle2 className="size-4" />} onClick={save}>{c0 ? "Save changes" : "Save client"}</Button>
            </div>
          </div>
        </div>
        <Preview f={f} person={person} percent={percent} logo={c0?.logoUrl} />
      </div>
    </div>
  );
}

const Grid = ({ children }: { children: React.ReactNode }) => <div className="mt-6 grid gap-x-5 gap-y-4 sm:grid-cols-2">{children}</div>;
const Head = ({ Icon, tone, title, text }: { Icon: typeof Users; tone: string; title: string; text: string }) => <div className="mb-5 flex items-center gap-4" style={tint(tone)}><span className="pick-solid floaty grid size-12 shrink-0 place-items-center rounded-2xl shadow-lg"><Icon className="size-6" /></span><div><h2 className="text-xl font-extrabold tracking-tight">{title}</h2><p className="text-sm muted">{text}</p></div></div>;

/** The client's card, drawn while the form is filled in. */
function Preview({ f, person, percent, logo }: { f: Values; person?: Person; percent: number; logo?: string | null }) {
  const [a, b] = useMemo(() => toneOf(f.name || "new"), [f.name]); const c = countryByCode(f.country);
  const line = (Icon: typeof Mail, v: string | null | undefined, text: string) => <div className={cx("flex items-center gap-2.5 text-sm", !v?.trim() && "opacity-55")}><Icon className="size-4 shrink-0" />{v?.trim() ? <span className="min-w-0 truncate" data-no-translate>{v}</span> : <span>{text}</span>}</div>;
  return (
    <aside className="xl:sticky xl:top-24" aria-label="Preview">
      <motion.div layout className="relative overflow-hidden rounded-(--radius) p-6 text-white shadow-2xl" style={{ background: `linear-gradient(150deg, ${a}, ${b})`, transition: "background .4s" }}>
        <span aria-hidden className="blob -end-10 -top-12 size-40 bg-white/40" /><span aria-hidden className="blob -bottom-16 -left-10 size-40 bg-black/25" />
        <div className="relative">
          <div className="flex items-start justify-between gap-3">{logo ? <Avatar name={f.name} logo={logo} className="size-14" /> : <span aria-hidden data-no-translate className="grid size-14 place-items-center rounded-2xl bg-white/20 text-2xl font-extrabold ring-1 ring-white/40">{f.name.trim()[0]?.toUpperCase() ?? "?"}</span>}<Ring percent={percent} tone="#ffffff" track="rgba(255,255,255,.3)" /></div>
          <div className="mt-4 line-clamp-2 text-xl font-extrabold leading-tight break-words">{f.name.trim() ? <span data-no-translate>{f.name}</span> : "Your new client"}</div>
          <div className="mt-2 flex flex-wrap gap-1.5 text-xs font-bold"><span className="rounded-full bg-white/20 px-2.5 py-1">{relationLabel(f.type)}</span>{f.currency && <span className="rounded-full bg-white/20 px-2.5 py-1" data-no-translate>{f.currency}</span>}{f.companySize && <span className="rounded-full bg-white/20 px-2.5 py-1">{f.companySize}</span>}</div>
          <div className="mt-5 space-y-2.5">
            {line(Factory, f.industry, "Industry")}
            <div className={cx("flex items-center gap-2.5 text-sm", !c && !f.city && "opacity-55")}>{c ? <CountryFlag code={c.code} /> : <MapPin className="size-4 shrink-0" />}{c || f.city ? <span className="min-w-0 truncate" data-no-translate>{[f.city, c?.name].filter(Boolean).join(", ")}</span> : <span>Location</span>}</div>
            {f.timeZone && line(Clock, f.timeZone, "")}{line(Wallet, f.paymentTerms, "Payment terms")}
          </div>
          <div className="mt-5 flex items-center gap-3 rounded-2xl bg-black/20 p-3">{person?.name.trim() ? <><span aria-hidden data-no-translate className="grid size-9 shrink-0 place-items-center rounded-full bg-white/25 text-sm font-bold">{person.name.trim()[0].toUpperCase()}</span><span className="min-w-0"><b className="block truncate text-sm" data-no-translate>{person.name}</b><span className="block truncate text-xs opacity-85" data-no-translate>{person.email || person.phone || person.designation}</span></span></> : <><Phone className="size-4 opacity-60" /><span className="text-sm opacity-75">Contact person</span></>}</div>
        </div>
      </motion.div>
      <p className="mt-3 px-1 text-xs muted">Only the name is needed. A complete client saves typing on every bid.</p>
    </aside>
  );
}

function Done({ saved, onMore }: { saved: { id: string; code: string; name: string }; onMore: () => void }) {
  return (
    <div className="card relative mx-auto mt-6 max-w-2xl overflow-hidden px-6 py-14 text-center">
      <Confetti />
      <motion.div initial={{ scale: 0, rotate: -30 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 240, damping: 14 }} className="mx-auto w-fit"><Avatar name={saved.name} className="size-20 rounded-3xl! text-2xl shadow-xl" /></motion.div>
      <h1 className="mt-6 text-2xl font-extrabold tracking-tight"><span data-no-translate>{saved.name}</span></h1><p className="mt-1 muted"><span>is in your client list now</span> · <b data-no-translate>{saved.code}</b></p>
      <div className="mt-8 flex flex-wrap justify-center gap-3"><Link href={`${APP}/clients?open=${saved.id}`}><Button size="lg">Open the client</Button></Link><Button size="lg" variant="soft" icon={<Plus className="size-4" />} onClick={onMore}>Add another client</Button><Link href={`${APP}/clients`}><Button size="lg" variant="ghost">All clients</Button></Link></div>
    </div>
  );
}
