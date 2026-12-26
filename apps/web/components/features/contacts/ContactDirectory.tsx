"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowLeft, Building2, Clock, FileStack, Globe2, History, Mail, MapPin, MessageCircle, MoreHorizontal, Pencil, Phone, RotateCcw, Search, Star, StickyNote, Trash2, UserRoundPlus, UserX, Users, Wallet, Copy as CopyIcon } from "lucide-react";
import { BID_STATUS_LABELS, CONTACT_CATEGORIES, CONTACT_FIELD_LABELS, contactCategory, countryByCode, type BidStatus, type ContactCategory } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, Select, Skeleton, StatusBadge, Tabs, Textarea, errorText } from "@/components/ui";
import { del, patch, post } from "@/lib/api";
import { canDo, canUse, useApi, useMe } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { cx, fmtDate, fmtDateTime } from "@/lib/format";
import { Avatar, tint } from "../clients/bits";
import { useAct } from "../ops/bits";
import { ContactDialog } from "./ContactDialog";
import { BLUES, CATEGORY_ICON, CategoryBadge, categoryOf, HEAD } from "./look";

type Person = { id: string; name: string; designation: string | null; department: string | null; email: string | null; altEmail: string | null; phone: string | null; altPhone: string | null; whatsapp: string | null; location: string | null; notes: string | null; category: ContactCategory; status: string; inactiveAt: string | null; inactiveReason: string | null; isPrimary: boolean; bids: number; emails: number; lastEmailAt: string | null };
type Directory = { client: { id: string; code: string; name: string; logoUrl: string | null; website: string | null; industry: string | null; country: string | null; city: string | null; currency: string; timeZone: string | null; paymentTerms: string | null; archivedAt: string | null }; limit: number; rights: { create: boolean; edit: boolean; manage: boolean; delete: boolean }; contacts: Person[] };
type Change = { id: string; action: string; reason: string | null; at: string; by: string | null; changes: { field: string; label: string; from: unknown; to: unknown }[] };
type Story = { contact: Person; bids: { id: string; ref: string; title: string; status: string; createdAt: string; line: string }[]; requests: { id: string; ref: string; title: string; status: string; createdAt: string }[]; emails: { id: string; subject: string; at: string; status: string; line: string; by: string | null; bid: { id: string; ref: string; title: string } | null }[]; changes: Change[] };
type Dialog = { kind: "add" } | { kind: "edit" | "story" | "off" | "remove"; p: Person };

