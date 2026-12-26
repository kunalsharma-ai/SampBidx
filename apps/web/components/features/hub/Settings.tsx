"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useSWRConfig } from "swr";
import { ChevronDown, Copy as CopyIcon, FlaskConical, KeyRound, Pause, Play, Plug, Plus, RefreshCw, RotateCcw, ScrollText, Trash2, Upload, X } from "lucide-react";
import { HUB_AUTH_LABEL, HUB_CATEGORIES, HUB_TABS, KEEP_EXTRA, hubCategoryLabel, hubField, hubFields, type HubAuthMode } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, Select, Skeleton, Tabs, Toggle, errorText, useToast } from "@/components/ui";
import { del, patch, post } from "@/lib/api";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { fmtSize } from "@/lib/upload";
import { cx, fmtDateTime, timeAgo } from "@/lib/format";
import { OwnFormCard } from "@/components/features/Onboarding";
import { Pager, kindOf, sideUrl, useAction, useCopy, type PageProps, type Paged } from "./shared";

interface Pull { enabled?: boolean; url?: string; keyHeader?: string; keyLast4?: string; itemsPath?: string; idPath?: string; intervalMinutes?: number; lastRunAt?: string; lastResult?: string }
interface Conn {
  id: string; name: string; formUrl: string | null; provider: "FR_PORTAL" | "GENERIC"; authMode: HubAuthMode; signatureHeader: string; secretLast4: string; enabled: boolean; autoMap: boolean; fieldMap: Record<string, string>; docMap: Record<string, string>; pull: Pull;
  url: string; brief: string; seenPaths: { path: string; label: string; suggested: string | null }[]; fileFields: { field: string; suggested: string }[]; lastSuccessAt: string | null; lastFailureAt: string | null; lastError: string | null; receivedCount: number; failedCount: number;
}

function CopyLine({ label, value }: { label: string; value: string }) {
  const copy = useCopy();
  return <Field label={label}><div className="flex gap-2"><Input readOnly value={value} className="font-mono text-xs!" onFocus={(e) => e.target.select()} data-no-translate /><Button type="button" variant="soft" icon={<CopyIcon className="size-4" />} onClick={(e) => { e.preventDefault(); void copy(value); }}>Copy</Button></div></Field>;
}

export function FormSettings(p: PageProps) {
  const key = `/onboarding/${p.side}/connections`;
  const { data, error, mutate } = useApi<Conn[]>(key);
  const { data: me } = useMe();
  const [open, setOpen] = useState<string | null>(null);
  const [create, setCreate] = useState(false);
  const [secret, setSecret] = useState<{ secret: string; url: string; fresh: boolean } | null>(null);
  const own = me?.level === "super" && canUse(me, p.side === "clients" ? "client_onboarding" : "vendor_onboarding", "full");
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-bold">Connected forms</h2><p className="text-sm muted">{p.side === "clients" ? "Each client form gets its own address and secret. Vendor forms are connected on the New Vendors side." : "Each vendor form gets its own address and secret. Client forms are connected on the New Clients side."}</p></div><Button icon={<Plus className="size-4" />} onClick={() => setCreate(true)}>Connect a form</Button></div>
        {error && <Empty title="The connections could not be loaded" text={errorText(error)} />}
        {!data && !error && <Skeleton className="h-32" />}
        {data?.length === 0 && <div className="card"><Empty icon={<Plug className="size-6" />} title="No form is connected yet" text="Connect your onboarding form. You get an address, a secret and a brief for its developer." /></div>}
        {data?.map((c) => <Connection key={c.id} p={p} c={c} open={open === c.id} toggle={() => setOpen(open === c.id ? null : c.id)} changed={() => mutate()} onSecret={(s) => setSecret({ secret: s, url: c.url, fresh: false })} />)}
      </section>
      <ImportJson p={p} conns={data ?? []} />
      {own && <OwnFormCard kind={kindOf(p.side)} />}
      <ConnectDialog p={p} open={create} onClose={() => setCreate(false)} onDone={(c) => { setCreate(false); setOpen(c.id); void mutate(); setSecret({ secret: c.secret, url: c.url, fresh: true }); }} />
      <Modal open={!!secret} onClose={() => setSecret(null)} title={secret?.fresh ? "The form is connected" : "New signing secret"} footer={<Button onClick={() => setSecret(null)}>I have stored it</Button>}>
        {secret && <div className="space-y-4"><p className="rounded-(--radius-sm) bg-(--surface-2) p-3 text-sm font-semibold">The secret is shown only now. Copy it and give it to the form&apos;s developer over a safe channel.</p>{!secret.fresh && <p className="text-sm">The old secret stopped working. Deliveries are refused until the form uses this one.</p>}<CopyLine label="Address" value={secret.url} /><CopyLine label="Secret" value={secret.secret} /></div>}
      </Modal>
    </div>
  );
}

