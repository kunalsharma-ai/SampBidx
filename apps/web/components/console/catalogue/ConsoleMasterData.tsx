"use client";
import Link from "next/link";
import { useState } from "react";
import { Boxes, Building2, FolderTree, ListTree, Package, PackageCheck, SlidersHorizontal, UsersRound } from "lucide-react";
import { PageHeader, Skeleton, Tabs, errorText } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { numLocale } from "@/lib/format";
import { useQuery } from "../../features/ops/bits";
import { Entries } from "./Entries";
import { Sharing } from "./Sharing";
import type { All } from "./types";

type Tab = "catalogue" | "sharing";
/** The one repository behind every bid form: the catalogue, and who gets which part. */
export function ConsoleMasterData() {
  const { q, set } = useQuery(); const tab = (["catalogue", "sharing"].includes(q.view ?? "") ? q.view : "catalogue") as Tab; const { data, error, mutate } = useApi<All>("/console/catalogue"); const [n] = useState(() => numLocale());
  const count = (k: string) => data?.entries.filter((e) => e.kind === k && e.active && !e.owner).length ?? 0;
  const tiles = [["Industries", count("INDUSTRY"), Building2, "#2563EB"], ["Products", count("PRODUCT"), Package, "#7C3AED"], ["Services", count("SERVICE"), Boxes, "#0284C7"], ["Sub-services", count("SUBSERVICE"), ListTree, "#0D9488"], ["Fields", count("FIELD"), SlidersHorizontal, "#C026D3"], ["Clients", data?.clients.length ?? 0, UsersRound, "#C2410C"]] as const;
  return (
    <div className="cat">
      <PageHeader title="Industries and services" subtitle="One complete catalogue. Each client only gets the part you share, and a change counts at once." />
      <div className="mb-6 grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3 max-[359px]:grid-cols-1">{tiles.map(([label, v, Icon, tone]) => <div key={label} className="cat-card" style={{ "--tone": tone, padding: "0.85rem" } as React.CSSProperties}><div className="flex items-center gap-3"><span aria-hidden className="cat-icon size-10"><Icon className="size-5" /></span><div className="min-w-0"><div className="text-xl font-extrabold tabular-nums leading-tight">{data ? v.toLocaleString(n) : "…"}</div><div className="text-xs font-semibold muted">{label}</div></div></div></div>)}</div>
      <div className="mb-5"><Tabs<Tab> value={tab} onChange={(view) => set({ view, kind: null })} tabs={[{ key: "catalogue", label: <span className="inline-flex items-center gap-1.5"><FolderTree className="size-4" />Catalogue</span> }, { key: "sharing", label: <span className="inline-flex items-center gap-1.5"><PackageCheck className="size-4" />Sharing with clients</span> }]} /></div>
      {error && !data ? <div className="card p-6 text-sm">{errorText(error)}</div> : !data ? <div className="space-y-3"><Skeleton className="h-14" /><Skeleton className="h-96" /></div> : tab === "sharing" ? <Sharing all={data} again={mutate} /> : <Entries all={data} again={mutate} />}
      <p className="mt-6 text-sm muted"><span>Languages, units, currencies and the other lists behind the dropdowns are opened, locked and closed in one place:</span> <Link href="/console/control?tab=master" className="font-semibold text-(--accent)">Control Center, Master Data</Link></p>
    </div>);
}