/** Everybody a client is reached through, with their role, their details and their history. */
export function ContactDirectory({ id, embedded, start }: { id: string; /** Inside the page of the client, which has its own header */ embedded?: boolean; /** Opens the form for a new contact */ start?: boolean }) {
  const { data: me } = useMe(); const { data: d, error, mutate } = useApi<Directory>(`/companies/${id}/contacts`); const { act, busy } = useAct(); const calm = useReducedMotion();
  const [q, setQ] = useState(""); const [kind, setKind] = useState(""); const [dept, setDept] = useState(""); const [state, setState] = useState<"ACTIVE" | "INACTIVE">("ACTIVE"); const [by, setBy] = useState<"type" | "department">("type"); const [dlg, setDlg] = useState<Dialog | null>(start ? { kind: "add" } : null);
  const groups = useMemo(() => {
    const w = q.trim().toLowerCase(), list = (d?.contacts ?? []).filter((p) => p.status === state && (!kind || p.category === kind) && (!dept || (p.department ?? "") === dept) && (!w || [p.name, p.email, p.altEmail, p.designation, p.department, p.phone, p.location].some((x) => x?.toLowerCase().includes(w))));
    if (by === "type") return CONTACT_CATEGORIES.map((c) => ({ key: c.key as string, title: c.many as string, own: true, tone: c.tone as string, list: list.filter((p) => p.category === c.key) })).filter((g) => g.list.length);
    return [...new Set(list.map((p) => p.department ?? ""))].sort((a, b) => Number(!a) - Number(!b) || a.localeCompare(b)).map((x) => ({ key: x, title: x || "No department", own: !x, tone: BLUES.royal, list: list.filter((p) => (p.department ?? "") === x) }));
  }, [d, q, kind, dept, state, by]);
  if (error && !d) return <Empty icon={<Users className="size-6" />} title="Contact directory not available" text={errorText(error)} action={<Link href={`${APP}/clients`}><Button variant="soft">Back to clients</Button></Link>} />;
  if (!d || !me) return <div className="space-y-4"><Skeleton className="h-48" /><Skeleton className="h-96" /></div>;
  const c = d.client, r = d.rights, active = d.contacts.filter((p) => p.status === "ACTIVE"), gone = d.contacts.length - active.length, depts = [...new Set(d.contacts.map((p) => p.department).filter((x): x is string => !!x))].sort();
  const done = async () => { await mutate(); setDlg(null); };
  const fact = (Icon: typeof Mail, v?: string | null) => v && <span className="inline-flex min-w-0 items-center gap-1.5"><Icon aria-hidden className="size-3.5 shrink-0 opacity-80" /><span className="truncate" data-no-translate>{v}</span></span>;
  return (
    <div>
      {!embedded && <Link href={`${APP}/clients/${id}?tab=contacts`} className="mb-4 inline-flex items-center gap-1.5 text-sm muted hover:text-(--text)"><ArrowLeft className="size-4 rtl:rotate-180" />Back to the client</Link>}
      <header className="relative mb-5 overflow-hidden rounded-(--radius) p-5 text-white shadow-xl sm:p-7" style={{ background: HEAD }}>
        <span aria-hidden className="blob -end-10 -top-16 size-52 bg-cyan-400/40" /><span aria-hidden className="blob -bottom-20 start-1/3 size-44 bg-violet-400/40" />
        <div className="relative flex flex-wrap items-center gap-4">{!embedded && <Avatar name={c.name} logo={c.logoUrl} className="size-16 text-xl ring-2 ring-white/40" />}
          <div className="min-w-0 flex-1 basis-56">{embedded ? <h2 className="text-2xl font-extrabold tracking-tight">Contact Directory</h2> : <><div className="text-xs font-bold uppercase tracking-wider opacity-85">Contact Directory</div><h1 className="text-2xl font-extrabold tracking-tight break-words sm:text-3xl"><span data-no-translate>{c.name}</span></h1></>}
            {!embedded && <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs opacity-95"><span className="font-mono font-bold" data-no-translate>{c.code}</span>{fact(Building2, c.industry)}{fact(MapPin, [c.city, c.country && countryByCode(c.country)?.name].filter(Boolean).join(", "))}{fact(Globe2, c.website)}{fact(Clock, c.timeZone)}{fact(Wallet, [c.currency, c.paymentTerms].filter(Boolean).join(" · "))}</div>}</div>
          <div className="flex flex-wrap gap-2">{!embedded && canUse(me, "client_history") && <Link href={`${APP}/clients/${id}`} className="inline-flex h-10 items-center gap-2 rounded-xl bg-white/15 px-4 text-sm font-bold ring-1 ring-white/30 transition hover:bg-white/25"><FileStack className="size-4" />Bids and results</Link>}
            {r.create && <button type="button" onClick={() => setDlg({ kind: "add" })} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#ffffff] px-4 text-sm font-bold text-[#0b1f4d] shadow-lg transition hover:-translate-y-px"><UserRoundPlus className="size-4" />Add Another Contact</button>}</div></div>
        <div className="relative mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">{CONTACT_CATEGORIES.map((k) => { const n = active.filter((p) => p.category === k.key).length, Icon = CATEGORY_ICON[k.key], on = kind === k.key; return <button key={k.key} type="button" aria-pressed={on} onClick={() => setKind(on ? "" : k.key)} className={cx("flex items-center gap-3 rounded-2xl p-3 text-start ring-1 transition hover:bg-white/25", on ? "bg-white/30 ring-white" : "bg-white/12 ring-white/20")}><Icon aria-hidden className="size-5 shrink-0" /><span className="min-w-0"><b className="block text-xl leading-none">{n}</b><span className="text-xs leading-tight">{k.many}</span></span></button>; })}</div>
      </header>
      {c.archivedAt && <p className="mb-4 rounded-xl border border-(--warn)! px-4 py-2.5 text-sm">This client is in the archive. Its contacts can be read, but not changed.</p>}

      <div className="card relative z-10 mb-5 flex flex-wrap items-center gap-3 p-3">
        <div className="relative min-w-0 flex-1 basis-56"><Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><Input aria-label="Search contacts" className="ps-9!" placeholder="Name, e-mail, department, phone" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        {depts.length > 1 && <Select aria-label="Department" className="w-48!" value={dept} onChange={(e) => setDept(e.target.value)}><option value="">All departments</option>{depts.map((x) => <option key={x} value={x}>{x}</option>)}</Select>}
        <Tabs value={state} onChange={setState} tabs={[{ key: "ACTIVE", label: <><span>Active</span> {active.length}</> }, { key: "INACTIVE", label: <><span>Inactive</span> {gone}</> }]} />
        <Tabs value={by} onChange={setBy} tabs={[{ key: "type", label: "By type" }, { key: "department", label: "By department" }]} />
      </div>

      {!groups.length ? <div className="card"><Empty icon={<Users className="size-6" />} title={d.contacts.length ? "Nobody found" : "No contacts yet"} text={d.contacts.length ? "Change the search or the filters." : "Add the people you write to. The first one becomes the default primary contact."} action={!d.contacts.length && r.create ? <Button onClick={() => setDlg({ kind: "add" })}>Add contact</Button> : undefined} /></div>
        : <div className="space-y-6">{groups.map((g) => <section key={g.key || "none"}><h2 style={tint(g.tone)} className="mb-2.5 flex items-center gap-2 text-sm font-extrabold"><span aria-hidden className="size-2.5 rounded-full bg-(--pick)" />{g.own ? <span>{g.title}</span> : <span data-no-translate>{g.title}</span>}<span className="rounded-full bg-(--surface-2) px-2 text-xs muted">{g.list.length}</span></h2>
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2 2xl:grid-cols-3"><AnimatePresence mode="popLayout" initial={false}>{g.list.map((p) => <motion.li key={p.id} layout={!calm} initial={calm ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95 }} transition={{ duration: 0.2 }}><Card p={p} r={r} busy={busy} open={(k) => setDlg({ kind: k, p })}
            main={() => act(p.id, async () => { await post(`/companies/${id}/contacts/${p.id}/primary`, {}); await mutate(); }, "Default primary contact changed. E-mails already sent stay as they are.")}
            cc={() => act(p.id, async () => { await patch(`/companies/${id}/contacts/${p.id}`, { category: p.category === "CC" ? "CONTACT" : "CC" }); await mutate(); }, "Changes saved")}
            back={() => act(p.id, async () => { await post(`/companies/${id}/contacts/${p.id}/status`, { active: true }); await mutate(); }, "Contact is active again")} /></motion.li>)}</AnimatePresence></ul></section>)}</div>}

      {(dlg?.kind === "add" || dlg?.kind === "edit") && <ContactDialog key={dlg.kind === "edit" ? dlg.p.id : "add"} client={c} people={d.contacts} edit={dlg.kind === "edit" ? dlg.p.id : undefined} start={dlg.kind === "edit" ? dlg.p : undefined} title={dlg.kind === "add" ? "Add Another Contact" : undefined} mayManage={r.manage && !(dlg.kind === "edit" && (dlg.p.isPrimary || dlg.p.status !== "ACTIVE"))} onClose={() => setDlg(null)}
        onSave={async (b) => { if (dlg.kind === "edit") { const { category, ...rest } = b; await patch(`/companies/${id}/contacts/${dlg.p.id}`, { ...rest, ...(category !== dlg.p.category ? { category } : {}) }); } else await post(`/companies/${id}/contacts`, b); await done(); }}
        onExisting={(x) => { const p = d.contacts.find((y) => y.id === x.id); if (p) setDlg({ kind: "story", p }); }} />}
      {dlg?.kind === "story" && <ContactStory companyId={id} person={dlg.p} onClose={() => setDlg(null)} />}
      {dlg?.kind === "off" && <Deactivate p={dlg.p} others={active.filter((x) => x.id !== dlg.p.id)} busy={!!busy} onClose={() => setDlg(null)} onSave={(b) => act("off", async () => { await post(`/companies/${id}/contacts/${dlg.p.id}/status`, { active: false, ...b }); await done(); }, "Contact deactivated. The history stays.")} />}
      {dlg?.kind === "remove" && <Modal open onClose={() => setDlg(null)} title="Remove contact" text={<span data-no-translate>{dlg.p.name}</span>} footer={<><Button variant="ghost" onClick={() => setDlg(null)}>Cancel</Button><Button variant="danger" loading={busy === "rm"} onClick={() => act("rm", async () => { await del(`/companies/${id}/contacts/${dlg.p.id}`); await done(); }, "Contact removed")}>Remove</Button></>}><p className="text-sm">Only for somebody who was added by mistake. A person who is part of bids or e-mails cannot be removed, only deactivated.</p></Modal>}
    </div>
  );
}

