"use client";
import { useMemo, useState } from "react";
import { History, RotateCcw, Search } from "lucide-react";
import { docKind, themeLook, type EmailDoc, type FestivalLook, type ThemeSpec } from "@sampbidx/core";
import { Badge, Button, Empty, Input, Modal, PageHeader, Skeleton, Tabs, errorText, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { useApi, useMe } from "@/lib/hooks";
import { fmtDateTime } from "@/lib/format";
import { FestivalArtwork } from "./Art";
import { Paper } from "./Paper";
import { ThemePicture } from "./ThemePicture";
import { Chips, MailFrame, fillSample, mailHtml, type MailWorld } from "./shared";
import { ENTITIES, actionWord } from "./words";

interface Row { id: string; entity: string; entityId: string; version: number; name: string; action: string; note: string | null; by: string | null; at: string }
interface Sent { id: string; kind: string; status: string; to: string[]; subject: string; error: string | null; createdAt: string; template: string | null }

/** Every saved state of every design, and the deliveries made with them. */
export function DesignHistory() {
  const [tab, setTab] = useState<"changes" | "sent">("changes"); const [entity, setEntity] = useState(""); const [q, setQ] = useState(""); const [open, setOpen] = useState<Row | null>(null); const query = new URLSearchParams(Object.entries({ entity, q, take: "200" }).filter(([, v]) => v));
  const { data, mutate } = useApi<{ rows: Row[]; manages: boolean; super: boolean }>(`/design/history?${query}`); const { data: sent } = useApi<Sent[]>(tab === "sent" ? "/design/deliveries" : null);
  const days = useMemo(() => (data?.rows ?? []).reduce<Record<string, Row[]>>((a, r) => { (a[new Date(r.at).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" })] ??= []).push(r); return a; }, {}), [data]);
  return (
    <div>
      <PageHeader title="Design History & Version Management" subtitle="Who changed what and when, with a way back to every earlier version." actions={data?.manages && <Tabs tabs={[{ key: "changes", label: "Changes" }, { key: "sent", label: "Deliveries" }]} value={tab} onChange={setTab} />} />
      {tab === "changes" ? <>
        <div className="mb-5 flex flex-wrap items-center gap-3"><Chips label="Kind" value={entity} onChange={setEntity} items={[{ key: "", label: "Everything" }, ...Object.entries(ENTITIES).map(([key, label]) => ({ key, label }))]} /><div className="relative w-full sm:w-64"><Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><Input className="ps-9!" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search by name" placeholder="Search by name" /></div></div>
        {!data ? <Skeleton className="h-96" /> : !data.rows.length ? <Empty icon={<History className="size-6" />} title="Nothing here yet" text="Changes to templates, themes, events and branding are kept here." /> : <div className="space-y-6">{Object.entries(days).map(([d, rows]) => <section key={d}><h2 className="mb-2 text-sm font-bold">{d}</h2><ul className="card divide-y p-0">{rows.map((r) => <li key={r.id}><button type="button" onClick={() => setOpen(r)} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-start hover:bg-(--surface-2)"><span className="w-full whitespace-nowrap text-xs tabular-nums sm:w-18 sm:text-sm muted">{new Date(r.at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</span><span className="min-w-0 basis-full text-sm sm:flex-1 sm:basis-0"><b data-no-translate>{r.name}</b> <span className="muted">{actionWord(r.action)}</span>{r.note && <span className="block truncate text-xs muted">{r.note}</span>}</span><Badge>{ENTITIES[r.entity] ?? r.entity}</Badge><span className="text-xs muted">Version {r.version}</span><span className="w-32 truncate text-end text-xs muted" data-no-translate>{r.by}</span></button></li>)}</ul></section>)}</div>}
      </> : !sent ? <Skeleton className="h-96" /> : !sent.length ? <Empty icon={<History className="size-6" />} title="No deliveries yet" text="Messages sent with a template appear here with the answer of the mail server." /> : <div className="card overflow-x-auto p-2"><table className="tbl"><thead><tr><th>When</th><th>Template</th><th>To</th><th>Subject</th><th>Result</th></tr></thead><tbody>{sent.map((s) => <tr key={s.id}><td className="whitespace-nowrap">{fmtDateTime(s.createdAt)}</td><td data-no-translate>{s.template}{s.kind === "TEST" && <span className="muted"> (test)</span>}</td><td data-no-translate>{s.to.join(", ")}</td><td className="max-w-80 truncate" data-no-translate>{s.subject}</td><td><Badge tone={["SENT", "DELIVERED"].includes(s.status) ? "ok" : ["FAILED", "BOUNCED"].includes(s.status) ? "bad" : "warn"}>{{ SENT: "Accepted by the mail server", DELIVERED: "Delivered", BOUNCED: "Bounced", FAILED: "Not sent", QUEUED: "Waiting" }[s.status] ?? s.status.toLowerCase()}</Badge>{s.error && <span className="mt-1 block max-w-64 text-xs muted">{s.error}</span>}</td></tr>)}</tbody></table></div>}
      {open && <VersionView row={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); void mutate(); }} />}
    </div>
  );
}

function VersionView({ row, onClose, onDone }: { row: Row; onClose: () => void; onDone: () => void }) {
  const toast = useToast(); const { mutate: refreshMe } = useMe(); const { data: v, error } = useApi<{ data: Record<string, unknown> }>(`/design/history/${row.id}`); const { data: world } = useApi<MailWorld>(row.entity === "EMAIL" ? "/design/emails?sort=name" : null); const [busy, setBusy] = useState(false); const d = v?.data;
  const body = () => {
    if (!d) return error ? <p className="text-sm">{errorText(error)}</p> : <Skeleton className="h-80" />;
    if (row.entity === "EMAIL" && d.html) { const r = d.doc ? mailHtml(d.doc as EmailDoc, world, String(d.subject)) : fillSample(String(d.subject), String(d.html), world); return <><p className="mb-3 font-semibold" data-no-translate>{r.subject}</p><MailFrame html={r.html} className="h-[56vh]" /></>; }
    if (row.entity === "THEME" && d.spec) return <div className="space-y-3"><div className="overflow-hidden rounded-2xl border"><ThemePicture spec={d.spec as ThemeSpec} tall /></div><p className="text-sm muted">{Object.values((d.spec as ThemeSpec).colors).join(", ")} in {themeLook(d.spec as ThemeSpec, "light").mode} mode</p></div>;
    if (row.entity === "DOCUMENT" && d.spec) return <div className="st-canvas h-[56vh] overflow-auto rounded-2xl border p-4"><Paper spec={d.spec as never} company="" /></div>;
    if (row.entity === "EVENT" && d.look) { const l = d.look as FestivalLook; return <div className="flex items-center gap-6 rounded-2xl p-6 text-white" style={{ background: `linear-gradient(110deg, ${l.stage[0]}, ${l.stage[1]})` }}><FestivalArtwork art={l.art} colors={l.colors} className="h-32 w-40" /><div><p className="text-2xl font-extrabold">{l.greeting}</p><p>{l.line}</p><p className="mt-2 text-sm">{d.enabled ? "Switched on" : "Switched off"}, priority {String(d.priority)}</p></div></div>; }
    return <pre className="scroll-thin max-h-[56vh] overflow-auto rounded-2xl bg-(--surface-2) p-4 text-xs" data-no-translate>{JSON.stringify(d, null, 2)}</pre>;
  };
  const can = !["STARTED", "ENDED"].includes(row.action);
  return <Modal wide open onClose={onClose} title={`${row.name}, version ${row.version}`} footer={can && d && <Button loading={busy} icon={<RotateCcw className="size-4" />} onClick={async () => { setBusy(true); try { await post(`/design/history/${row.id}/restore`); await refreshMe(); toast({ tone: "ok", text: "This version is restored. The later ones stay in the history." }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(false); } }}>Restore this version</Button>}><p className="mb-4 text-sm muted">{[ENTITIES[row.entity], row.entity === "DOCUMENT" ? docKind(String(d?.kind))?.name : null, `${row.name} ${actionWord(row.action)}`, row.by, fmtDateTime(row.at)].filter(Boolean).join(", ")}</p>{body()}</Modal>;
}
