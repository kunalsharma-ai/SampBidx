"use client";
import { ExtraInputs, useExtraFields } from "../ExtraFields";
import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, BookUser, FileText, IdCard, Mail, UserRoundPlus } from "lucide-react";
import { contactWithMail, mailKey, type ContactCategory, type RecipientLine } from "@sampbidx/core";
import { Button, Field, FormSection, Input, Modal, Textarea, errorText, useToast } from "@/components/ui";
import { cx } from "@/lib/format";
import { MasterOne } from "../MasterPick";
import { PhoneInput } from "../PhoneInput";
import { BLUES, CategoryPick } from "./look";

const TEXTS = ["name", "designation", "department", "email", "altEmail", "phone", "altPhone", "whatsapp", "location", "notes"] as const;
export type PersonBody = Record<(typeof TEXTS)[number], string | null> & { name: string; category: ContactCategory };
export type Existing = { id: string; name: string; email: string | null; altEmail?: string | null; status?: string };
type Start = Partial<Record<(typeof TEXTS)[number], string | null>> & { category?: ContactCategory };
export const LINE_NAMES: Record<RecipientLine, string> = { to: "To", cc: "CC", bcc: "BCC" };
export const isMail = (v: string) => /^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/.test(v.trim());

/**
 * One form for a person at a client: the directory, "+ Add New Client Contact" on the bid form, and changes.
 * With `onBidOnly` the person can also be used for one bid without entering the directory.
 */