function Card({ p, r, busy, open, main, cc, back }: { p: Person; r: Directory["rights"]; busy: string | null; open: (k: "edit" | "story" | "off" | "remove") => void; main: () => void; cc: () => void; back: () => void }) {
  const [more, setMore] = useState(false); const k = categoryOf(contactCategory(p)), off = p.status !== "ACTIVE";
  const line = (Icon: typeof Mail, v: string | null, href?: string, label?: string) => v && <div className="flex min-w-0 items-center gap-2 text-sm"><Icon aria-label={label} className="size-4 shrink-0 text-(--pick)" />{href ? <a href={href} target={href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className="truncate hover:underline" title={v} data-no-translate><bdi dir="ltr">{v}</bdi></a> : <span className="truncate" title={v} data-no-translate>{v}</span>}</div>;
  const choice = (Icon: typeof Mail, text: string, on: () => void, bad = false) => <button type="button" onClick={() => { setMore(false); on(); }} className={cx("flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-sm font-semibold hover:bg-(--surface-2)", bad && "text-(--bad)")}><Icon className="size-4 shrink-0" />{text}</button>;
  const actions = [r.manage && !p.isPrimary && !off && choice(Star, "Make default primary", main), r.manage && !p.isPrimary && !off && choice(CopyIcon, p.category === "CC" ? "Take off CC contacts" : "Make CC contact", cc), r.delete && !off && choice(UserX, "Deactivate", () => open("off")), r.delete && !p.bids && !p.emails && !(p.isPrimary && !off) && choice(Trash2, "Remove", () => open("remove"), true)].filter(Boolean);
  return (
    <article style={tint(k.tone)} className={cx("card group relative flex h-full flex-col p-4 transition hover:-translate-y-0.5 hover:shadow-xl", p.isPrimary && "border-2 border-(--pick)!", off && "opacity-80")}>
      <span aria-hidden className="absolute inset-x-4 top-0 h-1 rounded-b-full bg-(--pick)" />
      <div className="flex items-start gap-3"><Avatar name={p.name} className="size-12 rounded-2xl! text-sm" /><div className="min-w-0 flex-1"><h3 className="truncate font-extrabold leading-tight" title={p.name}><span data-no-translate>{p.name}</span></h3><p className="truncate text-xs muted" data-no-translate>{[p.designation, p.department].filter(Boolean).join(" · ") || "–"}</p><div className="mt-1.5 flex flex-wrap gap-1.5"><CategoryBadge category={p.category} main={p.isPrimary} />{off && <Badge tone="warn">Inactive</Badge>}</div></div>
        {actions.length > 0 && <div className="relative"><button type="button" aria-label="More actions" title="More actions" aria-expanded={more} disabled={busy === p.id} onClick={() => setMore(!more)} onBlur={(e) => { if (!e.currentTarget.parentElement?.contains(e.relatedTarget)) setMore(false); }} className="grid size-9 place-items-center rounded-full transition hover:bg-(--surface-2)"><MoreHorizontal className="size-5" /></button>
          {more && <div onMouseDown={(e) => e.preventDefault()} className="absolute end-0 top-10 z-20 w-56 rounded-xl border bg-(--surface-solid) p-1.5 shadow-2xl">{actions.map((a, i) => <div key={i}>{a}</div>)}</div>}</div>}</div>
      <div className="mt-3 flex-1 space-y-1.5">{line(Mail, p.email, `mailto:${p.email}`)}{line(Mail, p.altEmail, `mailto:${p.altEmail}`, "Alternative e-mail")}{line(Phone, p.phone, `tel:${p.phone?.replace(/[^\d+]/g, "")}`)}{line(Phone, p.altPhone, `tel:${p.altPhone?.replace(/[^\d+]/g, "")}`, "Alternative phone")}{line(MessageCircle, p.whatsapp, `https://wa.me/${p.whatsapp?.replace(/\D/g, "")}`, "WhatsApp")}{line(MapPin, p.location)}{line(StickyNote, p.notes)}{!p.email && !p.phone && <p className="text-xs muted">No e-mail address or phone saved</p>}
        {off && p.inactiveAt && <p className="text-xs muted"><span>Inactive since</span> {fmtDate(p.inactiveAt)}{p.inactiveReason && <span data-no-translate> · {p.inactiveReason}</span>}</p>}</div>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-3 text-xs"><span><b>{p.bids}</b> <span className="muted">bids</span></span><span><b>{p.emails}</b> <span className="muted">e-mails</span></span>{p.lastEmailAt && <span className="muted">{fmtDate(p.lastEmailAt)}</span>}
        <span className="ms-auto flex gap-1">{off && r.delete && <Button size="sm" variant="soft" loading={busy === p.id} icon={<RotateCcw className="size-3.5" />} onClick={back}>Reactivate</Button>}<Button size="sm" variant="ghost" icon={<History className="size-3.5" />} onClick={() => open("story")}>History</Button>{r.edit && <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => open("edit")}>Edit</Button>}</span></div>
    </article>
  );
}

