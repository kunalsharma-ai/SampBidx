"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { ArrowRight, Check, Copy, FileCode2, FlaskConical, Globe, Hourglass, Plug, PlugZap, RefreshCw } from "lucide-react";
import { hubFields, type MapRules, type ValueKind } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, Skeleton, Tabs, Textarea, ToggleRow, errorText, useToast } from "@/components/ui";
import { patch, post } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cx, fmtDateTime, timeAgo } from "@/lib/format";
import { HubStatusBadge, kindOf, sideUrl, useAction, useCopy, useHubAccess, type PageProps, type Paged, type Row, type Side } from "@/components/features/hub/shared";
import { FormSettings } from "@/components/features/hub/Settings";
import { ABOUT, AppLogo, Explain, Head, Metric, StateBadge, useOverview } from "./kit";
import { MappingEditor, type MapTarget, type PreviewResult } from "./Mapping";
import { LogTable } from "./Logs";

interface Conn { id: string; name: string; provider: string; enabled: boolean; browserUrl: string | null; browserOrigins: string[]; fieldMap: Record<string, string>; fieldRules: MapRules; autoMap: boolean; seenPaths: { path: string; label: string; suggested: string | null }[]; lastSuccessAt: string | null; lastFailureAt: string | null; lastError: string | null; receivedCount: number }
const snippet = (url: string) => `<script>window.FR_CONFIG=Object.assign(window.FR_CONFIG||{},{submitEndpoint:${JSON.stringify(url).replace(/</g, "\\u003c")}});</script>`;

/** The page of one onboarding form: connect it, check what it sent, choose where answers go. */
export function FormPage({ side }: { side: Side }) {
  const key = side === "clients" ? "client_form" : "vendor_form", { data: all, error, mutate } = useOverview(), { data: access } = useHubAccess(), c = all?.cards.find((x) => x.key === key), mine = access?.[side], [tab, setTab] = useState("");
  const url = `/onboarding/${side}/connections`, { data: conns, mutate: again } = useApi<Conn[]>(mine?.canManage ? url : null, { refreshInterval: 15_000 });
  if (error) return <Empty title="The page could not be loaded" text={errorText(error)} />;
  if (!all || !access) return <div className="space-y-4"><Skeleton className="h-44" /><Skeleton className="h-72" /></div>;
  if (!c || mine?.state !== "active") return <Empty icon={<Plug className="size-6" />} title="Not available" text={mine?.reason ?? "Onboarding has not been given to you."} />;
  const p: PageProps = { base: "/app", side, access: mine }, changed = () => { void mutate(); void again(); }, tabs = [...(mine.canManage ? [{ key: "connect", label: "Connection" }] : []), { key: "new", label: "Submissions" }, ...(mine.canManage ? [{ key: "mapping", label: "Field mapping" }, { key: "logs", label: "History" }, { key: "more", label: "More settings" }] : [])], at = tab || tabs[0].key;
  return (
    <div className="space-y-5">
      <section className="card overflow-hidden" data-app={key} data-state={c.state}>
        <div className="flex flex-wrap items-center gap-4 p-5"><AppLogo app={c.key} size={64} /><div className="min-w-0 flex-1 basis-60"><h1 className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-2xl font-extrabold tracking-tight"><span>{c.name}</span><StateBadge state={c.state} /></h1><p className="mt-1 text-sm muted">{ABOUT[c.key].purpose}</p></div><Link href={sideUrl(p, "submissions")}><Button icon={<ArrowRight className="size-4" />}>Review submissions</Button></Link></div>
        <div className="grid grid-cols-2 gap-4 border-t px-5 py-4 sm:grid-cols-5"><Metric label="Received" value={c.received} /><Metric label="Approved" value={c.synced} /><Metric label="New, not reviewed" value={c.pending} tone={c.pending ? "warn" : undefined} /><Metric label="Failed" value={c.failed} tone={c.failed ? "bad" : undefined} /><Metric label="Last submission" value={<span className="text-sm">{c.lastSuccessAt ? timeAgo(c.lastSuccessAt) : "—"}</span>} /></div>
      </section>
      <Tabs tabs={tabs} value={at} onChange={setTab} />
      {at === "connect" && (!conns ? <Skeleton className="h-60" /> : <Connect side={side} conns={conns} changed={changed} />)}
      {at === "new" && <Latest p={p} />}
      {at === "mapping" && (!conns ? <Skeleton className="h-60" /> : !conns.length ? <div className="card"><Empty icon={<Plug className="size-6" />} title="No form is connected yet" text="Connect the form first. Its fields are matched automatically." /></div> : <FormMapping side={side} conns={conns} changed={changed} />)}
      {at === "logs" && <LogTable app={key} />}
      {at === "more" && <FormSettings {...p} />}
    </div>
  );
}

