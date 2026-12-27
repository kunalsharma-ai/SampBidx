"use client";
import Link from "next/link";
import { CalendarClock, CircleCheckBig, Hourglass, PartyPopper } from "lucide-react";
import { Empty, Skeleton, Tabs } from "@/components/ui";
import { cx, fmtDateTime } from "@/lib/format";
import { useMe } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { Failed } from "../ops/Work";
import { useQuery } from "../ops/bits";
import { BidCard, bidPath, Hero, HeroFigure, Panel, useLive, type BidRow } from "./kit";

export interface MyWork { counts: { me: number; others: number; done: number }; me: BidRow[]; others: BidRow[]; done: BidRow[]; followUps: { id: string; nextAction: string; dueAt: string; rfq: { id: string; ref: string; title: string } | null }[] }
/** Where assigned work stands: what waits for me, what waits for somebody else, and what was finished lately. */
export function WhereIsMyWork() {
  const { data: me } = useMe(); const { q, set } = useQuery(); const { data: w, error } = useLive<MyWork>("/process/work"); if (!w) return <div className="gd space-y-6">{error ? <Failed e={error} /> : <><Skeleton className="h-44" /><Skeleton className="h-96" /></>}</div>;
  const tab = (["me", "others", "done"].includes(q.show) ? q.show : w.counts.me || !w.counts.others ? "me" : "others") as "me" | "others" | "done"; const list = w[tab]; const late = w.me.filter((b) => b.delayed).length;
  const none = { me: ["Nothing waits for you", "Work given to you and decisions you have to make appear here by themselves."], others: ["Nothing of yours lies with somebody else", "Bids you handed in, or that wait for a client or vendor, appear here with the person who acts next."], done: ["Nothing finished in the last 30 days", "Bids of yours that were won, lost or closed appear here."] }[tab];
  return <div className="gd space-y-6"><Hero title="Where is my work?" text="What you have to do now, and where everything else you work on is waiting."><div className="mt-5 grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3"><HeroFigure value={w.counts.me} label="wait for you" /><HeroFigure value={late} label="of them delayed" /><HeroFigure value={w.counts.others} label="wait for somebody else" /><HeroFigure value={w.followUps.length} label="open follow-ups" href={`${APP}/follow-up-tasks`} /></div></Hero>
    <Tabs value={tab} onChange={(v) => set({ show: v })} tabs={[{ key: "me", label: <span><span>Waits for me</span> <b className="tabular-nums">{w.counts.me}</b></span> }, { key: "others", label: <span><span>With somebody else</span> <b className="tabular-nums">{w.counts.others}</b></span> }, { key: "done", label: <span><span>Finished lately</span> <b className="tabular-nums">{w.counts.done}</b></span> }]} />
    {list.length ? <><div className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))]">{list.map((b, i) => <BidCard key={b.id} b={b} me={me?.id} i={i} />)}</div>{w.counts[tab] > list.length && <p className="text-sm muted"><span>Shown</span> <span className="tabular-nums">{list.length} / {w.counts[tab]}</span>. <Link className="font-bold text-(--d1) hover:underline" href={`${APP}/guide/bids?view=active`}>Search all bids</Link></p>}</> : <Panel title={none[0]}><Empty icon={tab === "me" ? <PartyPopper /> : tab === "others" ? <Hourglass /> : <CircleCheckBig />} title={none[0]} text={none[1]} /></Panel>}
    {w.followUps.length > 0 && <Panel title="My next follow-ups" action={<Link href={`${APP}/follow-up-tasks`} className="text-sm font-bold text-(--d1) hover:underline">All follow-ups</Link>}><ul className="divide-y">{w.followUps.slice(0, 8).map((f) => { const over = +new Date(f.dueAt) < Date.now(); return <li key={f.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm"><CalendarClock aria-hidden className={cx("size-4 shrink-0", over ? "text-(--bad)" : "text-(--d1)")} /><span className="min-w-0 flex-1 font-semibold" data-no-translate>{f.nextAction}</span>{f.rfq && <Link href={bidPath(f.rfq.id)} className="font-mono text-xs font-bold text-(--d1) hover:underline" data-no-translate>{f.rfq.ref}</Link>}<span className={cx("text-xs", over && "font-bold text-(--bad)")}>{fmtDateTime(f.dueAt)}</span></li>; })}</ul></Panel>}
  </div>;
}