function Deactivate({ p, others, busy, onClose, onSave }: { p: Person; others: Person[]; busy: boolean; onClose: () => void; onSave: (b: { reason: string | null; newPrimaryId: string | null }) => void }) {
  const need = p.isPrimary && others.length > 0; const [reason, setReason] = useState(""); const [next, setNext] = useState((others.find((x) => x.category === "PRIMARY") ?? others[0])?.id ?? "");
  return (
    <Modal open onClose={onClose} title="Deactivate contact" icon={UserX} tone="#d97706" text={<span data-no-translate>{p.name}</span>} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={need && !next} onClick={() => onSave({ reason: reason.trim() || null, newPrimaryId: need ? next : null })}>Deactivate</Button></>}>
      <div className="space-y-4"><p className="text-sm">Bids, e-mails and changes stay in the history. Nobody chooses this person by accident: the app warns first.</p>
        {need && <Field required label="New default primary contact"><Select value={next} onChange={(e) => setNext(e.target.value)}>{others.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>}
        <Field label="Reason" optional><Textarea className="min-h-20" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field></div>
    </Modal>
  );
}

const ACTIONS: Record<string, string> = { ADDED: "Added", UPDATED: "Changed", PRIMARY: "Default primary contact", DEACTIVATED: "Deactivated", REACTIVATED: "Reactivated", REMOVED: "Removed" };
const said = (field: string, v: unknown) => (v === null || v === undefined || v === "" ? "–" : field === "category" ? categoryOf(String(v)).label : typeof v === "boolean" ? (v ? "Yes" : "No") : v === "ACTIVE" ? "Active" : v === "INACTIVE" ? "Inactive" : String(v));

