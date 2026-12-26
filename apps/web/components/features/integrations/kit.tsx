"use client";
import "./hub.css";
import Link from "next/link";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Braces, Building2, FileInput, FileSpreadsheet, Loader2, Store } from "lucide-react";
import { CONNECTION_STATES, isLive, type ConnectionState } from "@sampbidx/core";
import { AppMark, AppWordmark, glowOf } from "@/components/brand/AppBrand";
import { Badge } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { SAMP_APPS, sampApp, type SampApp } from "@/lib/apps";
import { cx } from "@/lib/format";

export const HUB = "/app/integrations";
export type AppKey = "sampforce" | "samptrek" | "sampconnect" | "client_form" | "vendor_form" | "api";
export interface Card {
  key: AppKey; name: string; kind: "app" | "form" | "api"; state: ConnectionState; lastSuccessAt: string | null; lastFailureAt: string | null; lastError: string | null; lastTestedAt?: string | null;
  received: number; synced: number; pending: number; failed: number; configured: boolean; prepared?: boolean; canConfigure: boolean; canSync: boolean; organisation?: string | null; sandbox?: boolean;
}
export interface OverviewData { cards: Card[]; canConfigure: boolean; totals: { connected: number; awaiting: number; errors: number; received: number; synced: number; pending: number; failed: number; lastSuccessAt: string | null } }
export const useOverview = () => useApi<OverviewData>("/integration-hub/overview", { refreshInterval: 30_000 });

/** What each application is for, in plain words. */
export const ABOUT: Record<AppKey, { path: string; purpose: string; what: string; how: string; inbound: string[]; outbound: string[]; flow: "in" | "out" | "both" }> = {
  sampforce: { path: "sampforce", flow: "both", purpose: "Clients and requests from sales become bids here.", what: "Clients, requests, their files and deadlines arrive. The status of the bid goes back, never a price.", how: "SampForce sends each change at once. A synchronization also reads what changed.", inbound: ["Clients", "Requests", "Files", "Deadlines"], outbound: ["Bid status", "Bid number"] },
  samptrek: { path: "samptrek", flow: "both", purpose: "Won bids become projects, and their progress shows here.", what: "A won and approved bid goes out once. Project status, dates and progress come back.", how: "The bid is sent when it is won, or when somebody releases it. SampTrek reports each change.", inbound: ["Project status", "Progress", "Dates", "Closure"], outbound: ["Won bids", "Client", "Specifications"] },
  sampconnect: { path: "sampconnect", flow: "both", purpose: "Conversations about bids, clients and vendors.", what: "Names of your people and the titles of records. Messages stay in SampConnect and are not copied.", how: "A chat opens from the record, already signed in.", inbound: ["New message notices"], outbound: ["People", "Record titles"] },
  client_form: { path: "client-form", flow: "in", purpose: "New clients fill in the form and wait for your review.", what: "Every answer, the signed agreements and the documents.", how: "The form on your website sends each submission straight to SampBidx.", inbound: ["Answers", "Agreements", "Documents"], outbound: [] },
  vendor_form: { path: "vendor-form", flow: "in", purpose: "New vendors apply, and approved ones can be used at once.", what: "Services, countries, capacity, bank details and documents.", how: "The form on your website sends each submission straight to SampBidx.", inbound: ["Answers", "Agreements", "Documents"], outbound: [] },
  api: { path: "api", flow: "in", purpose: "Any other system can send clients, vendors and requests.", what: "Only the kinds of records you allow for each key.", how: "The other system calls SampBidx with its own key.", inbound: ["Clients", "Vendors", "Requests"], outbound: [] },
};
export const hrefOf = (k: AppKey) => `${HUB}/${ABOUT[k].path}`;

export function AppLogo({ app, size = 48, tone, still, className }: { app: AppKey | "sampbidx" | "import"; size?: number; tone?: string; /** For long lists */ still?: boolean; className?: string }) {
  const own = sampApp(app), dot = tone && <span className={cx("ih-dot", tone)} />, Icon = { client_form: Building2, vendor_form: Store, api: Braces, import: FileSpreadsheet }[app as string] ?? FileInput;
  if (own) return <AppMark app={own} size={size} tile still={still} className={className}>{dot}</AppMark>;
  return (
    <span className={cx("ih-logo", className)} style={{ width: size, height: size, borderRadius: size * 0.28 }}>
      <Icon style={{ width: size * 0.46, height: size * 0.46 }} aria-hidden />
      {dot}
    </span>
  );
}

export function StateBadge({ state, className }: { state: ConnectionState; className?: string }) {
  const s = CONNECTION_STATES[state];
  return <Badge tone={s.tone} className={className}>{state === "SYNCING" && <Loader2 className="size-3 animate-spin" />}<span>{s.label}</span></Badge>;
}
export const toneOf = (s: ConnectionState) => CONNECTION_STATES[s].tone as string;

