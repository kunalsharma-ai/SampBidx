"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { motion } from "motion/react";
import { ArrowRight, BadgeCheck, BellRing, Building2, CirclePlus, ClipboardSignature, Cloud, FileInput, FileSpreadsheet, Gem, LayoutDashboard, PieChart, Plus, ScrollText, Sparkles, UserX, Users, type LucideIcon } from "lucide-react";
import { Empty, Skeleton, errorText } from "@/components/ui";
import { canDo, canUse, useMe } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { countryNames, useQuery } from "../ops/bits";
import { DeskTabs, Figure } from "../desk/kit";
import { Bars, ChartCard } from "../desk/charts";
import { ClientWays, ClientWaiting, ClientsHub, useOverview } from "../clients/ClientsHub";
import { CLIENT_SOURCES } from "@sampbidx/core";
import { AllAlerts } from "./Alerts";
import { coverStyle, Scene } from "./Cover";
import { Portfolio } from "./Portfolio";

const Wait = () => <Skeleton className="h-96" />; const AllPapers = dynamic(() => import("./Papers").then((m) => m.AllPapers), { loading: Wait }); const ClientSources = dynamic(() => import("../clients/ClientSources").then((m) => m.ClientSources), { loading: Wait }); const AllContacts = dynamic(() => import("./AllContacts").then((m) => m.AllContacts), { loading: Wait }); const Submissions = dynamic(() => import("./Submissions").then((m) => m.Submissions), { loading: Wait });
type Tab = "overview" | "clients" | "forms" | "sources" | "contacts" | "papers" | "opportunities" | "alerts";
/** The one place for everything about clients: the list, new submissions, SampForce, imports, people, agreements, opportunities and alerts. */
export function ClientDashboard() {
  const { data: me } = useMe(); const { q, replace } = useQuery(); const { data: o, error, mutate } = useOverview(); if (error && !o) return <Empty title="Clients are not available" text={errorText(error)} />; if (!me) return <Wait />;
  const forms = canUse(me, "client_onboarding"); const intel = canUse(me, "client_intelligence"); const tabs: { key: Tab; label: string; icon: React.ReactNode; count?: number }[] = [{ key: "overview", label: "Overview", icon: <LayoutDashboard className="size-4" /> }, { key: "clients", label: "All clients", icon: <Building2 className="size-4" />, count: o?.total }, ...(forms ? [{ key: "forms" as const, label: "Form submissions", icon: <ClipboardSignature className="size-4" />, count: o?.form?.waiting }] : []), { key: "sources", label: "SampForce and imports", icon: <Cloud className="size-4" /> }, ...(canUse(me, "client_contacts") ? [{ key: "contacts" as const, label: "Contacts", icon: <Users className="size-4" /> }] : []), ...(canUse(me, "client_documents") ? [{ key: "papers" as const, label: "Agreements", icon: <ScrollText className="size-4" /> }] : []), ...(intel ? [{ key: "opportunities" as const, label: "Opportunities", icon: <PieChart className="size-4" /> }] : []), { key: "alerts", label: "Alerts", icon: <BellRing className="size-4" /> }];
  const tab = tabs.find((t) => t.key === q.tab)?.key ?? "overview"; const go = (t: Tab) => replace(t === "overview" ? {} : { tab: t }); const edit = canDo(me, "clients", "create") || canDo(me, "clients", "edit");
  const links: [string, string, LucideIcon, boolean][] = [["New client", "/clients/new", Plus, edit], ["Import clients", "/clients/import", FileSpreadsheet, canDo(me, "client_import", "import")], ["New bid", "/bids/new", CirclePlus, canDo(me, "bids", "create")], ["Client intelligence", "/clients/intelligence", Gem, intel]];
  return <div className="p360 desk-client space-y-6"><header className="p360-cover" style={coverStyle("royal")}><Scene /><div className="flex flex-col items-start gap-5 p-6 md:p-8"><div className="max-w-xl"><h1 className="text-3xl font-extrabold tracking-tight md:text-4xl">Client Dashboard</h1><p className="mt-2 text-sm text-white/90">Everything about your clients in one place. Choose a client to open its full profile.</p></div><div className="flex flex-wrap gap-2">{links.filter((l) => l[3]).map(([l, href, I], i) => <Link key={href} href={`${APP}${href}`} className="p360-act" data-main={!i || undefined}><I className="size-4" />{l}</Link>)}</div></div></header>
    <DeskTabs tabs={tabs} value={tab} onChange={go} />
    <motion.div key={tab} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>{tab === "overview" ? <Overview go={go} intel={intel} o={o} changed={() => void mutate()} /> : tab === "clients" ? <ClientsHub embedded /> : tab === "forms" ? <Submissions onDone={() => void mutate()} /> : tab === "sources" ? <ClientSources /> : tab === "contacts" ? <AllContacts /> : tab === "papers" ? <AllPapers side="clients" /> : tab === "opportunities" ? <Portfolio side="clients" /> : <AllAlerts side="clients" />}</motion.div></div>;
}
function Overview({ go, intel, o, changed }: { go: (t: Tab) => void; intel: boolean; o: ReturnType<typeof useOverview>["data"]; changed: () => void }) {
  if (!o) return <Wait />; const list = (q: Record<string, string>) => `${APP}/dashboards/clients?${new URLSearchParams({ tab: "clients", ...q })}`; 
  return <div className="space-y-6"><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">{([["Clients", o.total, Building2, "var(--v1)", "clients"], ["New this month", o.addedThisMonth, Sparkles, "var(--v3)", "clients"], ["From SampForce", o.bySource.SAMPFORCE, Cloud, "var(--v7)", "sources"], ["From the client form", o.bySource.FORM, FileInput, "var(--v6)", o.form ? "forms" : "sources"], ["Waiting for review", o.form?.waiting ?? null, BadgeCheck, "var(--v4)", "forms"], ["No contact yet", o.noContact, UserX, "var(--v2)", "clients"]] as [string, number | null, LucideIcon, string, Tab][]).filter((x) => x[1] !== null).map(([l, n, I, tone, t]) => <Figure key={l} label={l} value={n!} icon={<I className="size-4" />} tone={tone} onClick={() => go(t)} />)}</div>
    <ClientWays onPick={() => go("clients")} onSources={() => go("sources")} /><ClientWaiting onDone={changed} />
    <AllAlerts side="clients" short />
    <div className="grid grid-cols-1 gap-5 *:min-w-0 lg:grid-cols-2 xl:grid-cols-3"><ChartCard title="How clients reach you" note="A client that came in more than one way counts in each."><Bars color="var(--v3)" rows={CLIENT_SOURCES.filter((s) => o.bySource[s.key]).map((s) => ({ key: s.key, label: s.label, value: o.bySource[s.key] }))} /></ChartCard><ChartCard title="Industries"><Bars color="var(--v1)" rows={o.industries.slice(0, 7).map((x) => ({ key: x.value, label: x.value, value: x.count }))} /></ChartCard><ChartCard title="Countries"><Bars color="var(--v7)" rows={o.countries.slice(0, 7).map((x) => ({ key: x.value, label: countryNames([x.value]), value: x.count }))} /></ChartCard></div>
    {intel && <Portfolio side="clients" short />}<Link href={list({})} className="inline-flex items-center gap-1.5 text-sm font-bold text-(--accent)">Open the full client list<ArrowRight className="size-4 rtl:rotate-180" /></Link></div>;
}