/** What one person was part of: bids, e-mails and changes. */
function ContactStory({ companyId, person, onClose }: { companyId: string; person: Person; onClose: () => void }) {
  const { data: me } = useMe(); const { data: d, error } = useApi<Story>(`/companies/${companyId}/contacts/${person.id}/history`, { keepPreviousData: false }); const [tab, setTab] = useState<"bids" | "emails" | "changes">("bids"); const link = canDo(me, "bids", "view");
  const none = (text: string) => <p className="rounded-2xl border border-dashed p-6 text-center text-sm muted">{text}</p>;
  return (
    <Modal open wide onClose={onClose} icon={History} tone={BLUES.royal} title={<span data-no-translate>{person.name}</span>} text={<span data-no-translate>{[person.designation, person.email].filter(Boolean).join(" · ")}</span>} footer={<Button variant="soft" onClick={onClose}>Close</Button>}>
      {error ? <p className="text-sm text-(--bad)">{errorText(error)}</p> : !d ? <Skeleton className="h-60" /> : <>
        <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ key: "bids", label: <><span>Bids and requests</span> {d.bids.length + d.requests.length}</> }, { key: "emails", label: <><span>E-mails</span> {d.emails.length}</> }, { key: "changes", label: <><span>Changes</span> {d.changes.length}</> }]} /></div>
        {tab === "bids" && (!d.bids.length && !d.requests.length ? none("Not part of a bid yet.") : <ul className="space-y-2">{d.bids.map((b) => <li key={b.id} className="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2.5 text-sm"><Badge tone="accent">{b.line}</Badge><span className="font-mono text-xs muted">{b.ref}</span>{link ? <Link className="min-w-0 flex-1 truncate font-semibold hover:text-(--accent)" href={`${APP}/bids/${b.id}`} data-no-translate>{b.title}</Link> : <b className="min-w-0 flex-1 truncate" data-no-translate>{b.title}</b>}<StatusBadge status={b.status} label={BID_STATUS_LABELS[b.status as BidStatus]} /><span className="text-xs muted">{fmtDate(b.createdAt)}</span></li>)}
          {d.requests.map((b) => <li key={b.id} className="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2.5 text-sm"><Badge>Request</Badge><span className="font-mono text-xs muted">{b.ref}</span><Link className="min-w-0 flex-1 truncate font-semibold hover:text-(--accent)" href={`${APP}/rfqs/${b.id}`} data-no-translate>{b.title}</Link><span className="text-xs muted">{fmtDate(b.createdAt)}</span></li>)}</ul>)}
        {tab === "emails" && (!d.emails.length ? none("No e-mail yet that you can see.") : <ul className="space-y-2">{d.emails.map((e) => <li key={e.id} className="rounded-xl border px-3 py-2.5 text-sm"><div className="flex flex-wrap items-center gap-2"><Badge tone={e.line === "TO" ? "accent" : "info"}>{e.line}</Badge><b className="min-w-0 flex-1 truncate" data-no-translate>{e.subject}</b><StatusBadge status={e.status} /></div><div className="mt-1 text-xs muted"><span>{fmtDateTime(e.at)}</span>{e.by && <span data-no-translate> · {e.by}</span>}{e.bid && <> · {link ? <Link className="font-semibold text-(--accent)" href={`${APP}/bids/${e.bid.id}`}>{e.bid.ref}</Link> : e.bid.ref}</>}</div></li>)}</ul>)}
        {tab === "changes" && (!d.changes.length ? none("Nothing was changed yet.") : <ol className="space-y-3 border-s-2 ps-4">{d.changes.map((x) => <li key={x.id} className="relative text-sm"><span aria-hidden className="absolute -start-[1.42rem] top-1.5 size-2.5 rounded-full bg-[#2f55d4]" /><div className="flex flex-wrap items-center gap-2"><b>{ACTIONS[x.action] ?? x.action}</b><span className="text-xs muted"><span>{fmtDateTime(x.at)}</span>{x.by && <span data-no-translate> · {x.by}</span>}</span></div>{x.changes.map((y) => <div key={y.field} className="text-xs"><span className="muted">{CONTACT_FIELD_LABELS[y.field] ?? y.label}:</span> <s className="muted"><span>{said(y.field, y.from)}</span></s> <b>{said(y.field, y.to)}</b></div>)}{x.reason && <p className="text-xs" data-no-translate>“{x.reason}”</p>}</li>)}</ol>)}
        <p className="mt-4 text-xs muted">You see the bids you can open and their e-mails. A blind copy is shown only to the sender and to Super Admins.</p></>}
    </Modal>
  );
}
