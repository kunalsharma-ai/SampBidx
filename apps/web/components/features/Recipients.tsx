"use client";
import { useEffect, useId, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { typedAddresses } from "@sampbidx/core";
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
/** The same from plain addresses. Somebody on two lines stays on To. */
export const linesToRoles = (r: { to: string[]; cc: string[]; bcc?: string[] }): Roles => Object.fromEntries([...(r.bcc ?? []).map((e) => [e, "bcc"] as const), ...r.cc.map((e) => [e, "cc"] as const), ...r.to.map((e) => [e, "to"] as const)]);
/** An address that is written but not yet in the list. `line` null: To while nobody is there, otherwise CC. */
export type Typed = { text: string; line: Role | null };
export const NOTHING_TYPED: Typed = { text: "", line: null };
const lineOf = (r: Roles, t: Typed): Role => t.line ?? (inLine(r, "to").length ? "cc" : "to");
/** The list together with the address that is being written, so that nobody has to press "+" before sending. */
export const withTyped = (r: Roles, t: Typed): Roles => { const { ok } = typedAddresses(t.text); return ok.length ? { ...r, ...Object.fromEntries(ok.map((x) => [x, lineOf(r, t)])) } : r; };

/** Every contact of the client with a choice of To, CC or BCC. Pressing the chosen one again takes the person off. A typed address joins the list with Enter, "+" or on leaving the field. */
export function Recipients({ contacts, withoutEmail, value, onChange, typed, onTyped }: { contacts: MailContact[]; withoutEmail: string[]; value: Roles; onChange: (v: Roles) => void; typed: Typed; onTyped: (v: Typed) => void }) {
  const [asked, setAsked] = useState(false); const line = lineOf(value, typed); const { bad } = typedAddresses(typed.text); const wrong = asked && bad.length > 0; const field = useId();
  const people = contacts.filter((c, i) => contacts.findIndex((x) => x.email.toLowerCase() === c.email.toLowerCase()) === i);
  const others = Object.keys(value).filter((e) => !people.some((c) => c.email.toLowerCase() === e));
  const set = (e: string, r: Role | null) => { const n = { ...value }; if (r) n[e] = r; else delete n[e]; onChange(n); };
  // What is not an address stays in the field, with the reason below it.
  const add = () => { const next = withTyped(value, typed); if (next !== value) onChange(next); onTyped(bad.length ? { ...typed, text: bad.join(", ") } : NOTHING_TYPED); setAsked(bad.length > 0); };
  // Leaving the field adds the address a moment later: the list grows, and a button that is being pressed must not move away.
  const latest = useRef(add); const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => { latest.current = add; }); useEffect(() => () => clearTimeout(leaving.current), []);
  const lines = (e: string, name: string, now?: Role) => <div role="group" aria-label={name} className="flex shrink-0 overflow-hidden rounded-lg border">{LINES.map(([k, l]) => <button key={k} type="button" aria-pressed={now === k} data-no-translate onClick={() => set(e, now === k ? null : k)} className={cx("px-2 py-1 text-[0.7rem] font-bold not-first:border-s", now === k ? "bg-(--accent) text-(--accent-ink)" : "muted hover:bg-(--surface-2)")}>{l}</button>)}</div>;
  return (
    <div><div className="mb-1.5 text-[0.8rem] font-semibold">Who gets the e-mail</div>
      <ul className="scroll-thin max-h-80 divide-y overflow-y-auto rounded-xl border">
        {people.map((c) => { const e = c.email.toLowerCase(); return <li key={e} className={cx("flex items-center gap-2 px-3 py-2", value[e] && "bg-(--accent)/5")}><div className="min-w-0 flex-1 text-sm"><div className="truncate font-semibold" data-no-translate title={c.name}>{c.name}</div><div className="truncate text-xs muted" data-no-translate title={c.email}>{c.email}</div>{c.designation && <div className="truncate text-xs muted" data-no-translate>{c.designation}</div>}{c.status === "INACTIVE" && <div className="text-xs text-(--warn)">Inactive</div>}</div>{lines(e, c.name, value[e])}</li>; })}
        {others.map((e) => <li key={e} className="flex items-center gap-2 bg-(--accent)/5 px-3 py-2"><div className="min-w-0 flex-1 text-sm"><div className="truncate font-semibold" data-no-translate title={e}>{e}</div><div className="text-xs text-(--warn)">Not a contact of this client</div></div>{lines(e, e, value[e])}<button type="button" aria-label="Remove" className="muted hover:text-(--bad)" onClick={() => set(e, null)}><X className="size-4" /></button></li>)}
        {withoutEmail.map((n, i) => <li key={`${n}${i}`} className="px-3 py-2 text-sm opacity-60"><div className="truncate font-semibold" data-no-translate>{n}</div><div className="text-xs">No e-mail address saved</div></li>)}
        {!people.length && !others.length && !withoutEmail.length && <li className="px-3 py-2 text-sm muted">No saved contacts. Type an e-mail address and press Enter to add it.</li>}
      </ul>
      <div className="mt-2 flex gap-1.5" onFocus={() => clearTimeout(leaving.current)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget) && typed.text.trim()) leaving.current = setTimeout(() => latest.current(), 250); }}>
        <Input type="text" inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck={false} aria-label="Another address" aria-invalid={wrong || undefined} aria-describedby={wrong ? field : undefined} placeholder="Another address" value={typed.text} onChange={(e) => { setAsked(false); onTyped({ ...typed, text: e.target.value }); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (typed.text.trim()) add(); } }} />
        <select aria-label="Line for the other address" className="inp w-20! shrink-0 px-2!" value={line} onChange={(e) => onTyped({ ...typed, line: e.target.value as Role })}>{LINES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <Button type="button" variant="soft" className="shrink-0 px-3!" aria-label="Add address" disabled={!typed.text.trim()} icon={<Plus className="size-4" />} onClick={add} /></div>
      {wrong && <p id={field} role="alert" className="mt-1.5 text-xs font-semibold break-words text-(--bad)"><span>Not a valid e-mail address:</span> <span data-no-translate>{bad.join(", ")}</span></p>}
    </div>
  );
}