/** SampBidx in the middle, everything connected around it. Dots move only where a tested connection exists, in the direction the data goes. */
export function FlowBoard({ cards }: { cards: Card[] }) {
  const pick = (keys: AppKey[]) => keys.map((k) => cards.find((c) => c.key === k)).filter((c): c is Card => !!c);
  const left = pick(["sampforce", "client_form", "vendor_form"]), right = pick(["samptrek", "sampconnect", "api"]), y = (i: number, n: number) => ((i + 0.5) / n) * 100;
  const line = (c: Card, i: number, n: number, side: "l" | "r") => {
    const a = side === "l" ? 16 : 84, m = side === "l" ? 34 : 66, d = `M ${a} ${y(i, n)} C ${m} ${y(i, n)}, ${m} 50, 50 50`, live = isLive(c.state), f = ABOUT[c.key].flow, color = toneOf(c.state) === "ok" ? "var(--ok)" : toneOf(c.state) === "warn" ? "var(--warn)" : "var(--accent-3)";
    return <g key={c.key}><path d={d} className={cx("ih-line", !live && "off")} />{live && f !== "out" && <path d={d} className="ih-flow" stroke={color} />}{live && f !== "in" && <path d={d} className="ih-flow back" stroke="var(--accent)" transform="translate(0 2.4)" opacity={0.75} />}</g>;
  };
  const node = (c: Card) => (
    <Link key={c.key} href={hrefOf(c.key)} className="ih-node" title={c.name}>
      <AppLogo app={c.key} size={56} tone={toneOf(c.state)} />
      <span className="ih-name"><b className="block text-[0.7rem] leading-tight wrap-anywhere max-[359px]:text-[0.62rem] sm:text-xs">{c.name}</b><span className="hidden text-[0.68rem] leading-tight muted sm:block">{CONNECTION_STATES[c.state].label}</span></span>
    </Link>
  );
  return (
    <div className="ih-board" role="group" aria-label="How the applications are connected">
      <div className="relative pb-9"><svg className="ih-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>{left.map((c, i) => line(c, i, left.length, "l"))}{right.map((c, i) => line(c, i, right.length, "r"))}</svg>
      <div className="relative grid min-h-[20rem] grid-cols-[32%_36%_32%] sm:min-h-[23rem]">
        <div className="grid items-center justify-items-center" style={{ gridTemplateRows: `repeat(${Math.max(1, left.length)}, minmax(0, 1fr))` }}>{left.map(node)}</div>
        <div className="grid place-items-center"><div className="ih-node"><AppLogo app="sampbidx" size={92} className="ih-core" /><b className="ih-name text-sm">SampBidx</b></div></div>
        <div className="grid items-center justify-items-center" style={{ gridTemplateRows: `repeat(${Math.max(1, right.length)}, minmax(0, 1fr))` }}>{right.map(node)}</div>
      </div></div>
      <div className="relative flex flex-wrap justify-center gap-x-5 gap-y-1 border-t px-4 py-2.5 text-xs muted"><span className="flex items-center gap-1.5"><i className="h-1 w-5 rounded-full bg-(--ok)" /><span>Data arriving</span></span><span className="flex items-center gap-1.5"><i className="h-1 w-5 rounded-full bg-(--accent)" /><span>Data going out</span></span><span className="flex items-center gap-1.5"><i className="w-5 border-t-2 border-dotted" /><span>Not connected</span></span></div>
    </div>
  );
}

/** All applications of the family. One that can be connected but was not given to this organisation is left out, like everywhere else. */
export function AppFamily({ cards }: { cards: Card[] }) {
  const open = (a: SampApp) => cards.find((c) => c.key === a), shown = SAMP_APPS.filter((a) => !(a in ABOUT) || open(a));
  return (
    <section className="card p-5">
      <Head title="The Sampledge applications" text="One family, made to work together. The ones you can connect to SampBidx open with a click." />
      <div className="app-family mt-4">{shown.map((a, i) => { const c = open(a), style = { ...glowOf(a), "--wait": `${i * 0.45}s` } as CSSProperties, logo = <AppWordmark app={a} height={58} />; return c ? <Link key={a} href={hrefOf(c.key)} className="app-plate" style={style} data-family={a}>{logo}</Link> : <div key={a} className="app-plate" style={style} data-family={a}>{logo}</div>; })}</div>
    </section>
  );
}

export function Metric({ label, value, tone }: { label: string; value: ReactNode; tone?: "bad" | "warn" }) {
  return <div className="min-w-0"><div className={cx("text-lg font-extrabold tabular-nums leading-tight", tone === "bad" && "text-(--bad)", tone === "warn" && "text-(--warn)")}>{value}</div><div className="hyphens-auto text-[0.7rem] leading-tight muted">{label}</div></div>;
}

export function Tags({ list }: { list: string[] }) { return <span className="flex flex-wrap gap-1.5">{list.map((x) => <Badge key={x}>{x}</Badge>)}</span>; }

/** What happens, which data and how: the same three answers for every application. */
export function Explain({ app }: { app: AppKey }) {
  const a = ABOUT[app];
  return (
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-4 text-sm">
      <div><dt className="mb-1 font-bold">What it does</dt><dd className="hyphens-auto muted">{a.purpose}</dd></div>
      <div><dt className="mb-1 font-bold">Which data</dt><dd className="hyphens-auto muted">{a.what}</dd></div>
      <div><dt className="mb-1 font-bold">How it works</dt><dd className="hyphens-auto muted">{a.how}</dd></div>
    </dl>
  );
}
export function Head({ icon, title, text, actions }: { icon?: ReactNode; title: string; text?: string; actions?: ReactNode }) {
  return <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex min-w-0 items-start gap-3">{icon && <span className="mt-0.5 text-(--accent)">{icon}</span>}<div className="min-w-0"><h2 className="font-bold">{title}</h2>{text && <p className="text-sm muted">{text}</p>}</div></div>{actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}</div>;
}
/** Dialogs of a card open above the whole page: a card moves when the pointer is on it, and would carry its dialog along. */
export function OnTop({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<Element | null>(null);
  useEffect(() => setHost(document.querySelector(".ws") ?? document.body), []);
  return host && createPortal(children, host);
}
