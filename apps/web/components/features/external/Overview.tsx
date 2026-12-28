"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, BadgeCheck, Plus, RefreshCw } from "lucide-react";
import { Button, Empty, Item, Skeleton, Stagger, errorText } from "@/components/ui";
import { fmtDateTime, timeAgo } from "@/lib/format";
import { canDo, useApi, useMe } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { CompanyMark } from "../logos/Mark";
import { eventText, type Event } from "./events";
import { FEATURE_OF, Head, HeadButton, HeadFigure, WORDS, type SideKey } from "./kit";

interface Side { total: number; active: number; suspended: number; pending: number; expired: number; expiring: number; requests: number; quotations: number; decided: number; open: number; completed?: number; shortlisted?: number; approved?: number }
interface Data { clients: Side | null; vendors: Side | null; waiting: number; recent: Event[] }

/** The start page of External Workspace Management: both kinds of workspaces with their figures. */
export function ExternalOverview() {
  const { data: me } = useMe(), { data: d, error, mutate } = useApi<Data>("/external/overview", { refreshInterval: 60_000 }), router = useRouter();
  if (!d) return error ? <Empty title="The workspaces could not be loaded" text={errorText(error)} action={<Button icon={<RefreshCw className="size-4" />} onClick={() => void mutate()}>Try again</Button>} /> : <div className="space-y-5"><Skeleton className="h-40" /><div className="grid gap-5 lg:grid-cols-2"><Skeleton className="h-96" /><Skeleton className="h-96" /></div></div>;
  const sides = (["clients", "vendors"] as const).filter((k) => d[k]);
  return (
    <div className="space-y-6">
      <Head side="both" title="External Workspace Management" text="Clients and vendors work in portals of their own. Their accounts are separate from your team, and each company sees only its own work." actions={d.waiting > 0 && <HeadButton solid icon={<BadgeCheck />} onClick={() => router.push(`${APP}/external/releases`)}>{d.waiting === 1 ? "1 item waits for approval" : `${d.waiting} items wait for approval`}</HeadButton>} />
      <Stagger className="grid items-start gap-6 xl:grid-cols-2">{sides.map((k) => <SideCard key={k} k={k} s={d[k]!} create={canDo(me, FEATURE_OF[k], "create")} />)}</Stagger>
      <section className="xw-panel p-5 sm:p-6"><h2 className="text-lg font-extrabold">What happened last</h2>{d.recent.length ? <EventList rows={d.recent} /> : <Empty title="Nothing has happened yet" text="Invitations, sign-ins, requests and answers appear here." />}</section>
    </div>
  );
}

function SideCard({ k, s, create }: { k: SideKey; s: Side; create: boolean }) {
  const w = WORDS[k], list = (state?: string) => `${APP}/external/${k}${state ? `?state=${state}` : ""}`, router = useRouter();
  const rows: [string, number, string][] = k === "clients"
    ? [["Suspended", s.suspended, list("SUSPENDED")], ["Pending invitations", s.pending, list("PENDING")], ["RFQs received", s.requests, `${list()}?sort=work`], ["Quotations sent", s.quotations, list()], ["Quotations accepted", s.decided, list()], ["Pending client approvals", s.open, list()], ["Completed projects", s.completed ?? 0, list()]]
    : [["Pending invitations", s.pending, list("PENDING")], ["RFQs distributed", s.requests, `${list()}?sort=work`], ["Quotations received", s.quotations, list()], ["Quotations pending", s.open, list()], ["Shortlisted vendors", s.shortlisted ?? 0, list()], ["Approved vendors", s.approved ?? 0, list()], ["Awarded projects", s.decided, list()]];
  return (
    <Item className="xw-panel overflow-hidden">
      <Head side={k} title={<span className="flex items-center gap-3"><w.icon aria-hidden className="size-7 shrink-0" /><span className="min-w-0">{w.title}</span></span>} text={w.text}><HeadFigure value={s.total} label={k === "clients" ? "Total client workspaces" : "Total vendor workspaces"} onClick={() => router.push(list())} /><HeadFigure value={s.active} label="Active" onClick={() => router.push(list("ACTIVE"))} />{s.expiring > 0 && <HeadFigure value={s.expiring} label="Expire within 30 days" />}</Head>
      <ul className="divide-y px-2 py-2">{rows.map(([l, n, href]) => <li key={l}><Link href={href} className="group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm hover:bg-(--surface-2)"><span className="min-w-0 flex-1 font-semibold">{l}</span><b className="text-lg tabular-nums">{n}</b><ArrowRight aria-hidden className="size-4 shrink-0 muted transition-transform group-hover:translate-x-0.5 rtl:rotate-180" /></Link></li>)}</ul>
      <div className="flex flex-wrap gap-2 border-t p-4">{create && <Link href={`${list()}/new`}><Button icon={<Plus className="size-4" />}>{w.create}</Button></Link>}<Link href={list()}><Button variant="outline">All workspaces</Button></Link></div>
    </Item>
  );
}

export function EventList({ rows, plain }: { rows: Event[]; /** Inside one workspace the company is known */ plain?: boolean }) {
  return <ol className="mt-3 divide-y">{rows.map((e) => <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 text-sm">{!plain && e.workspace && <CompanyMark name={e.workspace.company} />}<div className="min-w-0 flex-1 basis-60"><p><b>{eventText(e)}</b></p><p className="text-xs muted" data-no-translate>{[e.by, !plain && e.workspace?.company, eventAbout(e)].filter(Boolean).join(", ")}</p></div>{!plain && e.workspace && <Link className="text-xs font-bold text-(--accent) hover:underline" href={`${APP}/external/${e.workspace.side === "CLIENT" ? "clients" : "vendors"}/${e.workspace.id}`}>Open</Link>}<time className="text-xs muted" dateTime={e.at} title={fmtDateTime(e.at)}>{timeAgo(e.at)}</time></li>)}</ol>;
}
const eventAbout = (e: Event) => { const d = e.details as Record<string, unknown>; return [d.bid ?? d.award ?? d.ref, d.username, d.code].filter((x): x is string => typeof x === "string").join(" "); };
