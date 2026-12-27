"use client";
import Link from "next/link";
import { ArrowDown, ArrowRight, Check, Route } from "lucide-react";
import { type OrgRole, type StageState } from "@sampbidx/core";
import { Button, Skeleton } from "@/components/ui";
import { cx } from "@/lib/format";
import { canUse, useMe } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { Failed } from "../ops/Work";
import { useQuery } from "../ops/bits";
import { Faces, Hero, HeroLink, Panel, ROLE_TONE, ROLES, RoleTag, StageIcon, StatePill, useLive, type Mini } from "./kit";

interface Team { bid: { id: string; ref: string; title: string } | null; people: { role: OrgRole; people: (Mini & { title: string | null; team: string | null })[] }[]; stages: { key: string; name: string; icon: string; tone: string; row: number; next: { name: string }[]; optional: boolean; state?: StageState; activities: { key: string; label: string; roles: OrgRole[]; people: Mini[]; done: boolean | null }[] }[] }
/** The work passes from lane to lane: who does what, and to whom it goes on. For a single bid with the people who really did it. */
export function Coordination() {
  const { data: me } = useMe(); const { q, set } = useQuery(); const { data: d, error } = useLive<Team>(`/process/coordination${q.bid ? `?bid=${encodeURIComponent(q.bid)}` : ""}`);
  if (!d) return <div className="gd space-y-6">{error ? <><Failed e={error} />{q.bid && <Button variant="outline" onClick={() => set({ bid: undefined })}>Show the general picture</Button>}</> : <><Skeleton className="h-44" /><Skeleton className="h-96" /></>}</div>;
  const who = new Map(d.people.map((p) => [p.role, p.people]));
  return <div className="gd space-y-6"><Hero title="Who works with whom" text={d.bid ? undefined : "How the work passes from one person to the next, from the first request to the handover."} aside={!d.bid && canUse(me, "rfqs") ? <HeroLink href={`${APP}/guide/bids`} icon={Route}>See it for one bid</HeroLink> : undefined}>{d.bid && <p className="mt-2 text-sm text-white/90"><Link className="font-bold underline" href={`${APP}/guide/bids/${d.bid.id}`} data-no-translate>{d.bid.ref} · {d.bid.title}</Link></p>}</Hero>
    {d.bid && <Button variant="outline" onClick={() => set({ bid: undefined })}>Show the general picture</Button>}
    {!d.bid && <Panel title="The people behind the roles"><div className="grid gap-4 md:grid-cols-3">{ROLES.map((r) => <div key={r} className="min-w-0 rounded-2xl border p-4" style={{ borderTop: `4px solid ${ROLE_TONE[r]}` }}><RoleTag role={r} n={who.get(r)?.length ?? 0} /><ul className="mt-3 space-y-2">{(who.get(r) ?? []).slice(0, 6).map((p) => <li key={p.id}><Faces people={[p]} names /></li>)}</ul>{(who.get(r)?.length ?? 0) > 6 && <Link href={`${APP}/guide/people`} className="mt-3 inline-block text-sm font-bold text-(--d1) hover:underline">Show everybody</Link>}{!who.get(r)?.length && <p className="text-sm muted">Nobody you can see</p>}</div>)}</div></Panel>}
    <section className="gd-panel p-4 sm:p-6"><h2 className="mb-5 text-lg font-extrabold">How the work is passed on</h2>
      <ol className="space-y-2">{d.stages.map((s, i) => <li key={s.key}>
        <div className="grid gap-4 rounded-2xl border p-4 md:grid-cols-[13rem_minmax(0,1fr)]" style={{ borderInlineStart: `5px solid ${s.tone}` }}><div className="flex min-w-0 items-start gap-3"><span className="gd-tile size-9" style={{ ["--tone" as string]: s.tone }}><StageIcon icon={s.icon} className="size-[1.1rem]" /></span><div className="min-w-0 space-y-1.5"><h3 className="font-extrabold leading-tight">{s.name}</h3>{s.state && <StatePill state={s.state} small />}</div></div>
          <ul className="grid gap-2.5 grid-cols-[repeat(auto-fill,minmax(min(100%,14rem),1fr))]">{s.activities.map((a) => <li key={a.key} className={cx("min-w-0 rounded-xl bg-(--surface-2) p-3", a.done === false && "opacity-80")}><div className="flex items-start gap-1.5 text-sm font-semibold leading-snug">{a.done && <Check aria-label="Done" className="mt-0.5 size-4 shrink-0 text-(--ok)" />}<span className="min-w-0">{a.label}</span></div><div className="mt-2">{d.bid ? <Faces people={a.people} size={22} names /> : <span className="flex flex-wrap gap-1">{a.roles.map((r) => <RoleTag key={r} role={r} />)}</span>}</div></li>)}</ul></div>
        {i < d.stages.length - 1 && <div className="flex items-center justify-center gap-2 py-1.5 text-xs muted">{d.stages[i + 1].row === s.row ? <span className="font-semibold">at the same time</span> : <><ArrowDown aria-hidden className="size-4 text-(--d1)" /><span>goes on to</span> <b className="text-(--text)">{(s.next.length ? s.next : [d.stages[i + 1]]).map((n) => n.name).join(", ")}</b></>}</div>}</li>)}</ol></section>
    <Link href={`${APP}/guide/roles`} className="inline-flex items-center gap-1.5 text-sm font-bold text-(--d1) hover:underline"><span>All responsibilities by role</span><ArrowRight aria-hidden className="size-4 rtl:rotate-180" /></Link>
  </div>;
}
