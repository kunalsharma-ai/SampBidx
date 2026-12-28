"use client";
import { useState } from "react";
import { Save, Trash2 } from "lucide-react";
import { CRITERIA, SCORE_WEIGHTS, type Criterion, type ScoreWeights } from "@sampbidx/core";
import { Badge, Button, Field, Input, ToggleRow } from "@/components/ui";
import { del, patch, post } from "@/lib/api";
import { zoneHint } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { fromLocal, nowLocal, toLocal, useAct } from "../ops/bits";
import { FormSetup, planOf, Reminders } from "./FormSetup";
import { Notice } from "./portal/Notice";
import type { Space } from "./types";

interface Templates { own: { id: string; name: string; weights: ScoreWeights; isDefault: boolean }[]; ready: { name: string; weights: ScoreWeights }[] }
/** The rules of one request: deadline, form, reminders and how quotations are scored. */
export function SettingsTab({ s, change }: { s: Space; change: (n: Space) => void }) {
  const [due, setDue] = useState(toLocal(s.deadline)); const [form, setForm] = useState(s.form); const [plan, setPlan] = useState(planOf(s.reminders)); const [free, setFree] = useState(s.revisions === "FREE"); const [w, setW] = useState<ScoreWeights>(s.scoring.weights); const [name, setName] = useState(s.scoring.name); const [save, setSave] = useState(""); const [std, setStd] = useState(false); const { act, busy } = useAct(); const { data: t, mutate } = useApi<Templates>("/vendor-quotes/templates");
  const over = ["AWARDED", "CANCELLED"].includes(s.status), edit = s.rights.ask && !over; const answered = s.rows.some((x) => x.requestId === s.id && x.versions.length); const sum = Object.values(w).reduce((a, b) => a + b, 0); const put = (key: string, body: object, ok: string) => act(key, async () => change(await patch<Space>(`/vendor-quotes/${s.id}`, body)), ok);
  const all = t ? [...t.own, ...t.ready.map((r) => ({ ...r, id: "", isDefault: false }))] : []; const same = (a: ScoreWeights) => (Object.keys(CRITERIA) as Criterion[]).every((k) => a[k] === w[k]);
  return (
    <div className="grid items-start gap-5 xl:grid-cols-2">
      <div className="min-w-0 space-y-5">
        <section className="vq-panel space-y-4 p-5"><h2 className="text-lg font-extrabold">Deadline and reminders</h2><Field label="Quotation needed by" hint={zoneHint()}><Input type="datetime-local" min={nowLocal()} disabled={!edit} value={due} onChange={(e) => setDue(e.target.value)} /></Field><Reminders value={plan} onChange={setPlan} disabled={!edit} /><ToggleRow disabled={!edit} label="Vendors may send new versions without asking, until the deadline" checked={free} onChange={setFree} />{edit && <Button loading={busy === "d"} icon={<Save className="size-4" />} onClick={() => put("d", { ...(due !== toLocal(s.deadline) ? { deadline: fromLocal(due) } : {}), reminders: plan, revisions: free ? "FREE" : "ON_REQUEST" }, "Saved")}>Save</Button>}</section>
        <section className="vq-panel space-y-4 p-5"><h2 className="text-lg font-extrabold">What vendors fill in</h2>{answered && <Notice tone="info">Vendors have answered already. The questions stay the same, so that every quotation can be compared.</Notice>}<FormSetup value={form} onChange={setForm} disabled={!edit || answered} />{edit && !answered && <Button loading={busy === "f"} icon={<Save className="size-4" />} onClick={() => put("f", { form }, "The form is saved")}>Save form</Button>}</section>
      </div>
      {s.rights.compare && <section className="vq-panel space-y-4 p-5"><h2 className="text-lg font-extrabold">How quotations are scored</h2><p className="text-sm muted">The weights say how much each criterion counts. They do not need to add up to 100.</p>
        {all.length > 0 && <div className="flex flex-wrap gap-2">{all.map((x) => <span key={`${x.id}${x.name}`} className="inline-flex items-center"><Button size="sm" variant={same(x.weights) ? "primary" : "outline"} disabled={!s.rights.scoring} onClick={() => { setW(x.weights); setName(x.name); }}><span>{x.name}</span>{x.isDefault && <Badge>Standard</Badge>}</Button>{x.id && s.rights.scoring && <Button size="sm" variant="ghost" className="!px-2" aria-label={`Delete ${x.name}`} title="Delete" loading={busy === x.id} icon={<Trash2 className="size-3.5" />} onClick={() => act(x.id, async () => mutate(await del<Templates>(`/vendor-quotes/templates/${x.id}`), { revalidate: false }), "Template deleted")} />}</span>)}</div>}
        <ul className="space-y-4">{(Object.keys(CRITERIA) as Criterion[]).map((k) => <li key={k}><div className="mb-1 flex items-baseline justify-between gap-3 text-sm"><b>{CRITERIA[k].name}</b><span className="shrink-0 tabular-nums"><b>{w[k]}</b> <span className="text-xs muted">{sum ? Math.round((w[k] / sum) * 100) : 0}%</span></span></div><input type="range" min={0} max={100} step={5} disabled={!s.rights.scoring} aria-label={`Weight of ${CRITERIA[k].name}`} className="w-full accent-(--vq-2)" value={w[k]} onChange={(e) => { setW({ ...w, [k]: Number(e.target.value) }); setName("For this request"); }} /><p className="text-xs muted">{CRITERIA[k].text}</p></li>)}</ul>
        {s.rights.scoring && <><div className="flex flex-wrap gap-2"><Button loading={busy === "w"} disabled={!sum} icon={<Save className="size-4" />} onClick={() => put("w", { scoring: { name, weights: w } }, "The score was worked out again")}>Use for this request</Button><Button variant="ghost" onClick={() => { const d = t?.own.find((x) => x.isDefault); setW(d?.weights ?? SCORE_WEIGHTS); setName(d?.name ?? "Balanced"); void put("w", { scoring: null }, "Back to the standard"); }}>Back to the standard</Button></div>
          <div className="space-y-3 border-t pt-4"><Field label="Save as a template" icon={null}><Input maxLength={80} placeholder="Name of the template" value={save} onChange={(e) => setSave(e.target.value)} /></Field><ToggleRow label="Standard for new requests" checked={std} onChange={setStd} /><Button variant="soft" disabled={save.trim().length < 2 || !sum} loading={busy === "t"} onClick={() => act("t", async () => { await mutate(await post<Templates>("/vendor-quotes/templates", { name: save, weights: w, isDefault: std }), { revalidate: false }); setSave(""); setStd(false); }, "Template saved")}>Save template</Button></div></>}
      </section>}
    </div>
  );
}
