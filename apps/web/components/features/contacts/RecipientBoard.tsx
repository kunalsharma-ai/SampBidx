"use client";
import { useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { AlertTriangle, AtSign, ClipboardCopy, Eye, Mail, Search, Star, UserRoundPlus, Users, X } from "lucide-react";
import { CONTACT_CATEGORIES, contactCategory, contactWithMail, entryOf, lineOf, mailKey, MAX_ON_LINE, placeRecipient, RECIPIENT_LINES, type BidRecipientEntry, type DirectoryPerson, type RecipientLine, type RecipientLists, type RecipientWarning } from "@sampbidx/core";
import { Badge, Button, Input, Modal, useToast } from "@/components/ui";
import { cx } from "@/lib/format";
import { Avatar, tint } from "../clients/bits";
import { BLUES, CategoryBadge, HEAD } from "./look";
import { ContactDialog, isMail, LINE_NAMES, type Existing, type PersonBody } from "./ContactDialog";

const TONES: Record<RecipientLine, string> = { to: BLUES.electric, cc: BLUES.violet, bcc: BLUES.navy };
const count = (r: RecipientLists) => r.to.length + r.cc.length + r.bcc.length;

/**
 * Who the e-mails of a bid go to: main recipient, additional To, CC and BCC. The client's contacts are offered; an address can
 * be typed, and a new person can be added to the directory or for this bid only. `value` is what POST and PUT of a bid take.
 */
export function RecipientBoard({ client, people, value, onChange, editable = true, mayAdd, mayManage, warnings = [], hiddenBcc = 0, onCreate, note }: {
  client: { name: string; country?: string | null; industry?: string | null }; people: DirectoryPerson[]; value: RecipientLists; onChange: (v: RecipientLists) => void; editable?: boolean; mayAdd: boolean; mayManage: boolean; warnings?: RecipientWarning[]; hiddenBcc?: number;
  /** Saves a person in the directory and gives back the saved contact */ onCreate: (b: PersonBody) => Promise<DirectoryPerson>; note?: React.ReactNode;
}) {
  const calm = useReducedMotion(); const toast = useToast(); const [q, setQ] = useState(""); const [kind, setKind] = useState(""); const [typed, setTyped] = useState(""); const [line, setLine] = useState<RecipientLine>("cc"); const [alt, setAlt] = useState<Record<string, boolean>>({});
  const [adding, setAdding] = useState(false); const [preview, setPreview] = useState(false); const [ask, setAsk] = useState<{ entry: BidRecipientEntry; line: RecipientLine; first: boolean } | null>(null);
  const all = [...value.to, ...value.cc, ...value.bcc];
  const place = (e: BidRecipientEntry, l: RecipientLine | null, first = false, sure = false) => {
    const known = contactWithMail(people, [e.email]);
    if (l && !sure && known?.status === "INACTIVE" && !lineOf(value, e.email)) { setAsk({ entry: e, line: l, first }); return; }
    if (l && value[l].length >= MAX_ON_LINE && lineOf(value, e.email) !== l) { toast({ tone: "bad", text: `At most ${MAX_ON_LINE} addresses fit on one line.` }); return; }
    onChange(placeRecipient(value, e, l, first));
  };
  const addTyped = () => {
    const list = [...new Set(typed.split(/[,;\s]+/).map(mailKey).filter(Boolean))]; if (!list.length) return;
    const wrong = list.filter((x) => !isMail(x)); let next = value;
    for (const email of list.filter(isMail)) { const c = contactWithMail(people, [email]); if (c?.status === "INACTIVE") { setAsk({ entry: entryOf(c, email), line, first: false }); continue; } if (lineOf(next, email) !== line && next[line].length >= MAX_ON_LINE) { toast({ tone: "bad", text: `At most ${MAX_ON_LINE} addresses fit on one line.` }); break; } next = placeRecipient(next, c ? entryOf(c, email) : { email, name: null, designation: null, department: null, phone: null, category: null, source: "TYPED", contactId: null }, line); }
    if (next !== value) onChange(next); setTyped(wrong.join(", ")); if (wrong.length) toast({ tone: "bad", text: "Enter a valid e-mail" });
  };
  const kinds = CONTACT_CATEGORIES.map((c) => ({ ...c, n: people.filter((p) => contactCategory(p) === c.key).length })).filter((c) => c.n);
  const shown = useMemo(() => { const w = q.trim().toLowerCase(); return people.filter((p) => (!kind || contactCategory(p) === kind) && (!w || [p.name, p.email, p.altEmail, p.designation, p.department].some((x) => x?.toLowerCase().includes(w)))).sort((a, b) => Number(a.status === "INACTIVE") - Number(b.status === "INACTIVE")); }, [people, q, kind]);
  const warn = (e: BidRecipientEntry) => { const c = contactWithMail(people, [e.email]); return c?.status === "INACTIVE" ? "This person is marked as inactive. Check whether they still work there." : warnings.find((w) => w.email === e.email && w.code !== "INACTIVE")?.message; };
  const spring = calm ? { duration: 0 } : { type: "spring" as const, stiffness: 420, damping: 32 };

  const chip = (e: BidRecipientEntry, l: RecipientLine, main = false) => { const w = warn(e); return (
    <motion.li key={e.email} layout={!calm} initial={calm ? false : { opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }} transition={spring} className={cx("flex max-w-full items-center gap-2 rounded-2xl border bg-(--surface-solid) py-1.5 pe-1.5 ps-1.5 shadow-sm", main && "w-full border-2 border-(--pick)! p-2.5", w && "border-(--warn)!")}>
      <Avatar name={e.name ?? e.email} className={cx("rounded-full!", main ? "size-11 text-sm" : "size-7 text-[0.6rem]")} />
      <span className="min-w-0 flex-1 text-sm leading-tight"><b className="block truncate" data-no-translate title={e.name ?? e.email}>{e.name ?? e.email}</b>{(main || e.name) && <span className="block truncate text-xs muted" data-no-translate title={e.email}>{main ? [e.designation, e.name ? e.email : null, e.phone && `\u2066${e.phone}\u2069`].filter(Boolean).join(" · ") : e.email}</span>}</span>
      {e.source === "BID_ONLY" && <Badge tone="info">This bid only</Badge>}
      {w && <span title={w} className="text-(--warn)"><AlertTriangle aria-label={w} className="size-4 shrink-0" /></span>}
      {editable && !main && <button type="button" title="Make main recipient" aria-label="Make main recipient" onClick={() => place(e, "to", true)} className="grid size-7 shrink-0 place-items-center rounded-full muted transition hover:bg-(--surface-2) hover:text-amber-500"><Star className="size-3.5" /></button>}
      {editable && <button type="button" title="Remove" aria-label="Remove" onClick={() => place(e, null)} className="grid size-7 shrink-0 place-items-center rounded-full muted transition hover:bg-(--surface-2) hover:text-(--bad)"><X className="size-4" /></button>}
    </motion.li>); };
  const row = (title: string, l: RecipientLine, list: BidRecipientEntry[], empty: string, main = false) => (
    <div style={tint(TONES[l])} className="rounded-2xl border bg-(--surface-2) p-3"><div className="mb-2 flex items-center gap-2 text-xs font-bold"><span aria-hidden className="pick-solid grid h-5 min-w-8 place-items-center rounded-md px-1.5 text-[0.65rem]" data-no-translate>{LINE_NAMES[l]}</span><span>{title}</span>{!main && list.length > 0 && <span className="ms-auto muted">{list.length}</span>}</div>
      <ul className="flex flex-wrap gap-2"><AnimatePresence mode="popLayout" initial={false}>{list.map((e) => chip(e, l, main))}</AnimatePresence>{!list.length && <li className="py-1 text-xs muted">{empty}</li>}</ul></div>
  );
  const bccText = hiddenBcc ? <li className="py-1 text-xs muted"><span>{hiddenBcc}</span> <span>hidden. Only people who work on the bid see them.</span></li> : null;

  return (
    <section aria-label="Client Recipients & Communication Contacts" className="overflow-hidden rounded-(--radius) border bg-(--surface-solid) shadow-sm">
      <header className="relative flex flex-wrap items-center gap-3 overflow-hidden px-4 py-4 text-white sm:px-5" style={{ background: HEAD }}>
        <span aria-hidden className="blob -end-8 -top-12 size-36 bg-cyan-400/40" />
        <span aria-hidden className="relative grid size-11 shrink-0 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/30"><Users className="size-5" /></span>
        <div className="relative min-w-0 flex-1"><h2 className="text-base font-extrabold leading-tight sm:text-lg">Client Recipients &amp; Communication Contacts</h2><p className="text-xs opacity-90">Who gets the e-mails of this bid. Changes here never change the contact directory.</p></div>
        <div className="relative flex flex-wrap gap-2">{count(value) > 0 && <button type="button" onClick={() => setPreview(true)} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white/15 px-3 text-xs font-bold ring-1 ring-white/30 transition hover:bg-white/25"><Eye className="size-4" /><span>Preview the list</span><span className="rounded-full bg-white/25 px-1.5">{count(value) + hiddenBcc}</span></button>}
          {editable && mayAdd && <button type="button" onClick={() => setAdding(true)} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#ffffff] px-3 text-xs font-bold text-[#0b1f4d] shadow transition hover:-translate-y-px"><UserRoundPlus className="size-4" /><span>Add New Client Contact</span></button>}</div>
      </header>
      {note && <div className="border-b bg-(--surface-2) px-4 py-2 text-xs sm:px-5">{note}</div>}
      <div className={cx("grid grid-cols-[minmax(0,1fr)] gap-5 p-4 sm:p-5", editable && "lg:grid-cols-2")}>
        {editable && <div className="min-w-0">
          <div className="mb-2 flex items-center gap-2 text-sm font-bold"><span>Contacts of this client</span><span className="rounded-full bg-(--surface-2) px-2 text-xs muted">{people.length}</span></div>
          {people.length > 5 && <div className="relative mb-2"><Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><Input aria-label="Search contacts" className="ps-9!" placeholder="Name, e-mail, department" value={q} onChange={(e) => setQ(e.target.value)} /></div>}
          {kinds.length > 1 && <div className="mb-2 flex flex-wrap gap-1.5">{[{ key: "", many: "All", tone: BLUES.royal, n: people.length }, ...kinds].map((k) => <button key={k.key} type="button" aria-pressed={kind === k.key} style={tint(k.tone)} onClick={() => setKind(k.key)} className={cx("rounded-full px-3 py-1 text-xs font-bold transition", kind === k.key ? "pick-solid shadow" : "pick-tile")}><span>{k.many}</span> {k.n}</button>)}</div>}
          <ul className="scroll-thin max-h-[26rem] space-y-2 overflow-y-auto overscroll-contain pe-1">
            {shown.map((p) => { const used = [p.email, p.altEmail].map(mailKey).find((m) => m && lineOf(value, m)), mail = used ?? mailKey(alt[p.id] ? p.altEmail || p.email : p.email || p.altEmail), at = mail ? lineOf(value, mail) : null, main = !!mail && value.to[0]?.email === mail, other = [p.email, p.altEmail].map(mailKey).find((m) => m && m !== mail), off = p.status === "INACTIVE";
              const e = mail ? entryOf(p, mail) : null; const btn = (label: string, on: boolean, tone: string, act: () => void, title: string) => <button key={label} type="button" aria-pressed={on} title={title} aria-label={`${title}: ${p.name}`} data-no-translate style={tint(tone)} onClick={act} className={cx("min-w-9 px-2 py-1.5 text-[0.7rem] font-extrabold transition not-first:border-s", on ? "pick-solid" : "muted hover:bg-(--surface-2)")}>{label === "★" ? <Star aria-hidden className={cx("mx-auto size-3.5", on && "fill-current")} /> : label}</button>;
              return <li key={p.id} className={cx("rounded-2xl border p-2.5 transition", at && "border-[#2f55d4]/50! bg-[color-mix(in_oklab,#2f55d4_6%,transparent)]", (off || !mail) && !at && "opacity-65")}>
                <div className="flex flex-wrap items-center gap-2.5"><Avatar name={p.name} className="size-9 rounded-full! text-xs" />
                  <div className="min-w-0 flex-1 basis-32 text-sm leading-tight"><b className="block truncate" data-no-translate title={p.name}>{p.name}</b><span className="block truncate text-xs muted" data-no-translate>{[p.designation, p.department].filter(Boolean).join(" · ")}</span><span className="block truncate text-xs muted" data-no-translate title={mail}>{mail}</span></div>
                  {e ? <div role="group" aria-label={p.name} className="flex shrink-0 overflow-hidden rounded-xl border bg-(--surface-solid)">{btn("★", main, "#d97706", () => place(e, main ? null : "to", true), "Main recipient")}{RECIPIENT_LINES.map((l) => btn(LINE_NAMES[l], at === l && !(l === "to" && main), TONES[l], () => place(e, at === l && !main ? null : l), l === "to" ? "Additional recipient" : LINE_NAMES[l]))}</div> : <span className="text-xs muted">No e-mail address saved</span>}</div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 empty:hidden"><CategoryBadge category={contactCategory(p)} main={p.isPrimary} />{off && <Badge tone="warn">Inactive</Badge>}{other && <button type="button" className="truncate text-xs font-semibold text-(--accent) hover:underline" onClick={() => { setAlt({ ...alt, [p.id]: other === mailKey(p.altEmail) }); if (at) onChange(Object.fromEntries(RECIPIENT_LINES.map((l) => [l, value[l].map((x) => (x.email === mail ? entryOf(p, other) : x))])) as unknown as RecipientLists); }}><span>Use instead:</span> <span data-no-translate>{other}</span></button>}</div></li>; })}
            {!shown.length && <li className="rounded-2xl border border-dashed p-5 text-center text-sm muted">{people.length ? "Nobody found" : "This client has no contacts yet."}</li>}
          </ul>
          {mayAdd && <div className="mt-3"><div className="mb-1.5 flex items-center gap-1.5 text-[0.8rem] font-semibold"><AtSign className="size-3.5" /><span>Type an address</span></div><div className="flex flex-wrap gap-1.5 sm:flex-nowrap"><Input type="text" inputMode="email" autoComplete="off" aria-label="Type an address" className="min-w-0 flex-1 basis-40" placeholder="name@example.com" value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTyped(); } }} />
            <select aria-label="Line for the other address" className="inp w-24! shrink-0" value={line} onChange={(e) => setLine(e.target.value as RecipientLine)}>{RECIPIENT_LINES.map((l) => <option key={l} value={l}>{LINE_NAMES[l]}</option>)}</select><Button variant="soft" disabled={!typed.trim()} onClick={addTyped}>Add</Button></div></div>}
        </div>}
        <div className="min-w-0 space-y-3" aria-live="polite">
          <div className="flex items-center gap-2 text-sm font-bold"><Mail className="size-4 text-[#2f55d4]" /><span>The e-mail goes to</span></div>
          {row("Main recipient", "to", value.to.slice(0, 1), "Nobody yet. Press the star beside a person.", true)}
          {row("Additional recipients", "to", value.to.slice(1), "Nobody")}
          {row("Copy", "cc", value.cc, "Nobody")}
          {bccText && !value.bcc.length ? <div className="rounded-2xl border bg-(--surface-2) p-3"><b className="text-xs">BCC</b><ul>{bccText}</ul></div> : row("Blind copy, not seen by the others", "bcc", value.bcc, "Nobody")}
          {all.some(warn) && <p role="status" className="flex gap-2 rounded-xl bg-[color-mix(in_oklab,var(--warn)_12%,transparent)] px-3 py-2 text-xs"><AlertTriangle className="size-4 shrink-0 text-(--warn)" /><span className="space-y-1">{all.flatMap((e) => { const w = warn(e); return w ? [<span key={e.email} className="block"><b data-no-translate>{e.name ?? e.email}</b> <span>{w}</span></span>] : []; })}</span></p>}
        </div>
      </div>
      {adding && <ContactDialog client={client} people={people as Existing[]} mayManage={mayManage} line="cc" onClose={() => setAdding(false)}
        onSave={async (b, l) => { const c = await onCreate(b); onChange(placeRecipient(value, entryOf(c), l ?? "cc")); setAdding(false); toast({ tone: "ok", text: "Saved in the contact directory and added to this bid" }); }}
        onBidOnly={(b, l) => { onChange(placeRecipient(value, guest(b), l ?? "cc")); setAdding(false); toast({ tone: "ok", text: "Added to this bid only" }); }}
        onExisting={(x, l) => { setAdding(false); const c = people.find((p) => p.id === x.id); if (c) place(entryOf(c, c.email || c.altEmail), l ?? "cc"); }} />}
      <Modal open={!!ask} onClose={() => setAsk(null)} title="This person is marked as inactive" icon={AlertTriangle} tone="#d97706" footer={<><Button variant="ghost" onClick={() => setAsk(null)}>Do not add</Button><Button onClick={() => { if (ask) place(ask.entry, ask.line, ask.first, true); setAsk(null); }}>Add anyway</Button></>}><p className="text-sm"><b data-no-translate>{ask?.entry.name} · {ask?.entry.email}</b></p><p className="mt-2 text-sm">Perhaps this person no longer works for the client. Prices could reach somebody who should not see them.</p></Modal>
      <Modal open={preview} wide onClose={() => setPreview(false)} title="Recipients of this bid" icon={Eye} tone={BLUES.royal} text={<span data-no-translate>{client.name}</span>} footer={<><Button variant="soft" icon={<ClipboardCopy className="size-4" />} onClick={async () => { try { await navigator.clipboard.writeText(RECIPIENT_LINES.filter((l) => value[l].length).map((l) => `${LINE_NAMES[l]}: ${value[l].map((e) => (e.name ? `${e.name} <${e.email}>` : e.email)).join(", ")}`).join("\n")); toast({ tone: "ok", text: "Copied" }); } catch { toast({ tone: "bad", text: "Copying was not possible" }); } }}>Copy</Button><Button onClick={() => setPreview(false)}>Done</Button></>}>
        <div className="overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>Line</th><th>Name</th><th>E-mail</th><th>Phone</th><th>Source</th></tr></thead><tbody>{RECIPIENT_LINES.flatMap((l) => value[l].map((e, n) => <tr key={e.email}><td><b data-no-translate>{LINE_NAMES[l]}</b>{l === "to" && n === 0 && <Star aria-label="Main recipient" className="ms-1 inline size-3.5 fill-amber-500 text-amber-500" />}</td><td data-no-translate><b>{e.name ?? "–"}</b><div className="text-xs muted">{[e.designation, e.department].filter(Boolean).join(" · ")}</div></td><td className="break-all" data-no-translate>{e.email}</td><td className="whitespace-nowrap" data-no-translate><bdi dir="ltr">{e.phone ?? "–"}</bdi></td><td>{e.source === "DIRECTORY" ? <Badge tone="accent">Contact directory</Badge> : e.source === "BID_ONLY" ? <Badge tone="info">This bid only</Badge> : <Badge>Typed address</Badge>}{warn(e) && <div className="mt-1 text-xs text-(--warn)">{warn(e)}</div>}</td></tr>))}</tbody></table></div>
        {hiddenBcc > 0 && <p className="mt-3 text-xs muted"><span>{hiddenBcc}</span> <span>hidden. Only people who work on the bid see them.</span></p>}
      </Modal>
    </section>
  );
}

/** A person for one bid, as it is kept with the bid. */
export const guest = (b: PersonBody): BidRecipientEntry => ({ email: mailKey(b.email), name: b.name, designation: b.designation, department: b.department, phone: b.phone, notes: b.notes, category: b.category, source: "BID_ONLY", contactId: null });
