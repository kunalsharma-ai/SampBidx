"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight, BadgePercent, Banknote, Gift, Handshake, Medal, Target, UsersRound } from "lucide-react";
import type { BiPage, Drill } from "@sampbidx/core";
import { useApi, useMe } from "@/lib/hooks";
import { cx } from "@/lib/format";
import { Groups } from "../bi/BiView";
import { Records } from "../bi/Records";
import { BASE, can, Face, Hero, HubPage, hubQuery, Notice, Part, RangeLine, RankMark, useHub, useHubQuery } from "./kit";
import type { Board } from "./Leaderboard";

const AREAS = [["people", "people", "Employee performance", "All figures of every person, with the full history", UsersRound, "rp_people"], ["ownership", "ownership", "Business ownership", "Who holds which client, and every handover", Handshake, "rp_ownership"], ["money", "revenue", "Revenue & business tracking", "Invoices and payments, entered once", Banknote, "rp_revenue"], ["commission", "commissions", "Commission", "Worked out, approved and paid step by step", BadgePercent, "rp"], ["incentive", "incentives", "Incentives & rewards", "Programs, milestones and rewards", Gift, "rp"], ["target", "targets", "Targets & goals", "What is reached and what is still missing", Target, "rp"]] as const;

/** What the figures mean and which rates are missing. */
export function PageNotes({ p }: { p: BiPage }) {
  const { data: me } = useMe(); return <>{p.ratesMissing.length > 0 && <Notice tone="warn" text={`Amounts in ${p.ratesMissing.join(", ")} are not in the totals because no exchange rate is stored.`} href={me?.level === "super" ? "/app/settings/currency" : undefined} link="Add exchange rates" />}{p.hidden.length > 0 && <p className="text-sm muted">Amounts are not shown because your access does not include selling prices.</p>}</>;
}
export function Overview() {
  const h = useHubQuery(); const { data: me } = useMe(); const { data: c } = useHub(); const query = hubQuery(h.q); const { data: p, error, mutate } = useApi<BiPage>(h.ready ? `/performance/overview?${query}` : null); const { data: b } = useApi<Board>(h.ready && c?.rankings.on ? `/performance/leaderboard?board=overall&${hubQuery(h.q, ["ownerId"])}` : null); const [drill, setDrill] = useState<Drill | null>(null); const top = (b?.items ?? []).filter((x) => x.rank !== null).slice(0, 3);
  return <HubPage area="overview" view="overview" h={h} error={error} ready={!!p} hero={<Hero area="overview" title="Performance overview" text="Who brings business, what it is worth and what has really been paid. Every figure opens its bids." line={p && <RangeLine label={p.range.label} range={{ from: p.range.first, to: p.range.last }} currency={p.top.some((k) => k.unit === "money") ? p.currency : undefined} />} kpis={p?.top} currency={p?.currency} loading={!error && !p} open={setDrill} />}>
    {p && <div className="space-y-10"><PageNotes p={p} />
      {!c?.see.people && !c?.me && c && <Notice text="Your account is not linked to a person in the Relationship Owner Directory yet, so there are no figures of your own. Ask a Super Admin to link it." />}
      {top.length > 0 && <Part title="Leading at the moment" note={`${b!.boardName}, ${b!.label.toLowerCase()}${b!.final ? ", final" : ""}`} actions={<Link href={`${BASE}/leaderboard`} className="inline-flex items-center gap-1.5 text-sm font-bold text-(--d1) hover:underline"><Medal className="size-4" />Open the leaderboard</Link>}><div className="grid gap-3 sm:grid-cols-3">{top.map((x) => <div key={x.ownerId} className="desk-panel hub-card flex min-w-0 items-center gap-3 p-4"><RankMark rank={x.rank} size={38} /><Face name={x.name} photo={x.photoUrl} size={46} /><div className="min-w-0 flex-1"><b className="block truncate" data-no-translate>{x.name}</b><span className="text-sm muted">{x.score?.toFixed(1)} points</span></div></div>)}</div></Part>}
      <Groups p={p} foot={`${p.name} · ${p.range.label}`} open={setDrill} />
      <Part title="Go deeper"><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{AREAS.filter(([, , , , , f]) => can(me, f)).map(([a, path, t, d, I]) => <Link key={a} href={`${BASE}/${path}`} className={cx("desk-panel hub-card group flex items-center gap-4 p-4", `hub-${a}`)}><span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-[linear-gradient(135deg,var(--ink1),var(--ink2))] text-(--glow)"><I className="size-6" /></span><span className="min-w-0 flex-1"><b className="block leading-tight">{t}</b><span className="text-sm muted">{d}</span></span><ArrowRight className="size-4 shrink-0 text-(--d1) transition group-hover:translate-x-1 rtl:rotate-180" /></Link>)}</div></Part>
    </div>}
    {drill && <Records base="/performance" section="overview" drill={drill} query={query} onClose={() => setDrill(null)} onChanged={() => void mutate()} />}</HubPage>;
}
