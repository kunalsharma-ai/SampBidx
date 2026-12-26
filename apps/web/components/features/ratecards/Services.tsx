"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Download, Upload } from "lucide-react";
import { catalogueRateKey, formatByKey, knownFormat, RESEARCH, servicesFor, listColumns, serviceKey, type BidPart, type RateLine } from "@sampbidx/core";
import { Badge, Button, Modal } from "@/components/ui";
import { put } from "@/lib/api";
import { useAct } from "../ops/bits";
import { useMaster } from "../MasterPick";
import { EntryIcon, toneOf, useCatalogue } from "../catalogue/look";
import { FileReaderBox, keepOriginal, Summary, type Parsed } from "./Segments";

export type Service = { key: string; name: string; part: BidPart; /** Industry and product of a service from the catalogue */ industry?: string; industryKey?: string; product?: string };
/** Every service a card can be for, with the key the card is found by: the services and methodologies of market research, and those of every other industry this organisation has. */
export function useServiceList(): Service[] {
  const m = useMaster(); const cat = useCatalogue().data?.entries;
  const others = useMemo(() => (cat ?? []).filter((e) => e.kind === "INDUSTRY" && e.key !== RESEARCH).flatMap((i): Service[] => {
    const products = cat!.filter((e) => e.kind === "PRODUCT" && e.industryKeys.includes(i.key)); const of = { part: "other" as const, industry: i.name, industryKey: i.key };
    return servicesFor(cat!, i.key, products.map((p) => p.key)).flatMap((s) => [{ key: catalogueRateKey(s.key), name: s.name, ...of }, ...products.filter((p) => !s.productKeys.length || s.productKeys.includes(p.key)).map((p) => ({ key: catalogueRateKey(s.key, p.key), name: `${p.name}: ${s.name}`, product: p.key, ...of }))]);
  }), [cat]); const by = new Map<string, Service>();
  for (const name of [...m.values("methodologies"), ...m.values("products").filter((x) => knownFormat(x))]) { const key = serviceKey(name)!; const x = formatByKey(key); if (!by.has(key)) by.set(key, { key, name: x?.name ?? name, part: x ? x.parts[x.parts.length - 1] === "other" && x.parts.length > 1 ? "other" : x.parts[0] : "other" }); }
  // A service can stand in several industries; its card is the same.
  for (const s of others) if (!by.has(s.key)) by.set(s.key, s); return [...by.values()];
}
export const serviceOptions = (l: Service[]) => l.map((x) => ({ value: x.key, label: x.name, group: x.industry ?? "Market Research" }));
/** Services sold per complete share the segment-wise card; the others have a price list. */
export const isSurveyService = (key: string | null | undefined) => !key || !!formatByKey(key)?.card;
export const templateUrl = (s: { key: string; name: string }) => `/api/rate-cards/template.xlsx?service=${encodeURIComponent(s.key)}&name=${encodeURIComponent(s.name)}`;