function Connect({ side, conns, changed }: { side: Side; conns: Conn[]; changed: () => void }) {
  const [open, setOpen] = useState<Conn | "new" | null>(null), live = conns.filter((c) => c.browserUrl);
  return (
    <div className="space-y-5">
      <section className="card space-y-5 p-5"><Head icon={<PlugZap className="size-5" />} title={side === "clients" ? "Connect your client onboarding form" : "Connect your vendor onboarding form"} text="Your form stays exactly as it is. It only learns where to send the answers." actions={<Button icon={<PlugZap className="size-4" />} variant={live.length ? "soft" : "primary"} onClick={() => setOpen("new")}>{live.length ? "Connect another form" : "Connect the form"}</Button>} />
        <div className="border-t pt-5"><Explain app={side === "clients" ? "client_form" : "vendor_form"} /></div></section>
      {conns.map((c) => <Connected key={c.id} c={c} side={side} edit={() => setOpen(c)} changed={changed} />)}
      {open && <Origins side={side} conn={open === "new" ? null : open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); changed(); }} />}
    </div>
  );
}

function Origins({ side, conn, onClose, onDone }: { side: Side; conn: Conn | null; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(conn?.name ?? (side === "clients" ? "Client onboarding form" : "Vendor onboarding form")), [sites, setSites] = useState((conn?.browserOrigins ?? []).filter((o) => o !== "null").join("\n")), [file, setFile] = useState(!!conn?.browserOrigins.includes("null")), { busy, run } = useAction();
  const origins = [...sites.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean).map((s) => (/^https?:\/\//i.test(s) ? s : `https://${s}`)), ...(file ? ["null"] : [])], url = `/onboarding/${side}/connections`;
  const go = async () => { if (await run("go", async () => { if (conn?.browserUrl) await patch(`${url}/${conn.id}`, { browserOrigins: origins }); else { const id = conn?.id ?? (await post<Conn>(url, { name, provider: "FR_PORTAL" })).id; await post(`${url}/${id}/browser`, { enabled: true, origins }); } }, conn?.browserUrl ? "Saved" : "The address is ready. Give it to the form now.")) onDone(); };
  return (
    <Modal open onClose={onClose} title={conn?.browserUrl ? "Allowed websites" : "Connect the form"} footer={<><Button variant="soft" onClick={onClose}>Cancel</Button><Button loading={busy === "go"} disabled={!origins.length || name.trim().length < 2} onClick={go}>{conn?.browserUrl ? "Save" : "Create the address"}</Button></>}>
      <div className="space-y-4">
        {!conn && <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>}
        <Field label="On which website is the form?" hint="One per line. Only these websites may send submissions."><Textarea className="min-h-20!" value={sites} placeholder="https://www.example.com" onChange={(e) => setSites(e.target.value)} /></Field>
        <ToggleRow checked={file} onChange={setFile} label="Also accept the form when it is opened as a file" />
        {file && <p className="text-xs muted">Useful for a trial. Switch it off once the form is on your website, because any file could then send.</p>}
      </div>
    </Modal>
  );
}

/** Three steps with their true state: address made, form prepared, first submission really received. */
function Connected({ c, side, edit, changed }: { c: Conn; side: Side; edit: () => void; changed: () => void }) {
  const copy = useCopy(), toast = useToast(), { busy, run } = useAction(), [ask, setAsk] = useState(false), pick = useRef<HTMLInputElement>(null), url = `/onboarding/${side}/connections/${c.id}`;
  const prepare = (f: File | undefined) => f && run("file", async () => {
    const html = await f.text(), at = /<head[^>]*>/i.exec(html);
    if (!at || !/FR_CONFIG/.test(html)) throw new Error("This is not the onboarding form. Choose the HTML file of the form.");
    if (/"vendor"|kind:\s*["'`]vendor/.test(html) !== (side === "vendors") && /onboarding/i.test(f.name) && f.name.toLowerCase().includes(side === "vendors" ? "client" : "vendor")) throw new Error(side === "vendors" ? "This is the client form. Choose the vendor form." : "This is the vendor form. Choose the client form.");
    const clean = html.replace(/<script>window\.FR_CONFIG=Object\.assign\(window\.FR_CONFIG\|\|\{\},\{submitEndpoint:[^<]*<\/script>/g, ""), i = (/<head[^>]*>/i.exec(clean) as RegExpExecArray), end = i.index + i[0].length;
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([clean.slice(0, end), snippet(c.browserUrl as string), clean.slice(end)], { type: "text/html" })); a.download = f.name.replace(/(-connected)?\.html?$/i, "") + "-connected.html"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
  }, "Your connected form was downloaded. Put this file on your website.");
  const test = () => run("test", async () => { const r = await post<{ ok: boolean; message: string | null }>(`${url}/test`); toast({ tone: r.ok ? "ok" : "bad", text: r.ok ? "SampBidx accepts submissions for this form. The test was not stored." : r.message ?? "The test was refused" }); changed(); });
  if (!c.browserUrl) return <section className="card flex flex-wrap items-center gap-3 p-5 text-sm"><Plug className="size-5 muted" /><span className="min-w-0 flex-1 basis-52"><b data-no-translate>{c.name}</b> <span className="muted">sends with a signature from a server.</span></span><Button size="sm" variant="soft" onClick={edit}>Let the website send directly</Button></section>;
  const done = !!c.lastSuccessAt;
  const Step = ({ n, ok, title, children }: { n: number; ok: boolean; title: string; children: React.ReactNode }) => <li className="flex gap-4"><span className={cx("grid size-8 shrink-0 place-items-center rounded-full border-2 text-sm font-bold", ok ? "border-(--ok) bg-(--ok) text-white" : "border-(--border)")}>{ok ? <Check className="size-4" /> : n}</span><div className="min-w-0 flex-1 space-y-3 pb-2"><b className="block leading-8">{title}</b>{children}</div></li>;
  return (
    <section className="card space-y-5 p-5" data-connection={c.id}>
      <Head icon={<Globe className="size-5" />} title={c.name} actions={<><Badge tone={!c.enabled ? "warn" : done ? "ok" : "info"}>{!c.enabled ? "Paused" : done ? "Receiving" : "Waiting for the first submission"}</Badge><Button size="sm" variant="soft" loading={busy === "test"} icon={<FlaskConical className="size-4" />} onClick={test}>Test</Button></>} />
      <ol className="space-y-4 text-sm">
        <Step n={1} ok title="The form has its own address"><div className="flex gap-2"><Input readOnly aria-label="Address of the form" className="font-mono text-xs!" value={c.browserUrl} onFocus={(e) => e.target.select()} data-no-translate /><Button variant="soft" icon={<Copy className="size-4" />} onClick={() => copy(c.browserUrl as string)}>Copy</Button></div><p className="muted"><span>Accepted from:</span> <span data-no-translate>{c.browserOrigins.map((o) => (o === "null" ? "file" : o.replace(/^https?:\/\//, ""))).join(", ")}</span> <button className="font-semibold underline" onClick={edit}>Change</button> · <button className="font-semibold underline" onClick={() => setAsk(true)}>New address</button></p></Step>
        <Step n={2} ok={done} title="Tell the form where to send"><p className="muted">Choose the HTML file of your form. It is prepared on your computer and downloaded again, nothing is uploaded and the design does not change.</p><div className="flex flex-wrap gap-2"><Button icon={<FileCode2 className="size-4" />} loading={busy === "file"} onClick={() => pick.current?.click()}>Choose the form file</Button><Button variant="soft" icon={<Copy className="size-4" />} onClick={() => copy(snippet(c.browserUrl as string))}>Copy the line for a developer</Button><input ref={pick} type="file" accept=".html,.htm,text/html" className="sr-only" aria-label="Form file" onChange={(e) => { void prepare(e.target.files?.[0]); e.target.value = ""; }} /></div></Step>
        <Step n={3} ok={done} title={done ? "Submissions arrive" : "Send a first submission"}>{done ? <p className="muted"><span>Last one:</span> {fmtDateTime(c.lastSuccessAt)} · <span className="tabular-nums">{c.receivedCount}</span> <span>in total</span></p> : <p className="flex items-center gap-2 muted"><Hourglass className="size-4 animate-pulse" /><span>Fill in the form once on your website. This page shows it as soon as it arrives.</span></p>}{c.lastError && (!c.lastSuccessAt || (c.lastFailureAt ?? "") > c.lastSuccessAt || !done) && <p className="text-(--warn)"><span>Last refusal:</span> <span data-no-translate>{c.lastError}</span></p>}</Step>
      </ol>
      <Modal open={ask} onClose={() => setAsk(false)} title="Make a new address?" footer={<><Button variant="soft" onClick={() => setAsk(false)}>Cancel</Button><Button loading={busy === "new"} icon={<RefreshCw className="size-4" />} onClick={async () => { if (await run("new", async () => { await post(`${url}/browser`, { enabled: true, origins: c.browserOrigins }); changed(); }, "The old address stopped working. Prepare the form again.")) setAsk(false); }}>New address</Button></>}><p className="text-sm">The present address stops working at once. The form cannot send until it has the new one.</p></Modal>
    </section>
  );
}

function Latest({ p }: { p: PageProps }) {
  const { data, error } = useApi<Paged<Row>>(`/onboarding/${p.side}/submissions?page=1`, { refreshInterval: 30_000 });
  return <section className="card overflow-hidden"><div className="p-5"><Head title="Latest submissions" text={p.side === "clients" ? "Approve a submission to add the client to your list." : "Approve a submission to use the vendor in requests, costings and bids."} actions={<Link href={sideUrl(p, "submissions")} className="text-sm font-semibold underline">All submissions</Link>} /></div>{error ? <Empty title="The list could not be loaded" text={errorText(error)} /> : !data ? <Skeleton className="m-5 h-40" /> : !data.items.length ? <Empty title="No submissions yet" text="They appear here as soon as somebody sends the form." /> : <ul className="divide-y border-t">{data.items.slice(0, 8).map((r) => <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm"><Link href={sideUrl(p, r.id)} className="min-w-0 flex-1 basis-52"><b className="block truncate hover:underline" data-no-translate>{r.name || r.ref}</b><span className="text-xs muted" data-no-translate>{[r.ref, r.contactName, r.email].filter(Boolean).join(" · ")}</span></Link><HubStatusBadge status={r.status} side={p.side} /><span className="text-xs muted">{timeAgo(r.receivedAt)}</span></li>)}</ul>}</section>;
}

const KINDS: Record<string, ValueKind> = { phone: "phone", incorporatedOn: "date", startDate: "date", country: "country" };
function FormMapping({ side, conns, changed }: { side: Side; conns: Conn[]; changed: () => void }) {
  const [id, setId] = useState(conns[0].id), c = conns.find((x) => x.id === id) ?? conns[0], url = `/onboarding/${side}/connections/${c.id}`;
  const targets: MapTarget[] = hubFields(kindOf(side)).map((f) => ({ key: f.key, label: f.label, kind: f.rule === "list" ? "list" : KINDS[f.key] ?? "text", always: f.key === "companyName", joins: f.rule !== "first" }));
  return <div className="space-y-4">{conns.length > 1 && <Tabs tabs={conns.map((x) => ({ key: x.id, label: <span data-no-translate>{x.name}</span> }))} value={c.id} onChange={setId} />}
    <MappingEditor key={`${c.id}${c.seenPaths.length}${JSON.stringify([c.fieldMap, c.fieldRules])}`} title={side === "clients" ? "Answers of the client form" : "Answers of the vendor form"} text="The questions of your form are matched already. An answer without a field of its own is kept and shown on the submission." paths={c.seenPaths} targets={targets} start={{ map: c.fieldMap, rules: c.fieldRules ?? {} }}
      save={async (v) => { await patch(url, { fieldMap: v.map, fieldRules: v.rules }); changed(); }} preview={(v) => post<PreviewResult>(`${url}/preview`, { fieldMap: v.map, fieldRules: v.rules, autoMap: c.autoMap })} /></div>;
}
