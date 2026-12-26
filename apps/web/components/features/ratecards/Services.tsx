"use client";
import Link from "next/link";
import { useState } from "react";
import { Download, Upload } from "lucide-react";
import { formatByKey, knownFormat, listColumns, serviceKey, type BidPart, type RateLine } from "@sampbidx/core";
import { Badge, Button, Modal } from "@/components/ui";
import { put } from "@/lib/api";
import { useAct } from "../ops/bits";
import { useMaster } from "../MasterPick";
import { FileReaderBox, keepOriginal, Summary, type Parsed } from "./Segments";

export type Service = { key: string; name: string; part: BidPart };
/** Every service and methodology of Master Data once, with the key its rate card is found by. */
export function useServiceList(): Service[] {
  const m = useMaster(); const by = new Map<string, Service>();
  for (const name of [...m.values("methodologies"), ...m.values("products").filter((x) => knownFormat(x))]) { const key = serviceKey(name)!; const x = formatByKey(key); if (!by.has(key)) by.set(key, { key, name: x?.name ?? name, part: x ? x.parts[x.parts.length - 1] === "other" && x.parts.length > 1 ? "other" : x.parts[0] : "other" }); }
  return [...by.values()];
}
/** Services sold per complete share the segment-wise card; the others have a price list. */
export const isSurveyService = (key: string | null | undefined) => !key || !!formatByKey(key)?.card;
export const templateUrl = (s: { key: string; name: string }) => `/api/rate-cards/template.xlsx?service=${encodeURIComponent(s.key)}&name=${encodeURIComponent(s.name)}`;

type CardRow = { id: string; name: string; service: string | null; status: string; version: number; versionsCount: number };
const GROUPS: [BidPart, string][] = [["quantitative", "Surveys"], ["qualitative", "Qualitative"], ["other", "Recruitment and services"]];
export function ServicePanel({ cards, base, canEdit, onUpload }: { cards: CardRow[]; base: string; canEdit: boolean; onUpload: (s: Service | null) => void }) {
  const list = useServiceList(); const general = cards.filter((c) => !c.service);
  const tile = (s: Service | null) => {
    const mine = cards.filter((c) => c.service === (s?.key ?? null)); const used = mine.some((c) => c.status === "APPROVED" || (c.status !== "EXPIRED" && c.versionsCount > 0));
    return (
      <li key={s?.key ?? "general"} className="flex flex-col gap-2 rounded-xl border p-3 text-sm">
        <div className="flex items-start justify-between gap-2"><b>{s ? s.name : "All surveys (price per complete)"}</b>{used ? <Badge tone="ok">In use</Badge> : mine.length ? <Badge tone="warn">Draft</Badge> : <Badge>No card</Badge>}</div>
        <div className="min-h-9 flex-1 text-xs">{mine.length ? mine.slice(0, 3).map((c) => <div key={c.id}><Link className="font-semibold text-(--accent) hover:underline" data-no-translate href={`${base}/rate-cards/${c.id}`}>{c.name}</Link> <span className="muted">v{c.version}</span></div>) : <span className="muted">{s && isSurveyService(s.key) && general.length ? "Uses the card for all surveys." : "Price and feasibility are entered on the bid."}</span>}</div>
        <div className="flex flex-wrap gap-1.5">{canEdit && <Button size="sm" variant={mine.length ? "ghost" : "soft"} icon={<Upload className="size-3.5" />} aria-label={`Upload rate card: ${s?.name ?? "All surveys"}`} onClick={() => onUpload(s)}>Upload</Button>}<a download href={templateUrl(s ?? { key: "cawi", name: "All surveys" })}><Button size="sm" variant="ghost" icon={<Download className="size-3.5" />}>Template</Button></a></div>
      </li>);
  };
  return (
    <details className="card p-5" open><summary className="cursor-pointer select-none font-bold">Rate cards by service</summary>
      <p className="mt-1 text-xs muted">Upload a card for each service you sell. The bid takes price and feasibility from the card of the service you choose there. Without a card you enter both by hand.</p>
      {GROUPS.map(([part, label]) => <div key={part} className="mt-4"><h3 className="mb-2 text-xs font-bold uppercase tracking-wide muted">{label}</h3><ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{part === "quantitative" && tile(null)}{list.filter((s) => s.part === part).map(tile)}</ul></div>)}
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
