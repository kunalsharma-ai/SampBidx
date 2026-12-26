"use client";
import { useEffect, useState } from "react";
import { Mail, Phone, Search, Users } from "lucide-react";
import { CONTACT_CATEGORIES } from "@sampbidx/core";
import { Badge, Empty, Input, Skeleton, errorText } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { cx } from "@/lib/format";
import { CompanyMark } from "../logos/Mark";
import { Pager } from "../ops/bits";
import { PartnerLink } from "../partners/look";
import { CategoryBadge } from "../contacts/look";
import type { ContactCategory } from "@sampbidx/core";

interface Row { id: string; name: string; designation: string | null; department: string | null; email: string | null; phone: string | null; category: ContactCategory; active: boolean; company: { id: string; name: string; code: string; logoUrl: string | null } }
/** Every person at every client, found by name, e-mail, phone or company. */
export function AllContacts() {
  const [text, setText] = useState(""); const [q, setQ] = useState(""); const [cat, setCat] = useState(""); const [page, setPage] = useState(1); useEffect(() => { const t = setTimeout(() => { setQ(text.trim()); setPage(1); }, 250); return () => clearTimeout(t); }, [text]);
  const { data: d, error } = useApi<{ total: number; page: number; pageSize: number; items: Row[] }>(`/partner360/clients/people?${new URLSearchParams({ ...(q ? { q } : {}), ...(cat ? { category: cat } : {}), page: String(page) })}`, { keepPreviousData: true }); if (error && !d) return <Empty title="Not available for you" text={errorText(error)} />; if (!d) return <Skeleton className="h-96" />;
  return <section className="desk-panel p-5"><div className="mb-4 flex flex-wrap items-center gap-2"><div className="relative me-auto min-w-64"><Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><Input aria-label="Search contacts" className="ps-9!" placeholder="Name, e-mail, phone or company" value={text} onChange={(e) => setText(e.target.value)} /></div>{CONTACT_CATEGORIES.map((c) => <button key={c.key} type="button" aria-pressed={cat === c.key} onClick={() => { setCat(cat === c.key ? "" : c.key); setPage(1); }} className={cx("rounded-full border px-3 py-1 text-xs font-bold", cat === c.key && "border-transparent bg-(--d1) text-(--surface-solid)")}>{c.many}</button>)}</div>
    {!d.items.length ? <Empty icon={<Users className="size-7" />} title={q || cat ? "Nobody found" : "No contacts yet"} /> : <div className="scroll-thin overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>Person</th><th>Client</th><th>Role</th><th>E-mail</th><th>Phone</th></tr></thead><tbody>{d.items.map((p) => <tr key={p.id} className={cx(!p.active && "opacity-60")}><td className="min-w-44"><PartnerLink side="clients" id={`${p.company.id}?tab=contacts`} className="font-bold">{p.name}</PartnerLink><span className="block text-xs muted" data-no-translate>{[p.designation, p.department].filter(Boolean).join(", ")}</span></td><td className="min-w-48"><PartnerLink side="clients" id={p.company.id} className="inline-flex items-center gap-2.5"><CompanyMark id={p.company.id} name={p.company.name} logo={p.company.logoUrl} className="size-7 text-[0.6rem]" />{p.company.name}</PartnerLink></td><td><CategoryBadge category={p.category} />{!p.active && <Badge>Inactive</Badge>}</td><td>{p.email && <a href={`mailto:${p.email}`} className="inline-flex items-center gap-1.5 hover:underline" data-no-translate><Mail className="size-3.5 muted" />{p.email}</a>}</td><td className="whitespace-nowrap">{p.phone && <a href={`tel:${p.phone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1.5 hover:underline" data-no-translate><Phone className="size-3.5 muted" />{p.phone}</a>}</td></tr>)}</tbody></table></div>}
    {d.total > d.pageSize && <div className="mt-4"><Pager page={d.page} pageSize={d.pageSize} total={d.total} onPage={setPage} /></div>}</section>;
}
