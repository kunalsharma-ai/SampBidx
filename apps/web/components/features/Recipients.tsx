"use client";
import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Button, Input } from "@/components/ui";
import { cx } from "@/lib/format";

export type Role = "to" | "cc" | "bcc";
/** Who gets the e-mail, and how: address in small letters and its line. */
export type Roles = Record<string, Role>;
export type MailContact = { name: string; email: string; designation?: string | null; defaultTo: boolean; defaultCc: boolean; status?: string };
const LINES: [Role, string][] = [["to", "To"], ["cc", "CC"], ["bcc", "BCC"]];
export const inLine = (r: Roles, x: Role) => Object.keys(r).filter((e) => r[e] === x);
/** The people chosen for this bid, in the order they were chosen. */
export const savedRoles = (r: { to: { email: string }[]; cc: { email: string }[]; bcc: { email: string }[] }): Roles => Object.fromEntries(LINES.flatMap(([l]) => r[l].map((x) => [x.email, l])));
/** The person on the bid gets it, otherwise the main contacts; people marked for copies are in CC. */
export function startRoles(contacts: MailContact[], person?: string | null): Roles {
  const r: Roles = {}; for (const c of contacts) if (c.defaultCc && c.status !== "INACTIVE") r[c.email.toLowerCase()] = "cc";
  if (person) r[person.toLowerCase()] = "to"; else for (const c of contacts) if (c.defaultTo && c.status !== "INACTIVE") r[c.email.toLowerCase()] = "to";
  return r;
}

/** Every contact of the client with a choice of To, CC or BCC. Pressing the chosen one again takes the person off. */
export function Recipients({ contacts, withoutEmail, value, onChange }: { contacts: MailContact[]; withoutEmail: string[]; value: Roles; onChange: (v: Roles) => void }) {
  const [text, setText] = useState(""); const [line, setLine] = useState<Role>("cc");
  const people = contacts.filter((c, i) => contacts.findIndex((x) => x.email.toLowerCase() === c.email.toLowerCase()) === i);
  const others = Object.keys(value).filter((e) => !people.some((c) => c.email.toLowerCase() === e));
  const set = (e: string, r: Role | null) => { const n = { ...value }; if (r) n[e] = r; else delete n[e]; onChange(n); };
  const add = () => { const list = text.toLowerCase().split(/[,;\s]+/).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)); if (!list.length) return; onChange({ ...value, ...Object.fromEntries(list.map((x) => [x, line])) }); setText(""); };
  const lines = (e: string, name: string, now?: Role) => <div role="group" aria-label={name} className="flex shrink-0 overflow-hidden rounded-lg border">{LINES.map(([k, l]) => <button key={k} type="button" aria-pressed={now === k} data-no-translate onClick={() => set(e, now === k ? null : k)} className={cx("px-2 py-1 text-[0.7rem] font-bold not-first:border-s", now === k ? "bg-(--accent) text-(--accent-ink)" : "muted hover:bg-(--surface-2)")}>{l}</button>)}</div>;
  return (
    <div><div className="mb-1.5 text-[0.8rem] font-semibold">Who gets the e-mail</div>
      <ul className="scroll-thin max-h-80 divide-y overflow-y-auto rounded-xl border">
        {people.map((c) => { const e = c.email.toLowerCase(); return <li key={e} className={cx("flex items-center gap-2 px-3 py-2", value[e] && "bg-(--accent)/5")}><div className="min-w-0 flex-1 text-sm"><div className="truncate font-semibold" data-no-translate title={c.name}>{c.name}</div><div className="truncate text-xs muted" data-no-translate title={c.email}>{c.email}</div>{c.designation && <div className="truncate text-xs muted" data-no-translate>{c.designation}</div>}{c.status === "INACTIVE" && <div className="text-xs text-(--warn)">Inactive</div>}</div>{lines(e, c.name, value[e])}</li>; })}
        {others.map((e) => <li key={e} className="flex items-center gap-2 bg-(--accent)/5 px-3 py-2"><div className="min-w-0 flex-1 text-sm"><div className="truncate font-semibold" data-no-translate title={e}>{e}</div><div className="text-xs text-(--warn)">Not a contact of this client</div></div>{lines(e, e, value[e])}<button type="button" aria-label="Remove" className="muted hover:text-(--bad)" onClick={() => set(e, null)}><X className="size-4" /></button></li>)}
        {withoutEmail.map((n, i) => <li key={`${n}${i}`} className="px-3 py-2 text-sm opacity-60"><div className="truncate font-semibold" data-no-translate>{n}</div><div className="text-xs">No e-mail address saved</div></li>)}
        {!people.length && !others.length && !withoutEmail.length && <li className="px-3 py-2 text-sm muted">This client has no contacts yet.</li>}
      </ul>
      <div className="mt-2 flex gap-1.5"><Input type="email" multiple aria-label="Another address" placeholder="Another address" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
        <select aria-label="Line for the other address" className="inp w-20! shrink-0 px-2!" value={line} onChange={(e) => setLine(e.target.value as Role)}>{LINES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <Button type="button" variant="soft" className="shrink-0 px-3!" aria-label="Add address" disabled={!text.trim()} icon={<Plus className="size-4" />} onClick={add} /></div>
    </div>
  );
}
