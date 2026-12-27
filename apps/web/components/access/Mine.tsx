"use client";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { CirclePlus, KeyRound } from "lucide-react";
import { actionInfo, type AccessAction } from "@sampbidx/core";
import { Badge, Button, Field, Modal, PageHeader, Skeleton, Textarea, errorText, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { FeatureIcon } from "@/lib/icons";
import { cx, fmtDateTime, timeAgo } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Role } from "@/lib/people";
import { Until } from "./Editor";
import { REQUEST_STATE } from "./Watch";
import { ACTION_ICON, AccessPill, Ring, RolePill, type Module, type State } from "./kit";

interface Mine { role: Role; primary: boolean; administrator: { name: string; email: string } | null; modules: Module[]; features: { key: string; name: string; description: string; icon: string; module: string; actions: AccessAction[]; now: State }[]; requests: { id: string; feature: string; featureName: string; actions: AccessAction[]; reason: string; until: string | null; status: "PENDING" | "APPROVED" | "DECLINED" | "CANCELLED"; decisionNote: string | null; createdAt: string }[] }

/** Everybody: what I may use, until when, and asking for more. */
export function MyAccess() {
  const ask = useSearchParams().get("ask"); const { data, mutate } = useApi<Mine>("/access/mine"); const [on, setOn] = useState<string | null>(ask); const toast = useToast();
  if (!data) return <Skeleton className="h-96" />;
  const f = data.features.find((x) => x.key === on); const waiting = new Set(data.requests.filter((r) => r.status === "PENDING").map((r) => r.feature));
  return (
    <div>
      <PageHeader title="My access" subtitle="What you may use in SampBidx. If you need more, ask here: your administrator is told at once." actions={<RolePill role={data.role} primary={data.primary} />} />
      {data.administrator && <p className="mb-5 text-sm"><span className="muted">Your administrator</span> <b data-no-translate>{data.administrator.name}</b> · <a className="text-(--accent)" href={`mailto:${data.administrator.email}`} data-no-translate>{data.administrator.email}</a></p>}
      {data.requests.length > 0 && <section className="card mb-6 p-4"><h2 className="mb-2 font-bold">My requests</h2><ul className="divide-y text-sm">{data.requests.slice(0, 10).map((r) => <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5"><Badge tone={REQUEST_STATE[r.status][1]}>{REQUEST_STATE[r.status][0]}</Badge><b>{r.featureName}</b><span className="min-w-32 flex-1 truncate muted" data-no-translate>{r.decisionNote ?? r.reason}</span><span className="text-xs muted">{timeAgo(r.createdAt)}</span>{r.status === "PENDING" && <Button size="sm" variant="ghost" onClick={async () => { try { await post(`/access/requests/${r.id}/cancel`); await mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Withdraw</Button>}</li>)}</ul></section>}
      <div className="grid items-start gap-4 lg:grid-cols-2">{data.modules.map((m) => { const fs = data.features.filter((x) => x.module === m.key); const n = fs.filter((x) => x.now.actions.length).length; return fs.length ? (
        <section key={m.key} className="card p-4"><div className="mb-3 flex items-center gap-3"><Ring on={n} of={fs.length} size={40} /><h2 className="flex items-center gap-2 font-bold"><FeatureIcon name={m.icon} className="size-4 text-(--accent)" />{m.name}</h2></div>
          <ul className="space-y-1.5">{fs.map((x) => { const full = x.now.actions.length === x.actions.length; return <li key={x.key} className={cx("flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm", !x.now.actions.length && "bg-(--surface-2)/50")}><span className="min-w-36 flex-1"><b className={cx(!x.now.actions.length && "muted")}>{x.name}</b>{x.now.until && <span className="block text-xs text-(--warn)"><span>Until</span> {fmtDateTime(x.now.until)}</span>}</span><AccessPill feature={x.key} s={x.now} />{!data.primary && !full && (waiting.has(x.key) ? <Badge tone="warn">Asked</Badge> : <button type="button" className="inline-flex items-center gap-1 text-xs font-bold text-(--accent)" onClick={() => setOn(x.key)}><CirclePlus className="size-3.5" />Ask</button>)}</li>; })}</ul></section>) : null; })}</div>
      {f && !waiting.has(f.key) && !data.primary && f.now.actions.length < f.actions.length && <Ask f={f} onClose={() => setOn(null)} onDone={() => { setOn(null); void mutate(); }} />}
    </div>
  );
}
function Ask({ f, onClose, onDone }: { f: Mine["features"][number]; onClose: () => void; onDone: () => void }) {
  const missing = f.actions.filter((a) => !f.now.actions.includes(a)); const [want, setWant] = useState<AccessAction[]>(missing.includes("view") ? ["view"] : missing.slice(0, 1)); const [reason, setReason] = useState(""); const [timed, setTimed] = useState(false); const [until, setUntil] = useState<string | undefined>(); const [busy, setBusy] = useState(false); const toast = useToast();
  const send = async () => { setBusy(true); try { await post("/access/requests", { feature: f.key, actions: [...new Set([...f.now.actions, ...want])], reason, until: timed ? until : undefined }); toast({ tone: "ok", text: "Sent. Your administrator is told." }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(false); } };
  return (
    <Modal open onClose={onClose} title="Ask for access" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button icon={<KeyRound className="size-4" />} loading={busy} disabled={!want.length || reason.trim().length < 3 || (timed && !until)} onClick={send}>Send request</Button></>}>
      <p className="text-sm font-bold">{f.name}</p><p className="mb-4 text-sm muted">{f.description}</p>
      <div className="mb-4 flex flex-wrap gap-1.5">{missing.map((a) => { const I = ACTION_ICON[a]; const on = want.includes(a); return <button key={a} type="button" aria-pressed={on} title={actionInfo(f.key, a).text} onClick={() => setWant(on ? want.filter((x) => x !== a) : [...want, a])} className={cx("inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-bold", on ? "border-transparent bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-(--accent-ink)" : "muted")}><I className="size-3.5" />{actionInfo(f.key, a).name}</button>; })}</div>
      <Field label="What do you need it for?"><Textarea className="min-h-20" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <label className="mt-4 flex items-center gap-2 text-sm font-semibold"><input type="checkbox" className="size-4 accent-(--accent)" checked={timed} onChange={(e) => setTimed(e.target.checked)} />Only for a limited time</label>{timed && <Until value={until} onChange={setUntil} />}
    </Modal>
  );
}
