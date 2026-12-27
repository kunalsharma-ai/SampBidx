"use client";
import { useState } from "react";
import Link from "next/link";
import { Check, Images, RefreshCw } from "lucide-react";
import { LOGO_STATES, type LogoState } from "@sampbidx/core";
import { Badge, Button, Input, Modal, Skeleton, errorText, useToast } from "@/components/ui";
import { canDo, useApi, useMe } from "@/lib/hooks";
import { post } from "@/lib/api";
import { cx } from "@/lib/format";
import { APP } from "@/lib/routing";
import { CompanyMark, refreshLogos } from "./Mark";
import { hostOf } from "./LogoStatus";

interface Item { id: string; code: string; name: string; logoUrl: string | null; website: string | null; state: LogoState; site: string | null; note: string | null }
interface Data { total: number; withLogo: number; counts: Record<LogoState, number>; canEdit: boolean; page: number; pageSize: number; matches: number; items: Item[] }
const ORDER: LogoState[] = ["SUGGESTED", "NO_SITE", "FAILED", "NOT_FOUND", "WAITING", "REMOVED"];

/** "Logos": how many companies have one, and what to do about the others. */
export function LogosButton({ side, onChanged }: { side: "clients" | "vendors"; onChanged?: () => void }) {
  const [open, setOpen] = useState(false);
  return <><Button variant="outline" icon={<Images className="size-4" />} onClick={() => setOpen(true)}>Logos</Button>{open && <LogosDialog side={side} onClose={() => { setOpen(false); refreshLogos(); onChanged?.(); }} />}</>;
}
function LogosDialog({ side, onClose }: { side: "clients" | "vendors"; onClose: () => void }) {
  const { data: me } = useMe(); const [state, setState] = useState<LogoState | "">(""); const [page, setPage] = useState(1); const toast = useToast(); const [busy, setBusy] = useState("");
  const { data: d, mutate } = useApi<Data>(`/logos/${side}?page=${page}${state ? `&state=${state}` : ""}`, { refreshInterval: (x) => (x?.counts.WAITING ? 3000 : 0) }); const edit = !!d?.canEdit && canDo(me, side, "edit"); const pages = d ? Math.max(1, Math.ceil(d.matches / d.pageSize)) : 1;
  const act = async (key: string, fn: () => Promise<string>) => { setBusy(key); try { const text = await fn(); await mutate(); toast({ tone: "ok", text }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(""); };
  const pick = (s: LogoState | "") => { setState(s); setPage(1); }; const share = d?.total ? Math.round((d.withLogo / d.total) * 100) : 0;
  return (
    <Modal open wide onClose={onClose} icon={Images} title="Company logos" text="Logos are read from each company's own website. Nothing has to be uploaded." footer={<>{edit && <Button variant="soft" loading={busy === "all"} icon={<RefreshCw className="size-4" />} onClick={() => act("all", async () => { await post(`/logos/${side}/fetch`, {}); return "The websites are being read again"; })}>Fetch missing logos</Button>}<Button onClick={onClose}>Close</Button></>}>
      {!d ? <Skeleton className="h-60" /> : <div className="space-y-4">
        <div><div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2 text-sm"><span><b className="text-xl tabular-nums">{d.withLogo}</b> <span className="muted">of</span> <b className="tabular-nums">{d.total}</b> <span className="muted">companies have a logo</span></span>{!!d.counts.WAITING && <Badge tone="info"><RefreshCw className="size-3 animate-spin" /><b className="tabular-nums">{d.counts.WAITING}</b> <span>being looked for</span></Badge>}</div>
          <div role="progressbar" aria-label="Companies with a logo" aria-valuenow={share} aria-valuemin={0} aria-valuemax={100} className="h-2.5 overflow-hidden rounded-full bg-(--surface-2)"><span className="block h-full rounded-full bg-[linear-gradient(90deg,var(--accent),var(--accent-2))] transition-[width] duration-700" style={{ width: `${share}%` }} /></div></div>
        <div className="flex flex-wrap gap-2">{(["", ...ORDER.filter((s) => d.counts[s] || s === state)] as (LogoState | "")[]).map((s) => <button key={s} type="button" aria-pressed={state === s} onClick={() => pick(s)} className={cx("inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[0.8rem] font-semibold", state === s ? "border-transparent bg-(--accent) text-(--accent-ink)" : "bg-(--surface-solid)")}><span>{s ? LOGO_STATES[s].label : "All without a logo"}</span><span className="tabular-nums opacity-75">{s ? d.counts[s] : d.total - d.withLogo}</span></button>)}</div>
        {!d.items.length ? <p className="rounded-2xl border p-6 text-center text-sm muted">{state ? "Nothing here." : "Every company has its logo."}</p> : <ul className="divide-y rounded-2xl border">{d.items.map((x) => <Line key={`${x.id}${x.state}`} x={x} side={side} edit={edit} busy={busy} act={act} />)}</ul>}
        {pages > 1 && <div className="flex items-center justify-center gap-3 text-sm"><Button size="sm" variant="soft" disabled={page <= 1} onClick={() => setPage(page - 1)}>Back</Button><span className="tabular-nums">{page} / {pages}</span><Button size="sm" variant="soft" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button></div>}
      </div>}
    </Modal>
  );
}
function Line({ x, side, edit, busy, act }: { x: Item; side: "clients" | "vendors"; edit: boolean; busy: string; act: (key: string, fn: () => Promise<string>) => Promise<void> }) {
  const [site, setSite] = useState(x.state === "SUGGESTED" ? x.site ?? "" : x.website ?? ""); const s = LOGO_STATES[x.state]; const send = (website: string | null, text: string) => act(x.id, async () => { await post(`/companies/${x.id}/logo/site`, { website }); return text; });
  return <li className="flex flex-wrap items-center gap-3 px-4 py-3"><CompanyMark id={x.id} name={x.name} logo={x.logoUrl} className="size-9 text-xs" />
    <div className="min-w-44 flex-1"><Link href={side === "clients" ? `${APP}/clients/${x.id}` : `${APP}/vendors/${x.id}`} className="block break-words font-bold hover:underline" data-no-translate>{x.name}</Link><div className="text-xs muted"><span>{s.label}</span>{x.note && x.state === "FAILED" && <>: <span>{x.note}</span></>}{x.site && x.state !== "SUGGESTED" && <> · <span data-no-translate>{hostOf(x.site)}</span></>}</div></div>
    {edit && x.state === "SUGGESTED" && <div className="flex flex-wrap items-center gap-2"><a href={x.site!} target="_blank" rel="noreferrer noopener" className="text-sm font-semibold text-(--accent) hover:underline" data-no-translate>{hostOf(x.site)}</a><Button size="sm" loading={busy === x.id} icon={<Check className="size-3.5" />} onClick={() => send(x.site, "Website saved. The logo follows.")}>Yes, this is their website</Button><Button size="sm" variant="ghost" onClick={() => send(null, "Not used")}>No</Button></div>}
    {edit && ["NO_SITE", "FAILED", "NOT_FOUND"].includes(x.state) && <form className="flex w-full gap-2 sm:w-auto" onSubmit={(e) => { e.preventDefault(); if (site.trim()) void send(site.trim(), "Website saved. The logo follows."); }}><Input aria-label={`Website of ${x.name}`} inputMode="url" placeholder="example.com" value={site} onChange={(e) => setSite(e.target.value)} className="min-w-0 flex-1 sm:w-48" /><Button size="sm" type="submit" variant="soft" disabled={site.trim().length < 4} loading={busy === x.id}>Save website</Button></form>}
    {edit && x.state === "REMOVED" && <Button size="sm" variant="soft" loading={busy === x.id} icon={<RefreshCw className="size-3.5" />} onClick={() => act(x.id, async () => { await post(`/companies/${x.id}/logo/fetch`, {}); return "The website is being read"; })}>Fetch from the website</Button>}
  </li>;
}
