"use client";
import Link from "next/link";
import { useState } from "react";
import { GitBranch, Route, Settings2, ShieldCheck, Split, Undo2, UserRoundCheck } from "lucide-react";
import { STAGE_STATE, type StageState } from "@sampbidx/core";
import { Badge, Select, Skeleton } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { canUse, useMe } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { Failed } from "../ops/Work";
import { Hero, HeroLink, Panel, RoleTag, StatePill, useLive, type Guide, type GuideFlow, type GuideStage } from "./kit";
import { StageMap } from "./Map";
import { StageWindow } from "./Stage";

export const scopeText = (f: Pick<GuideFlow, "isDefault" | "scope">) => [...f.scope.industries, ...f.scope.services, ...f.scope.categories].join(", ");
const ROUNDS: [typeof Split, string, string][] = [
  [Split, "Side by side", "Stages above each other can happen at the same time. The next stage waits for those that were started."], [Undo2, "Back for changes", "A returned quotation goes back to the person who prepared it. After a revision, costing, approval and submission run again as the next round."],
  [ShieldCheck, "Approval", "Nobody approves their own work, except a Super Admin where the bidding rules allow it."], [UserRoundCheck, "Another person", "A bid can be given to somebody else at any time. What was done before stays with the person who did it."], [GitBranch, "An early end", "A bid can be cancelled, declined or put on hold. Stages it never reached are shown as skipped, never as completed."],
];

/** The process of the organisation, with the number of bids that stand in each stage now. */
export function Flow() {
  const { data: me } = useMe(); const { data: g, error } = useLive<Guide>("/process/guide"); const [pick, setPick] = useState(""), [open, setOpen] = useState<GuideStage | null>(null);
  if (!g) return <div className="gd space-y-6">{error ? <Failed e={error} /> : <><Skeleton className="h-44" /><Skeleton className="h-96" /></>}</div>;
  const f = g.workflows.find((w) => w.id === pick) ?? g.workflows.find((w) => w.isDefault) ?? g.workflows[0]; const see = canUse(me, "rfqs"); const stages = f.stages.map((s) => ({ ...s, mine: s.roles.includes(g.mine) || s.activities.some((a) => a.roles.includes(g.mine)) }));
  return <div className="gd space-y-6">
    <Hero title="From the request to the project" text="Every stage a bid goes through in your organisation. Open a stage to see who does what, what is needed and what comes next." aside={<>{see && <HeroLink href={`${APP}/guide/bids`} icon={Route}>Follow a bid</HeroLink>}{canUse(me, "process_config") && <HeroLink href={`${APP}/guide/settings`} icon={Settings2}>Workflow settings</HeroLink>}</>} />
    <section className="gd-panel p-4 sm:p-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3"><div className="min-w-0"><h2 className="text-xl font-extrabold leading-tight">{f.name}</h2><p className="mt-1 text-sm muted">{f.isDefault ? <span>For every bid without a workflow of its own.</span> : <><span>For</span> <span data-no-translate>{scopeText(f)}</span></>}{f.version > 0 && <> <span>Version</span> <span className="tabular-nums">{f.version}</span>{f.since && <>, <span>since</span> {fmtDate(f.since)}</>}.</>}</p></div>
        {g.workflows.length > 1 && <div className="w-full sm:w-72"><Select aria-label="Workflow" value={f.id ?? ""} onChange={(e) => setPick(e.target.value)}>{g.workflows.map((w) => <option key={w.id ?? ""} value={w.id ?? ""}>{w.name}</option>)}</Select></div>}</div>
      <StageMap stages={stages} label="Stages of the process" onOpen={(s) => setOpen(s)} body={(s) => <span className="flex flex-wrap items-center gap-1.5">{s.roles.map((r) => <RoleTag key={r} role={r} />)}{s.optional && <Badge>Optional</Badge>}{!!s.now && <span className="ms-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-extrabold text-[#2b1d00]" style={{ background: "#ffcf3f" }}><span className="tabular-nums">{s.now}</span><span>here now</span></span>}{!!s.late && <StatePill small state="delayed" label={`${s.late} delayed`} />}</span>} />
      <p className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 border-t pt-4 text-xs muted"><span className="inline-flex items-center gap-2"><span aria-hidden className="h-4 w-1 rounded-full bg-(--d1)" /><span>A coloured edge marks a stage you take part in.</span></span>{see && <span>Numbers count the open bids you may see.</span>}</p>
    </section>
    <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"><Panel title="When a bid does not go straight on"><ul className="space-y-4">{ROUNDS.map(([I, t, x]) => <li key={t} className="flex items-start gap-3"><I aria-hidden className="mt-0.5 size-5 shrink-0 text-(--d1)" /><div className="min-w-0"><h3 className="font-bold">{t}</h3><p className="text-sm muted">{x}</p></div></li>)}</ul></Panel>
      <Panel title="What the states mean"><ul className="space-y-2.5">{(["pending", "active", "waiting", "delayed", "blocked", "rejected", "done", "skipped"] as StageState[]).map((s) => <li key={s} className="flex flex-wrap items-center gap-x-3 gap-y-1"><StatePill state={s} /><span className="min-w-0 flex-1 text-sm muted">{STATE_TEXT[s]}</span></li>)}</ul></Panel></div>
    {open && <StageWindow stage={open} all={f.stages} onClose={() => setOpen(null)} />}
  </div>;
}
export const STATE_TEXT: Record<keyof typeof STAGE_STATE, string> = { pending: "The stages before it are still open.", active: "Somebody is working on it.", waiting: "An approver has to decide.", delayed: "The deadline or time limit has passed.", blocked: "On hold, or somebody recorded what is in the way.", rejected: "Sent back with a comment.", done: "Recorded in SampBidx, with name and time.", skipped: "Left out, or not needed for this bid." };
