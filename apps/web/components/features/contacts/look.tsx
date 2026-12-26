"use client";
import { BadgeCheck, Copy, Star, UserRound, type LucideIcon } from "lucide-react";
import { CONTACT_CATEGORIES, type ContactCategory } from "@sampbidx/core";
import { cx } from "@/lib/format";
import { tint } from "../clients/bits";

/** Royal blue, electric blue, navy, violet and cyan: the colours of everything about people at a client. */
export const BLUES = { navy: "#0b1f4d", royal: "#2f55d4", electric: "#0a6cff", violet: "#7c3aed", cyan: "#0891b2" };
export const HEAD = `linear-gradient(120deg, ${BLUES.navy}, ${BLUES.royal} 55%, ${BLUES.violet})`;
export const CATEGORY_ICON: Record<ContactCategory, LucideIcon> = { PRIMARY: Star, CONTACT: UserRound, CC: Copy, REPRESENTATIVE: BadgeCheck };
export const categoryOf = (k?: string | null) => CONTACT_CATEGORIES.find((c) => c.key === k) ?? CONTACT_CATEGORIES[1];

export function CategoryBadge({ category, main, className }: { category?: string | null; main?: boolean; className?: string }) {
  const c = categoryOf(category), Icon = CATEGORY_ICON[c.key];
  return <span style={tint(c.tone)} className={cx("pick-tile inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[0.7rem] font-bold", className)}><Icon aria-hidden className={cx("size-3 shrink-0", main && "fill-current")} /><span>{main ? "Default primary contact" : c.label}</span></span>;
}

/** Choice of the kind of contact, as cards. `locked` kinds need the right to manage primary and CC contacts. */
export function CategoryPick({ value, onChange, locked }: { value: ContactCategory; onChange: (v: ContactCategory) => void; locked?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Contact category" className="grid grid-cols-2 gap-2 lg:grid-cols-4">{CONTACT_CATEGORIES.map((c) => { const on = value === c.key, Icon = CATEGORY_ICON[c.key], off = locked && !on && (c.key === "PRIMARY" || c.key === "CC"); return (
      <button key={c.key} type="button" role="radio" aria-checked={on} disabled={off} title={off ? "You may not choose primary and CC contacts" : undefined} style={tint(c.tone)} onClick={() => onChange(c.key)} className={cx("rounded-2xl border-2 p-3 text-start transition hover:-translate-y-0.5 disabled:pointer-events-none disabled:opacity-45", on ? "border-(--pick)! bg-[color-mix(in_oklab,var(--pick)_10%,transparent)] shadow-md" : "bg-(--surface-solid)")}>
        <span className={cx("mb-1.5 grid size-8 place-items-center rounded-xl", on ? "pick-solid" : "pick-tile")}><Icon className="size-4" /></span><b className="block text-sm leading-tight">{c.label}</b><span className="text-xs muted">{c.text}</span></button>); })}</div>
  );
}
