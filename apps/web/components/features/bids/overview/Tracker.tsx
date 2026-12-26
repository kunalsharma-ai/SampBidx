"use client";
import { useState } from "react";
import { BadgeCheck, Banknote, Check, ClipboardCheck, Clock3, Handshake, Inbox, FilePlus2, MailCheck, MessageSquareReply, Microscope, Paperclip, PhoneCall, Route, ScanSearch, SkipForward, TriangleAlert, Trophy, UserCheck, type LucideIcon } from "lucide-react";
import { STEP_STATE_LABEL, type JourneyKey } from "@sampbidx/core";
import { Badge } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { Card, Fact, Facts, span, TONE, when } from "./parts";
import type { Bid360, Step } from "./types";

const ICON: Record<JourneyKey, LucideIcon> = { received: Inbox, created: FilePlus2, assigned: UserCheck, specs: ScanSearch, feasibility: Microscope, prepared: Banknote, review: ClipboardCheck, approved: BadgeCheck, sent: MailCheck, followup: PhoneCall, response: MessageSquareReply, negotiation: Handshake, outcome: Trophy };
const TONES = { done: "ok", active: "accent", pending: "neutral", delayed: "bad", skipped: "neutral" } as const;

/** The way of the bid. Only recorded steps are done; one that nobody recorded is open or was skipped. */
export function Tracker({ d, i }: { d: NonNullable<Bid360["progress"]>; i: number }) {
  const current = d.steps.find((s) => ["active", "delayed"].includes(s.state)) ?? [...d.steps].reverse().find((s) => s.state === "done") ?? d.steps[0];
  const [key, setKey] = useState<JourneyKey | null>(null); const s = d.steps.find((x) => x.key === key) ?? current; const count = (x: Step["state"]) => d.steps.filter((y) => y.state === x).length;
  return (
    <Card id="progress" title="Bid progress" note="Every step comes from a record of this bid." icon={Route} color={TONE.progress} i={i} actions={<><Badge tone="ok"><Check className="size-3" />{count("done")} <span>completed</span></Badge>{count("delayed") > 0 && <Badge tone="bad"><TriangleAlert className="size-3" />{count("delayed")} <span>delayed</span></Badge>}{count("skipped") > 0 && <Badge><SkipForward className="size-3" />{count("skipped")} <span>skipped</span></Badge>}</>}>
      <div className="flex items-center gap-3"><div className="b3-bar flex-1" role="progressbar" aria-label="Bid progress" aria-valuenow={d.percent} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${d.percent}%` }} /></div><b className="text-sm tabular-nums">{d.percent}%</b></div>
      <ol className="b3-steps">
        {d.steps.map((x) => { const I = x.state === "done" ? Check : x.state === "skipped" ? SkipForward : x.state === "delayed" ? TriangleAlert : ICON[x.key];
          return <li key={x.key} data-on={x.state === "done" ? "" : undefined}><button type="button" className="b3-step" data-s={x.state} aria-pressed={x.key === s.key} onClick={() => setKey(x.key)}>
            <span className="b3-dot"><I className="size-4" aria-hidden /></span>
            <span className="min-w-0"><span className="b3-wrap block text-[0.78rem] font-bold leading-snug">{x.label}</span><span className="sr-only">{STEP_STATE_LABEL[x.state]}</span><span className="block text-[0.7rem] leading-snug muted">{x.state === "done" && x.at ? <span data-no-translate>{fmtDate(x.at)}</span> : <span>{STEP_STATE_LABEL[x.state]}</span>}</span>
              {x.person && <span className="b3-more block text-[0.7rem] muted" data-no-translate>{x.person.name}</span>}</span>
          </button></li>; })}
      </ol>
      <div className="b3-box" aria-live="polite">
        <div className="mb-3 flex flex-wrap items-center gap-2"><h3 className="font-extrabold">{s.label}</h3><Badge tone={TONES[s.state]}>{STEP_STATE_LABEL[s.state]}</Badge>{s.late && <Badge tone="warn"><Clock3 className="size-3" />Finished after its deadline</Badge>}{s.times > 1 && <Badge tone="info">{s.times} <span>times</span></Badge>}</div>
        <Facts col={150}>
          <Fact l="Responsible" own none={["pending", "active", "delayed"].includes(s.state) ? "Pending" : "Not recorded"}>{s.person?.name}</Fact>
          <Fact l={s.state === "active" || s.state === "delayed" ? "Started" : "Date and time"} none={s.state === "skipped" ? "Skipped" : "Pending"}>{when(s.at)}</Fact>
          <Fact l="Since the step before">{span(s.minutes)}</Fact>
          {s.due && s.state !== "done" && s.state !== "skipped" && <Fact l="Due">{when(s.due)}</Fact>}
          <Fact l="Attachments" none="None">{s.files > 0 && <span className="inline-flex items-center gap-1"><Paperclip className="size-3.5" />{s.files}</span>}</Fact>
          <Fact l="Comment" none="None" wide={!!s.note && s.note.length > 60}>{s.note}</Fact>
        </Facts>
      </div>
    </Card>
  );
}
