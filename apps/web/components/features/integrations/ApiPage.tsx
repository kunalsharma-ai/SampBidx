"use client";
import Link from "next/link";
import { useState } from "react";
import { Copy, KeyRound, Pause, Play, Plus, ShieldCheck, Trash2, Webhook } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Skeleton, errorText } from "@/components/ui";
import { del, patch, post } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cx, fmtDate, timeAgo } from "@/lib/format";
import { useAction, useCopy } from "@/components/features/hub/shared";
import type { Integration } from "@/components/features/Integrations";
import { AppLogo, HUB, Head, hrefOf, type AppKey } from "./kit";

interface Key { id: string; name: string; prefix: string; scopes: string[]; enabled: boolean; expiresAt: string | null; lastUsedAt: string | null; callCount: number; createdAt: string }
const SCOPE: Record<string, [string, string]> = { clients: ["Clients", "Wait for your review under Client onboarding"], vendors: ["Vendors", "Wait for your review under Vendor onboarding"], rfqs: ["Requests", "Wait under Incoming requests until somebody makes them a bid"] };
const over = (k: Key) => !!k.expiresAt && new Date(k.expiresAt) < new Date();

/** Keys for other systems, and the webhook addresses of the built-in applications. */
export function ApiPage() {
  const { data, error, mutate } = useApi<{ address: string; items: Key[] }>("/integration-hub/keys"), { busy, run } = useAction(), copy = useCopy(), [add, setAdd] = useState(false), [fresh, setFresh] = useState<string | null>(null), [drop, setDrop] = useState<Key | null>(null);
  if (error) return <Empty title="The keys could not be loaded" text={errorText(error)} />;
  return (
    <div className="space-y-6">
      <PageHeader title="API & Webhook Management" subtitle="Let other systems send records to SampBidx, and see how the connected applications reach it." actions={<Button icon={<Plus className="size-4" />} onClick={() => setAdd(true)}>New key</Button>} />
      <section className="card overflow-hidden"><div className="space-y-4 p-5"><Head icon={<KeyRound className="size-5" />} title="Keys for other applications" text="One key for each system. It can only send the kinds of records you choose, and it can never read your data." />{data && <Field label="Address"><div className="flex gap-2"><Input readOnly className="font-mono text-xs!" value={data.address} onFocus={(e) => e.target.select()} data-no-translate /><Button variant="soft" icon={<Copy className="size-4" />} onClick={(e) => { e.preventDefault(); void copy(data.address); }}>Copy</Button></div></Field>}</div>
        {!data ? <Skeleton className="m-5 h-28" /> : !data.items.length ? <Empty icon={<KeyRound className="size-6" />} title="No keys yet" text="Create a key for each system that should send records." action={<Button onClick={() => setAdd(true)}>New key</Button>} /> : <ul className="divide-y border-t">{data.items.map((k) => (
          <li key={k.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3.5 text-sm"><div className="min-w-0 flex-1 basis-52"><b data-no-translate>{k.name}</b><code className="block text-xs muted" data-no-translate>{k.prefix}…</code></div><span className="flex flex-wrap gap-1.5">{k.scopes.map((s) => <Badge key={s}>{SCOPE[s]?.[0] ?? s}</Badge>)}</span><Badge tone={over(k) ? "bad" : k.enabled ? "ok" : "warn"}>{over(k) ? "Ended" : k.enabled ? "Active" : "Paused"}</Badge>
            <span className="text-xs muted">{k.lastUsedAt ? <><span>Last used</span> {timeAgo(k.lastUsedAt)} · <span className="tabular-nums">{k.callCount}</span> <span>calls</span></> : "Never used"}{k.expiresAt && <> · <span>until</span> {fmtDate(k.expiresAt)}</>}</span>
            <span className="flex gap-1"><Button size="sm" variant="ghost" loading={busy === k.id} icon={k.enabled ? <Pause className="size-3.5" /> : <Play className="size-3.5" />} onClick={() => run(k.id, async () => { await patch(`/integration-hub/keys/${k.id}`, { enabled: !k.enabled }); await mutate(); }, k.enabled ? "Paused. Calls are refused until you resume." : "The key works again")}>{k.enabled ? "Pause" : "Resume"}</Button><Button size="sm" variant="ghost" aria-label="Remove" icon={<Trash2 className="size-3.5" />} onClick={() => setDrop(k)} /></span></li>))}</ul>}
      </section>
      {data && <Guide address={data.address} />}
      <Webhooks />
      {add && <NewKey onClose={() => setAdd(false)} onDone={(key) => { setAdd(false); setFresh(key); void mutate(); }} />}
      <Modal open={!!fresh} onClose={() => setFresh(null)} title="The new key" footer={<Button onClick={() => setFresh(null)}>I have stored it</Button>}>{fresh && <div className="space-y-4"><p className="text-sm font-semibold">The key is shown only now. Store it in the other system and nowhere else.</p><div className="flex gap-2"><Input readOnly className="font-mono text-xs!" aria-label="Key" value={fresh} onFocus={(e) => e.target.select()} data-no-translate /><Button variant="soft" icon={<Copy className="size-4" />} onClick={() => copy(fresh)}>Copy</Button></div></div>}</Modal>
      <Modal open={!!drop} onClose={() => setDrop(null)} title="Remove this key?" footer={<><Button variant="soft" onClick={() => setDrop(null)}>Cancel</Button><Button variant="danger" loading={busy === "drop"} onClick={async () => { if (await run("drop", async () => { await del(`/integration-hub/keys/${drop?.id}`); await mutate(); }, "The key was removed")) setDrop(null); }}>Remove</Button></>}><p className="text-sm">The other system can no longer send. Everything it sent stays.</p></Modal>
    </div>
  );
}
function NewKey({ onClose, onDone }: { onClose: () => void; onDone: (key: string) => void }) {
  const [f, setF] = useState({ name: "", scopes: [] as string[], expiresAt: "" }), { busy, run } = useAction();
  return <Modal open onClose={onClose} title="New key" footer={<><Button variant="soft" onClick={onClose}>Cancel</Button><Button disabled={f.name.trim().length < 2 || !f.scopes.length} loading={busy === "new"} onClick={() => run("new", async () => onDone((await post<{ key: string }>("/integration-hub/keys", { name: f.name, scopes: f.scopes, expiresAt: f.expiresAt || null })).key))}>Create</Button></>}><div className="space-y-4"><Field label="Which application is it for?"><Input value={f.name} placeholder="Company website" onChange={(e) => setF({ ...f, name: e.target.value })} /></Field><fieldset className="space-y-2"><legend className="mb-1.5 text-[0.8rem] font-semibold">What may it send?</legend>{Object.entries(SCOPE).map(([k, [l, t]]) => <label key={k} className={cx("flex cursor-pointer items-start gap-3 rounded-(--radius-sm) border p-3 text-sm", f.scopes.includes(k) && "border-(--accent)")}><input type="checkbox" className="mt-0.5 size-4 accent-(--accent)" checked={f.scopes.includes(k)} onChange={(e) => setF({ ...f, scopes: e.target.checked ? [...f.scopes, k] : f.scopes.filter((x) => x !== k) })} /><span><b className="block">{l}</b><span className="text-xs muted">{t}</span></span></label>)}</fieldset><Field label="Works until (optional)"><Input type="date" value={f.expiresAt} onChange={(e) => setF({ ...f, expiresAt: e.target.value })} /></Field></div></Modal>;
}
function Guide({ address }: { address: string }) {
  const copy = useCopy(), text = `curl -X POST ${address}/rfqs \\\n  -H "Authorization: Bearer YOUR_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"id":"1001","title":"Coffee study","client_name":"Example Foods","contact_email":"ada@example.com","due_at":"2027-02-01T17:00:00Z","countries":["Germany"],"sample_size":500}'`;
  return (
    <details className="card group p-5"><summary className="cursor-pointer font-bold">For the developer of the other system</summary><div className="mt-4 space-y-4 text-sm">
      <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>Call</th><th>What it does</th></tr></thead><tbody>{[["GET /health", "Says whether the key works and what it may send"], ["POST /clients", "Sends a client. The same id again updates it, an identical one is not stored twice"], ["POST /vendors", "Sends a vendor, with the same rules"], ["POST /rfqs", "Sends a request. It waits until somebody makes it a bid"], ["GET /rfqs/{id}", "Tells what became of a request: waiting, accepted with its bid number, or set aside"]].map(([a, b]) => <tr key={a}><td className="whitespace-nowrap"><code data-no-translate>{a}</code></td><td>{b}</td></tr>)}</tbody></table></div>
      <div><div className="mb-2 flex items-center justify-between"><b>Example</b><Button size="sm" variant="soft" icon={<Copy className="size-3.5" />} onClick={() => copy(text)}>Copy</Button></div><pre className="scroll-thin overflow-x-auto whitespace-pre-wrap break-words rounded-(--radius-sm) bg-(--surface-2) p-4 text-xs" data-no-translate>{text}</pre></div>
      <p className="muted">Every record needs your own id. At most 120 calls a minute for each key. Fields SampBidx does not know are kept and shown as additional information.</p></div></details>
  );
}
function Webhooks() {
  const { data } = useApi<Integration[]>("/integrations"), copy = useCopy();
  return <section className="card overflow-hidden"><div className="p-5"><Head icon={<Webhook className="size-5" />} title="Webhook addresses" text="Each application sends its changes to its own address and signs them. Unsigned, old or repeated messages are refused." /></div>{!data ? <Skeleton className="m-5 h-24" /> : <ul className="divide-y border-t">{data.filter((i) => i.webhookUrl).map((i) => <li key={i.provider} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 text-sm"><AppLogo app={i.provider as AppKey} size={36} /><div className="min-w-0 flex-1 basis-60"><b>{i.name}</b><code className="block break-all text-xs muted" data-no-translate>{i.webhookUrl}</code></div>{i.config?.hasWebhookSecret ? <Badge tone="ok"><ShieldCheck className="size-3" /><span>Signed</span></Badge> : <Badge tone="warn">No signing secret yet</Badge>}<Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={() => copy(i.webhookUrl ?? "")}>Copy</Button><Link href={hrefOf(i.provider as AppKey)}><Button size="sm" variant="soft">Configure</Button></Link></li>)}</ul>}<p className="border-t px-5 py-3 text-xs muted"><span>The addresses of the onboarding forms are on their own pages:</span> <Link className="underline" href={`${HUB}/client-form`}>Client Onboarding Form</Link>, <Link className="underline" href={`${HUB}/vendor-form`}>Vendor Onboarding Form</Link></p></section>;
}