type CardRow = { id: string; name: string; service: string | null; status: string; version: number; versionsCount: number };
const GROUPS: [BidPart, string][] = [["quantitative", "Surveys"], ["qualitative", "Qualitative"], ["other", "Recruitment and services"]];
export function ServicePanel({ cards, base, canEdit, onUpload }: { cards: CardRow[]; base: string; canEdit: boolean; onUpload: (s: Service | null) => void }) {
  const list = useServiceList(); const cat = useCatalogue().data?.entries ?? []; const industries = cat.filter((e) => e.kind === "INDUSTRY"); const [chosen, setChosen] = useState(""); const [product, setProduct] = useState(""); const now = industries.find((e) => e.key === chosen) ?? industries.find((e) => e.key === RESEARCH) ?? industries[0];
  const products = cat.filter((e) => e.kind === "PRODUCT" && now && e.industryKeys.includes(now.key)); const general = cards.filter((c) => !c.service);
  const tile = (s: Service | null) => {
    const mine = cards.filter((c) => c.service === (s?.key ?? null)); const used = mine.some((c) => c.status === "APPROVED" || (c.status !== "EXPIRED" && c.versionsCount > 0));
    return (
      <li key={s?.key ?? "general"} className="flex flex-col gap-2 rounded-xl border p-3 text-sm">
        <div className="flex items-start justify-between gap-2"><b>{s ? s.name : "All surveys (price per complete)"}</b>{used ? <Badge tone="ok">In use</Badge> : mine.length ? <Badge tone="warn">Draft</Badge> : <Badge>No card</Badge>}</div>
        <div className="min-h-9 flex-1 text-xs">{mine.length ? mine.slice(0, 3).map((c) => <div key={c.id}><Link className="font-semibold text-(--accent) hover:underline" data-no-translate href={`${base}/rate-cards/${c.id}`}>{c.name}</Link> <span className="muted">v{c.version}</span></div>) : <span className="muted">{s && isSurveyService(s.key) && general.length ? "Uses the card for all surveys." : s?.industryKey ? "The price is entered on the bid." : "Price and feasibility are entered on the bid."}</span>}</div>
        <div className="flex flex-wrap gap-1.5">{canEdit && <Button size="sm" variant={mine.length ? "ghost" : "soft"} icon={<Upload className="size-3.5" />} aria-label={`Upload rate card: ${s?.name ?? "All surveys"}`} onClick={() => onUpload(s)}>Upload</Button>}<a download href={templateUrl(s ?? { key: "cawi", name: "All surveys" })}><Button size="sm" variant="ghost" icon={<Download className="size-3.5" />}>Template</Button></a></div>
      </li>);
  };
  return (
    <details className="card p-5" open><summary className="cursor-pointer select-none font-bold">Rate cards by service</summary>
      <p className="mt-1 text-xs muted">Upload a card for each service you sell. The bid takes price and feasibility from the card of the service you choose there. Without a card you enter both by hand.</p>
      {industries.length > 1 && <div className="cat scroll-thin -mx-1 mt-4 flex gap-2 overflow-x-auto p-1" role="group" aria-label="Industry">{industries.map((e) => <button key={e.key} type="button" className="cat-chip shrink-0 py-1.5!" style={toneOf(e)} aria-pressed={now?.key === e.key} onClick={() => { setChosen(e.key); setProduct(""); }}><EntryIcon e={e} size={24} className="rounded-lg!" /><span>{e.name}</span></button>)}</div>}
      {products.length > 0 && now?.key !== RESEARCH && <div className="cat mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Product"><button type="button" className="cat-chip" aria-pressed={!product} onClick={() => setProduct("")}>For every product</button>{products.map((p) => <button key={p.key} type="button" className="cat-chip" style={toneOf(p)} aria-pressed={product === p.key} onClick={() => setProduct(p.key)}>{p.name}</button>)}</div>}
      {now && now.key !== RESEARCH ? <ul className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{list.filter((s) => s.industryKey === now.key && (s.product ?? "") === product).map(tile)}</ul> : GROUPS.map(([part, label]) => <div key={part} className="mt-4"><h3 className="mb-2 text-xs font-bold uppercase tracking-wide muted">{label}</h3><ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{part === "quantitative" && tile(null)}{list.filter((s) => !s.industryKey && s.part === part).map(tile)}</ul></div>)}
    </details>
  );
}

/** The rows of a price list as they were read, before anything is saved. */
export function ListPreview({ service, lines }: { service: string; lines: RateLine[] }) {
  const cols = listColumns(service).filter((c) => lines.some((l) => l[c.k] != null && l[c.k] !== ""));
  return <div className="max-h-64 overflow-auto rounded-lg border"><table className="tbl text-xs"><thead><tr>{cols.map((c) => <th key={c.k}>{c.label}</th>)}</tr></thead><tbody>{lines.slice(0, 200).map((l) => <tr key={l.id}>{cols.map((c) => <td key={c.k} data-no-translate>{String(l[c.k] ?? (c.k === "country" ? "All" : ""))}</td>)}</tr>)}</tbody></table></div>;
}
export function ReplaceList({ c, onClose, onDone }: { c: { id: string; kind: "CLIENT" | "VENDOR"; service: string; name: string }; onClose: () => void; onDone: () => void }) {
  const [p, setP] = useState<Parsed | null>(null); const { act, busy } = useAct();
  return (
    <Modal open wide onClose={onClose} title="Upload a new price list" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!p?.lines?.length} loading={!!busy} onClick={() => act("s", async () => { await put(`/rate-cards/${c.id}`, { lines: p!.lines, sourceFileId: await keepOriginal(p) }); onDone(); }, "Saved")}>Replace the prices</Button></>}>
      <div className="space-y-4"><p className="text-sm muted">All prices of this card are replaced. The version in use stays until you approve the new one.</p><FileReaderBox kind={c.kind} service={c.service} onRead={setP} />{p && <Summary p={p} />}{!!p?.lines?.length && <ListPreview service={c.service} lines={p.lines} />}</div>
    </Modal>
  );
}
