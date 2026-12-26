"use client";
import { BellRing } from "lucide-react";
import { FOLLOW_UP_STAGES, type MailPurpose } from "@sampbidx/core";
import { Field, Input, Select, Toggle } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { useApi, useMe, canDo } from "@/lib/hooks";
import { fromLocal, toLocal } from "@/components/features/ops/bits";
import type { ComposeInfo } from "./Chain";

/** What the person chose; empty means: as the company policy says. */
export interface FollowUpPick { on: boolean | null; at: string | null; template: string | null; assigneeId: string | null }
export const NO_FOLLOW_UP: FollowUpPick = { on: null, at: null, template: null, assigneeId: null };

/** What happens after this e-mail: the next follow-up, by the company policy or changed for this once. */
export function FollowUpPanel({ info, purpose, value, onChange, templates }: { info: ComposeInfo; purpose: MailPurpose; value: FollowUpPick; onChange: (v: FollowUpPick) => void; templates: { id: string; name: string; stage?: string | null }[] }) {
  const { data: me } = useMe(); const w = info.followUp; const assign = canDo(me, "follow_up_control", "manage");
  const { data: o } = useApi<{ people: { id: string; name: string }[] }>(assign ? "/follow-up-center/options" : null);
  const usual = w.on || (!!w.open && purpose === "FOLLOW_UP"); const on = value.on ?? usual; const set = (v: Partial<FollowUpPick>) => onChange({ ...value, ...v });
  if (!canDo(me, "follow_ups", "edit")) return null;
  if (info.bid.closed) return <div className="card p-5 text-sm"><Head /><p className="mt-2 text-xs muted">No follow-up: {info.bid.closed}.</p></div>;
  return (
    <div className="card p-5" data-follow-up-panel>
      <div className="flex items-center justify-between gap-3"><Head /><Toggle checked={on} onChange={(v) => set(v === usual ? { on: null } : { on: v })} label="Plan the next follow-up" /></div>
      {!on ? <p className="mt-2 text-xs muted">No follow-up is planned after this e-mail.</p> : <div className="mt-3 space-y-3">
        <div className="rounded-(--radius-sm) bg-(--accent)/8 p-3 text-sm"><div className="text-xs muted">Next follow-up</div><b data-no-translate>{value.at || w.next ? fmtDateTime(value.at ?? w.next) : "—"}</b><div className="mt-0.5 text-xs muted"><span>{w.modeLabel}</span></div></div>
        {w.open && <p className="text-xs muted">{purpose === "FOLLOW_UP" ? "This e-mail counts as the planned follow-up. The next one is planned from today." : "The planned follow-up is replaced, so nothing is sent twice."}</p>}
        <p className="text-xs muted">{w.rule ? <>Rule: <b data-no-translate>{w.rule}</b></> : w.version ? <>Company policy, version {w.version}</> : "Company policy"} · <span>up to {w.max} follow-ups</span></p>
        {w.mayChangeDate && <Field label="Another date and time" hint={w.maxDaysLater ? `At most ${w.maxDaysLater} days later than planned` : undefined}><Input type="datetime-local" value={toLocal(value.at)} onChange={(e) => set({ at: fromLocal(e.target.value) })} /></Field>}
        <Field label="E-mail for the follow-up"><Select value={value.template ?? ""} onChange={(e) => set({ template: e.target.value || null })}><option value="">As the policy says</option>{Object.entries(FOLLOW_UP_STAGES).map(([k, l]) => { const t = templates.filter((x) => (x.stage ?? "BUSINESS") === k); return t.length ? <optgroup key={k} label={l}>{t.map((x) => <option key={x.id} value={x.id.replace(/^default:/, "")}>{x.name}</option>)}</optgroup> : null; })}</Select></Field>
        {assign && o && <Field label="Responsible person"><Select value={value.assigneeId ?? ""} onChange={(e) => set({ assigneeId: e.target.value || null })}><option value="">{info.owner?.name ?? "Owner of the bid"}</option>{o.people.filter((p) => p.id !== info.owner?.id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>}
      </div>}
    </div>
  );
}
const Head = () => <div className="flex items-center gap-2 text-sm font-bold"><BellRing className="size-4 text-(--accent)" />Follow-up</div>;