export function ContactDialog({ title, client, start, people, edit, mayManage, maySave = true, line: line0, onClose, onSave, onBidOnly, onExisting }: {
  title?: string; client: { name: string; country?: string | null; industry?: string | null }; start?: Start; people: Existing[]; /** The person being changed */ edit?: string; mayManage: boolean; maySave?: boolean;
  /** Set on the bid form: the line of the e-mail the person goes to */ line?: RecipientLine;
  onClose: () => void; onSave: (b: PersonBody, line?: RecipientLine) => Promise<void>; onBidOnly?: (b: PersonBody, line?: RecipientLine) => void; onExisting?: (p: Existing, line?: RecipientLine) => void;
}) {
  const extra = useExtraFields("contact", edit); const toast = useToast(); const [f, setF] = useState(() => ({ ...(Object.fromEntries(TEXTS.map((k) => [k, start?.[k] ?? ""])) as Record<(typeof TEXTS)[number], string>), category: start?.category ?? ("CONTACT" as ContactCategory) }));
  const [line, setLine] = useState(line0); const [busy, setBusy] = useState(false); const [tried, setTried] = useState(false); const [found, setFound] = useState<Existing | null>(null); const bid = !!onBidOnly;
  const put = (p: Partial<typeof f>) => { setFound(null); setF((x) => ({ ...x, ...p })); };
  const twin = found ?? contactWithMail(people, [isMail(f.email) ? f.email : null, isMail(f.altEmail) ? f.altEmail : null], edit) ?? null;
  const wrong = { name: !f.name.trim() ? "Enter the name" : undefined, email: f.email.trim() && !isMail(f.email) ? "Enter a valid e-mail" : bid && !f.email.trim() ? "Needed to write to this person" : undefined, altEmail: f.altEmail.trim() && !isMail(f.altEmail) ? "Enter a valid e-mail" : f.altEmail.trim() && mailKey(f.altEmail) === mailKey(f.email) ? "The same as the official e-mail" : undefined };
  const bad = !!(wrong.name || wrong.email || wrong.altEmail);
  const body = (): PersonBody => ({ ...(Object.fromEntries(TEXTS.map((k) => [k, f[k].trim() || null])) as Omit<PersonBody, "name" | "category">), name: f.name.trim(), category: f.category }) as PersonBody;
  const check = () => { setTried(true); return !bad && !twin; };
  const save = async () => {
    if (!check()) return; setBusy(true);
    try { await onSave({ ...body(), ...extra.body }, line); } catch (e) { const x = (e as { body?: { existing?: Existing } }).body?.existing; if (x) setFound(x); else toast({ tone: "bad", text: errorText(e) }); setBusy(false); }
  };
  const err = (k: keyof typeof wrong) => (tried ? wrong[k] : undefined);
  const text = (k: "location", label: string) => <Field label={label}><Input value={f[k]} maxLength={200} onChange={(e) => put({ [k]: e.target.value })} /></Field>;
  const phone = (k: "phone" | "altPhone" | "whatsapp", label: string) => <Field label={label}><PhoneInput country={client.country} value={f[k]} onChange={(v) => put({ [k]: v })} /></Field>;
  return (
    <Modal open wide onClose={onClose} icon={UserRoundPlus} tone={BLUES.royal} title={title ?? (edit ? "Edit contact" : "Add New Client Contact")} text={<span data-no-translate>{client.name}</span>} footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      {bid && <Button variant="outline" icon={<FileText className="size-4" />} disabled={!!twin} onClick={() => check() && onBidOnly(body(), line)}>Use for This Bid Only</Button>}
      {maySave && <Button icon={<BookUser className="size-4" />} loading={busy} disabled={!!twin} onClick={() => void save()}>{edit ? "Save changes" : "Save to Client Contact Directory"}</Button>}</>}>
      <AnimatePresence>{twin && <motion.div role="alert" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden"><div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-(--warn)! bg-[color-mix(in_oklab,var(--warn)_10%,transparent)] p-4 text-sm">
        <AlertTriangle className="size-5 shrink-0 text-(--warn)" /><div className="min-w-0 flex-1"><b>This address is already in the contact directory</b><p className="break-words"><span data-no-translate>{twin.name} · {twin.email}</span>{twin.status === "INACTIVE" && <span> (inactive)</span>}</p></div>{onExisting && <Button size="sm" onClick={() => onExisting(twin, line)}>Use this contact</Button>}</div></motion.div>}</AnimatePresence>
      <div className="space-y-4">
        {line && <div><div className="mb-1.5 text-[0.8rem] font-semibold">Add to</div><div role="radiogroup" aria-label="Add to" className="inline-flex overflow-hidden rounded-xl border">{(["to", "cc", "bcc"] as const).map((l) => <button key={l} type="button" role="radio" aria-checked={line === l} data-no-translate onClick={() => setLine(l)} className={cx("min-w-16 px-4 py-2 text-sm font-bold transition not-first:border-s", line === l ? "bg-[#2f55d4] text-white" : "muted hover:bg-(--surface-2)")}>{LINE_NAMES[l]}</button>)}</div></div>}
        <FormSection title="Who is it?" icon={IdCard} tone="people">
          <Field required label="Full name" error={err("name")}><Input autoFocus value={f.name} maxLength={120} onChange={(e) => put({ name: e.target.value })} /></Field>
          <Field label="Department"><MasterOne list="departments" label="Department" industry={client.industry ?? ""} value={f.department} onChange={(v) => put({ department: v, ...(v !== f.department && { designation: "" }) })} /></Field>
          <Field label="Designation"><MasterOne list="designations" label="Designation" department={f.department} value={f.designation} onChange={(v) => put({ designation: v })} /></Field>
        </FormSection>
        <FormSection title="How do you reach them?" text="Every address can be used once per client." icon={Mail} tone="company">
          <Field required={bid} label="Official e-mail" error={err("email")}><Input type="email" value={f.email} maxLength={200} onChange={(e) => put({ email: e.target.value })} /></Field>
          {phone("phone", "Contact number")}
          <Field label="Alternative e-mail" error={err("altEmail")}><Input type="email" value={f.altEmail} maxLength={200} onChange={(e) => put({ altEmail: e.target.value })} /></Field>
          {phone("altPhone", "Alternative phone")}{phone("whatsapp", "WhatsApp")}{text("location", "Location")}
        </FormSection>
        <div><div className="mb-1.5 text-[0.8rem] font-semibold">Contact category</div><CategoryPick value={f.category} onChange={(category) => put({ category })} locked={!mayManage} /></div>
        <Field label="Notes" hint="Only for your team."><Textarea className="min-h-20" value={f.notes} maxLength={2000} onChange={(e) => put({ notes: e.target.value })} /></Field>
        {extra.fields.length > 0 && <div className="grid gap-4 sm:grid-cols-2"><ExtraInputs x={extra} /></div>}
        {bid && <p className="rounded-xl bg-(--surface-2) px-4 py-3 text-xs muted">“Save to Client Contact Directory” keeps the person for every future bid. “Use for This Bid Only” adds them to this bid and leaves the directory as it is.</p>}
      </div>
    </Modal>
  );
}