function ConnectDialog({ p, open, onClose, onDone }: { p: PageProps; open: boolean; onClose: () => void; onDone: (c: Conn & { secret: string }) => void }) {
  const blank = { name: "", provider: "FR_PORTAL", formUrl: "", authMode: "HMAC_TIMESTAMP", signatureHeader: "" };
  const [f, setF] = useState(blank);
  const { busy, run } = useAction();
  const go = () => run("create", async () => { const c = await post<Conn & { secret: string }>(`/onboarding/${p.side}/connections`, { name: f.name, provider: f.provider, formUrl: f.formUrl || null, ...(f.provider === "GENERIC" ? { authMode: f.authMode, ...(f.signatureHeader ? { signatureHeader: f.signatureHeader } : {}) } : {}) }); setF(blank); onDone(c); });
  return (
    <Modal open={open} onClose={onClose} title="Connect a form" footer={<><Button variant="soft" onClick={onClose}>Cancel</Button><Button disabled={f.name.trim().length < 2} loading={busy === "create"} onClick={go}>Connect</Button></>}>
      <div className="space-y-4">
        <Field label="Name"><Input value={f.name} placeholder={p.side === "clients" ? "Website client form" : "Website vendor form"} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Form type" hint={f.provider === "FR_PORTAL" ? "Signature, fields and references are set up already." : "Any form or website that can send JSON or a form post."}><Select value={f.provider} onChange={(e) => setF({ ...f, provider: e.target.value })}><option value="FR_PORTAL">Frequent Research onboarding portal</option><option value="GENERIC">Any other form</option></Select></Field>
        <Field label="Address of the form (optional)"><Input type="url" placeholder="https://" value={f.formUrl} onChange={(e) => setF({ ...f, formUrl: e.target.value })} /></Field>
        {f.provider === "GENERIC" && <><Field label="How the form proves itself"><Select value={f.authMode} onChange={(e) => setF({ ...f, authMode: e.target.value })}>{Object.entries(HUB_AUTH_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="Header (optional)"><Input value={f.signatureHeader} placeholder={f.authMode === "TOKEN" ? "Authorization" : "X-Onboarding-Signature"} onChange={(e) => setF({ ...f, signatureHeader: e.target.value })} /></Field></>}
      </div>
    </Modal>
  );
}

function Connection({ p, c, open, toggle, changed, onSecret }: { p: PageProps; c: Conn; open: boolean; toggle: () => void; changed: () => void; onSecret: (s: string) => void }) {
  const toast = useToast();
  const copy = useCopy();
  const { busy, run } = useAction();
  const [tab, setTab] = useState<"setup" | "fields" | "docs" | "pull" | "developer">("setup");
  const [ask, setAsk] = useState<"rotate" | "delete" | null>(null);
  const url = `/onboarding/${p.side}/connections/${c.id}`;
  const update = (name: string, body: object, ok = "Saved") => run(name, async () => { await patch(url, body); changed(); }, ok);
  const test = () => run("test", async () => { const r = await post<{ ok: boolean; status: number; message: string | null }>(`${url}/test`); toast({ tone: r.ok ? "ok" : "bad", text: r.ok ? "The test arrived. It is listed in Logs and not stored as a submission." : r.message ?? `Answer ${r.status}` }); });
  const failing = !!c.lastFailureAt && (!c.lastSuccessAt || c.lastFailureAt > c.lastSuccessAt);
  return (
    <article className="card overflow-hidden" data-connection={c.id}>
      <button type="button" onClick={toggle} aria-expanded={open} className="flex w-full flex-wrap items-center gap-3 p-4 text-start hover:bg-(--surface-2)">
        <span className="grid size-10 place-items-center rounded-(--radius-sm) bg-(--surface-2) text-(--accent)"><Plug className="size-5" /></span>
        <span className="min-w-0 flex-1 basis-44"><b className="block truncate" data-no-translate>{c.name}</b><span className="text-xs muted">{c.provider === "FR_PORTAL" ? "Frequent Research onboarding portal" : "Any other form"}</span></span>
        <span className="text-end text-xs muted"><span className="block"><b className="tabular-nums text-(--text)">{c.receivedCount}</b> <span>received</span></span>{c.lastSuccessAt ? <span className="block"><span>Last success</span> {timeAgo(c.lastSuccessAt)}</span> : <span className="block">Nothing received yet</span>}</span>
        <Badge tone={!c.enabled ? "warn" : failing ? "bad" : c.lastSuccessAt ? "ok" : "neutral"}>{!c.enabled ? "Paused" : failing ? "Last delivery failed" : c.lastSuccessAt ? "Working" : "Waiting for the first delivery"}</Badge>
        <ChevronDown className={cx("size-4 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="space-y-5 border-t p-5">
          {failing && c.lastError && <p className="rounded-(--radius-sm) bg-(--surface-2) p-3 text-sm"><b>Last failure:</b> <span data-no-translate>{c.lastError}</span></p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="soft" loading={busy === "test"} disabled={!c.enabled} icon={<FlaskConical className="size-3.5" />} onClick={test}>Send a test</Button>
            <Button size="sm" variant="soft" loading={busy === "pause"} icon={c.enabled ? <Pause className="size-3.5" /> : <Play className="size-3.5" />} onClick={() => update("pause", { enabled: !c.enabled }, c.enabled ? "Paused. Deliveries are answered with 503 until you resume." : "Resumed")}>{c.enabled ? "Pause" : "Resume"}</Button>
            <Button size="sm" variant="soft" icon={<RotateCcw className="size-3.5" />} onClick={() => setAsk("rotate")}>Rotate secret</Button>
            <Link href={sideUrl(p, "logs")}><Button size="sm" variant="soft" icon={<ScrollText className="size-3.5" />}>Logs</Button></Link>
            <span className="flex-1" /><Button size="sm" variant="ghost" className="text-(--bad)!" icon={<Trash2 className="size-3.5" />} onClick={() => setAsk("delete")}>Delete</Button>
          </div>
          <Tabs value={tab} onChange={setTab} tabs={[{ key: "setup", label: "Connection" }, { key: "developer", label: "For your developer" }, { key: "fields", label: "Field mapping" }, { key: "docs", label: "Document mapping" }, { key: "pull", label: "Scheduled pull" }]} />
          {tab === "setup" && <Setup c={c} busy={busy} update={update} />}
          {tab === "developer" && <div><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><p className="text-sm muted">Everything the form&apos;s developer needs, except the secret.</p><Button size="sm" icon={<CopyIcon className="size-3.5" />} onClick={() => copy(c.brief)}>Copy the developer brief</Button></div><pre className="scroll-thin max-h-[480px] overflow-auto whitespace-pre-wrap break-words rounded-(--radius-sm) bg-(--surface-2) p-4 text-xs" tabIndex={0}>{c.brief}</pre></div>}
          {tab === "fields" && <FieldMapping p={p} c={c} busy={busy} update={update} />}
          {tab === "docs" && <DocMapping c={c} busy={busy} update={update} />}
          {tab === "pull" && <PullForm c={c} busy={busy} update={update} read={() => run("pull", async () => { const r = await post<Summary>(`${url}/pull`); changed(); toast({ tone: r.failed ? "bad" : "ok", text: `${r.total} read, ${r.added} new, ${r.updated} updated, ${r.duplicates} already stored, ${r.rejected} not accepted` }); })} />}
        </div>
      )}
      <Modal open={!!ask} onClose={() => setAsk(null)} title={ask === "delete" ? "Delete this connection?" : "Rotate the secret?"} footer={<><Button variant="soft" onClick={() => setAsk(null)}>Cancel</Button>{ask === "delete" ? <Button variant="danger" loading={busy === "delete"} onClick={async () => { if (await run("delete", async () => { await del(url); changed(); }, "Deleted")) setAsk(null); }}>Delete</Button> : <Button loading={busy === "rotate"} onClick={() => run("rotate", async () => { const r = await post<{ secret: string }>(`${url}/rotate-secret`); setAsk(null); changed(); onSecret(r.secret); })}>Rotate secret</Button>}</>}>
        <p className="text-sm">{ask === "delete" ? "The address stops working at once. Everything it received stays in the Hub." : "The present secret stops working at once. The form cannot deliver until its developer sets the new one."}</p>
      </Modal>
    </article>
  );
}
type Update = (name: string, body: object, ok?: string) => Promise<boolean>;

function Setup({ c, busy, update }: { c: Conn; busy: string | null; update: Update }) {
  const [f, setF] = useState({ name: c.name, formUrl: c.formUrl ?? "", authMode: c.authMode, signatureHeader: c.signatureHeader });
  const generic = c.provider === "GENERIC";
  return (
    <div className="space-y-4">
      <CopyLine label="Address for the form to send to" value={c.url} />
      <p className="flex items-center gap-2 text-sm"><KeyRound className="size-4 muted" /><span>The secret ends with</span> <code data-no-translate>…{c.secretLast4}</code></p>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Address of the form (optional)"><Input type="url" value={f.formUrl} onChange={(e) => setF({ ...f, formUrl: e.target.value })} /></Field>
        {generic && <><Field label="How the form proves itself"><Select value={f.authMode} onChange={(e) => setF({ ...f, authMode: e.target.value as HubAuthMode })}>{Object.entries(HUB_AUTH_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field><Field label="Header"><Input value={f.signatureHeader} onChange={(e) => setF({ ...f, signatureHeader: e.target.value })} /></Field></>}
      </div>
      <div className="flex justify-end"><Button size="sm" loading={busy === "setup"} onClick={() => update("setup", { name: f.name, formUrl: f.formUrl || null, ...(generic ? { authMode: f.authMode, signatureHeader: f.signatureHeader } : {}) })}>Save</Button></div>
    </div>
  );
}

function FieldMapping({ p, c, busy, update }: { p: PageProps; c: Conn; busy: string | null; update: Update }) {
  const [map, setMap] = useState(c.fieldMap);
  const [auto, setAuto] = useState(c.autoMap);
  const [path, setPath] = useState("");
  const fields = hubFields(kindOf(p.side));
  const rows = [...c.seenPaths, ...Object.keys(map).filter((k) => !c.seenPaths.some((s) => s.path === k)).map((k) => ({ path: k, label: k, suggested: null }))];
  const set = (k: string, v: string) => { const n = { ...map }; if (v) n[k] = v; else delete n[k]; setMap(n); };
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 text-sm"><Toggle checked={auto} onChange={setAuto} label="Match known answers automatically" /><span>Match known answers automatically</span></div>
      <p className="text-sm muted">{rows.length ? "Choose where each answer goes. Answers without a field are kept under Additional information. A change applies to submissions that arrive from now on." : "The form's answers are listed here after the first delivery. You can also add one by its path now."}</p>
      {rows.length > 0 && <div className="max-h-[480px] overflow-auto rounded-(--radius-sm) border"><table className="tbl text-sm"><thead><tr><th>Answer in the form</th><th>Goes to</th></tr></thead><tbody>{rows.map((r) => (
        <tr key={r.path}><td data-no-translate><div>{r.label}</div>{r.label !== r.path && <code className="break-all text-xs muted">{r.path}</code>}</td><td className="min-w-64"><Select aria-label={r.path} value={map[r.path] ?? ""} onChange={(e) => set(r.path, e.target.value)}>
          <option value="">{auto && r.suggested ? `Automatic: ${hubField(r.suggested)?.label ?? r.suggested}` : "Automatic: Additional information"}</option><option value={KEEP_EXTRA}>Keep under Additional information</option>
          {HUB_TABS.map((t) => <optgroup key={t.key} label={t.label}>{fields.filter((f) => f.tab === t.key).map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</optgroup>)}
        </Select></td></tr>))}</tbody></table></div>}
      <div className="flex flex-wrap items-end gap-2"><Field label="Add an answer by its path" className="min-w-60 flex-1"><Input value={path} placeholder="company.name" onChange={(e) => setPath(e.target.value)} /></Field><Button variant="soft" disabled={!path.trim() || rows.some((r) => r.path === path.trim())} onClick={() => { set(path.trim(), KEEP_EXTRA); setPath(""); }}>Add</Button><Button loading={busy === "map"} onClick={() => update("map", { fieldMap: map, autoMap: auto })}>Save mapping</Button></div>
    </div>
  );
}

function DocMapping({ c, busy, update }: { c: Conn; busy: string | null; update: Update }) {
  const [map, setMap] = useState(c.docMap);
  const [name, setName] = useState("");
  const rows = [...c.fileFields, ...Object.keys(map).filter((k) => !c.fileFields.some((s) => s.field === k)).map((k) => ({ field: k, suggested: "OTHER" }))];
  return (
    <div className="space-y-4">
      <p className="text-sm muted">{rows.length ? "Choose the category for each upload field of the form." : "The form's upload fields are listed here after the first delivery with files. You can also add one now."}</p>
      {rows.map((r) => <div key={r.field} className="flex flex-wrap items-center gap-3 text-sm"><code className="min-w-40 flex-1 break-all" data-no-translate>{r.field}</code><Select aria-label={r.field} className="w-auto! min-w-64" value={map[r.field] ?? ""} onChange={(e) => { const n = { ...map }; if (e.target.value) n[r.field] = e.target.value; else delete n[r.field]; setMap(n); }}><option value="">{`Automatic: ${hubCategoryLabel(r.suggested)}`}</option>{HUB_CATEGORIES.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</Select></div>)}
      <div className="flex flex-wrap items-end gap-2"><Field label="Add an upload field by its name" className="min-w-60 flex-1"><Input value={name} placeholder="gstCertificate" onChange={(e) => setName(e.target.value)} /></Field><Button variant="soft" disabled={!name.trim() || rows.some((r) => r.field === name.trim())} onClick={() => { setMap({ ...map, [name.trim()]: "OTHER" }); setName(""); }}>Add</Button><Button loading={busy === "docs"} onClick={() => update("docs", { docMap: map })}>Save mapping</Button></div>
    </div>
  );
}

function PullForm({ c, busy, update, read }: { c: Conn; busy: string | null; update: Update; read: () => void }) {
  const [f, setF] = useState({ enabled: !!c.pull.enabled, url: c.pull.url ?? "", keyHeader: c.pull.keyHeader ?? "", key: "", itemsPath: c.pull.itemsPath ?? "", idPath: c.pull.idPath ?? "", intervalMinutes: String(c.pull.intervalMinutes ?? 60) });
  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = async (clearKey = false) => { const { key, ...rest } = f; if (await update("pullsave", { pull: { ...rest, intervalMinutes: Number(f.intervalMinutes), ...(key ? { key } : {}), ...(clearKey ? { clearKey } : {}) } })) setF((x) => ({ ...x, key: "" })); };
  return (
    <div className="space-y-4">
      <p className="text-sm muted">Reads a JSON list from an address of yours, for forms that cannot send. Only public https addresses are allowed, without redirects.</p>
      <div className="flex items-center gap-3 text-sm"><Toggle checked={f.enabled} onChange={(v) => setF({ ...f, enabled: v })} label="Read on a schedule" /><span>Read on a schedule</span></div>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Address" className="md:col-span-2"><Input type="url" placeholder="https://" value={f.url} onChange={set("url")} /></Field>
        <Field label="Every (minutes)" hint="From 5 to 1440"><Input type="number" min={5} max={1440} value={f.intervalMinutes} onChange={set("intervalMinutes")} /></Field>
        <Field label="Path to the list (optional)" hint="Where the list is inside the answer, for example data.items"><Input value={f.itemsPath} onChange={set("itemsPath")} /></Field>
        <Field label="Path to the reference (optional)" hint="For example meta.id"><Input value={f.idPath} onChange={set("idPath")} /></Field>
        <Field label="Key header (optional)"><Input placeholder="X-Api-Key" value={f.keyHeader} onChange={set("keyHeader")} /></Field>
        <Field label="Key" hint={c.pull.keyLast4 ? "A key is stored. Leave empty to keep it." : undefined}><Input type="password" autoComplete="new-password" placeholder={c.pull.keyLast4 ? `••••${c.pull.keyLast4}` : ""} value={f.key} onChange={set("key")} /></Field>
      </div>
      {c.pull.lastRunAt && <p className="text-sm"><span>Last read</span> {fmtDateTime(c.pull.lastRunAt)}: <span data-no-translate>{c.pull.lastResult}</span></p>}
      <div className="flex flex-wrap justify-end gap-2">{c.pull.keyLast4 && <Button size="sm" variant="ghost" onClick={() => save(true)}>Remove the key</Button>}<Button size="sm" variant="soft" disabled={!c.pull.url} loading={busy === "pull"} icon={<RefreshCw className="size-3.5" />} onClick={read}>Read now</Button><Button size="sm" loading={busy === "pullsave"} onClick={() => save()}>Save</Button></div>
    </div>
  );
}

interface Summary { total: number; added: number; updated: number; duplicates: number; rejected: number; failed: number; errors: string[] }
function ImportJson({ p, conns }: { p: PageProps; conns: Conn[] }) {
  const { busy, run } = useAction();
  const { mutate } = useSWRConfig();
  const [conn, setConn] = useState("");
  const [r, setR] = useState<Summary | null>(null);
  const read = (f: File | undefined) => f && run("import", async () => {
    setR(null);
    if (f.size > 100 * 1024 * 1024) throw new Error("The file is larger than 100 MB. Split it into smaller files.");
    let json: unknown;
    try { json = JSON.parse(await f.text()); } catch { throw new Error("This is not a JSON file"); }
    setR(await post<Summary>(`/onboarding/${p.side}/import`, { json, connectionId: conn || null }));
    void mutate((k) => typeof k === "string" && k.startsWith("/onboarding/"));
  });
  return (
    <section className="card space-y-3 p-5">
      <div><h2 className="font-bold">Import past submissions</h2><p className="text-sm muted">A JSON file with one submission or a list, such as the website&apos;s Download JSON. Submissions already stored are skipped.</p></div>
      <div className="flex flex-wrap items-end gap-3">
        {conns.length > 0 && <Field label="Use the mapping of"><Select value={conn} onChange={(e) => setConn(e.target.value)} className="min-w-56"><option value="">Automatic matching</option>{conns.map((c) => <option key={c.id} value={c.id} data-no-translate>{c.name}</option>)}</Select></Field>}
        <label className={cx("inline-flex h-10 cursor-pointer items-center gap-2 rounded-(--radius-sm) border bg-(--surface-2) px-4 text-sm font-semibold", busy && "pointer-events-none opacity-50")}><Upload className="size-4" /><span>{busy ? "Importing…" : "Choose a JSON file"}</span><input type="file" accept=".json,application/json" className="sr-only" data-import onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ""; }} /></label>
      </div>
      {r && <div className="rounded-(--radius-sm) bg-(--surface-2) p-3 text-sm" role="status"><div className="flex flex-wrap gap-x-5 gap-y-1">{([["New", r.added], ["Updated", r.updated], ["Already stored", r.duplicates], ["Not accepted", r.rejected], ["Failed", r.failed]] as const).map(([l, n]) => <span key={l}><b className="tabular-nums">{n}</b> <span>{l}</span></span>)}</div>{r.errors.length > 0 && <ul className="mt-2 list-disc ps-5 text-xs" data-no-translate>{r.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>}</div>}
    </section>
  );
}

// ------------------------------------------------------------------ logs

interface Log { id: string; via: string; state: string; httpStatus: number | null; formRef: string | null; bytes: number; fileCount: number; attempts: number; error: string | null; submissionId: string | null; receivedAt: string; connection: string | null; canRetry: boolean; nextAttemptAt: string | null }
const STATE: Record<string, [string, "ok" | "warn" | "bad" | "info" | "neutral"]> = { RECEIVED: ["Being stored", "info"], STORED: ["Stored", "ok"], UPDATED: ["Updated", "ok"], DUPLICATE: ["Already stored", "neutral"], FAILED: ["Failed", "bad"], REJECTED: ["Refused", "warn"], TEST: ["Test", "info"] };
const VIA: Record<string, string> = { webhook: "Connected form", pull: "Scheduled pull", import: "JSON import", api: "API", link: "Shared link", browser: "Form on the website" };
export function LogsPage(p: PageProps) {
  const start = useSearchParams().get("state") ?? "";
  const [state, setState] = useState(STATE[start] ? start : "");
  const [page, setPage] = useState(1);
  const { data, error, mutate } = useApi<Paged<Log>>(`/onboarding/${p.side}/logs?page=${page}${state ? `&state=${state}` : ""}`, { refreshInterval: 30_000 });
  const { busy, run } = useAction();
  const toast = useToast();
  const retry = (id: string) => run(id, async () => { const r = await post<{ state: string; error: string | null }>(`/onboarding/${p.side}/logs/${id}/retry`); toast(r.state === "FAILED" ? { tone: "bad", text: r.error ?? "It failed again" } : { tone: "ok", text: "Stored" }); void mutate(); });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm muted">Every delivery is written here before anything else happens. Failed ones are tried again automatically.</p><div className="flex items-center gap-2"><Select aria-label="State" className="w-auto! min-w-40" value={state} onChange={(e) => { setState(e.target.value); setPage(1); }}><option value="">Any state</option>{Object.entries(STATE).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</Select>{state && <Button size="sm" variant="ghost" aria-label="Clear filters" icon={<X className="size-4" />} onClick={() => setState("")} />}</div></div>
      {error ? <Empty title="The list could not be loaded" text={errorText(error)} /> : !data ? <Skeleton className="h-64" /> : !data.items.length ? <div className="card"><Empty icon={<ScrollText className="size-6" />} title="No deliveries" text="Deliveries from connected forms, pulls and imports appear here." /></div> : (
        <div className="card overflow-hidden"><div className="overflow-x-auto"><table className="tbl text-sm"><thead><tr>{["Received", "Via", "State", "HTTP", "Reference", "Size", "Files", "Attempts", ""].map((h, i) => <th key={i}>{h}</th>)}</tr></thead><tbody>{data.items.map((l) => (
          <tr key={l.id}><td className="whitespace-nowrap">{fmtDateTime(l.receivedAt)}</td><td><div>{VIA[l.via] ?? l.via}</div>{l.connection && <div className="text-xs muted" data-no-translate>{l.connection}</div>}</td><td><Badge tone={STATE[l.state]?.[1] ?? "neutral"}>{STATE[l.state]?.[0] ?? l.state}</Badge>{l.error && <div className="mt-1 max-w-72 break-words text-xs text-(--bad)" data-no-translate>{l.error}</div>}</td><td className="tabular-nums">{l.httpStatus ?? "—"}</td><td data-no-translate>{l.submissionId ? <Link className="font-semibold underline" href={sideUrl(p, l.submissionId)}>{l.formRef ?? "Open"}</Link> : l.formRef ?? "—"}</td><td className="whitespace-nowrap">{fmtSize(l.bytes)}</td><td className="tabular-nums">{l.fileCount}</td><td className="tabular-nums">{l.attempts}</td><td className="text-end">{l.canRetry && <Button size="sm" variant="soft" loading={busy === l.id} icon={<RefreshCw className="size-3.5" />} onClick={() => retry(l.id)}>Retry</Button>}</td></tr>))}</tbody></table></div><Pager {...data} onPage={setPage} /></div>
      )}
    </div>
  );
}
