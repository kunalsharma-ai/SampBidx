"use client";
import Link from "next/link";
import { useMemo } from "react";
import useSWRInfinite from "swr/infinite";
import { ArrowRightLeft, FileInput, History, MessageSquareReply } from "lucide-react";
import { Button, Empty, PageHeader, Skeleton } from "@/components/ui";
import { fetcher } from "@/lib/api";
import { cx, fmtDate, fmtDateTime, timeAgo } from "@/lib/format";
import { useQuery } from "./ops/bits";
import { Failed } from "./ops/Work";

type Item = { id: string; kind: "received" | "stage" | "vendor"; at: string; ref: string; title: string; link: string; text: string; by: string | null; note: string | null };
type Page = { items: Item[]; vendors: boolean; more: boolean };
const KINDS = { received: { label: "New bids", icon: FileInput, color: "#7c5cff" }, stage: { label: "Progress", icon: ArrowRightLeft, color: "#ea7317" }, vendor: { label: "Vendor answers", icon: MessageSquareReply, color: "#0d9488" } } as const;

/** What happened lately to the bids a person can open. */
export function RecentActivity({ base }: { base: string }) {
  const { q, set } = useQuery(); const kind = q.kind && q.kind in KINDS ? q.kind : "";
  const { data, error, size, setSize, isValidating } = useSWRInfinite<Page>((i: number, prev: Page | null) => (prev && !prev.more ? null : `/dashboard/activity?${new URLSearchParams({ ...(kind ? { kind } : {}), ...(i ? { page: String(i) } : {}) })}`), fetcher as (p: string) => Promise<Page>, { revalidateOnFocus: false, refreshInterval: 60_000 });
  const days = useMemo(() => {
    const out = new Map<string, Item[]>(); const seen = new Set<string>();
    for (const i of (data ?? []).flatMap((p) => p.items)) { if (seen.has(i.id)) continue; seen.add(i.id); const d = fmtDate(i.at); out.set(d, [...(out.get(d) ?? []), i]); }
    return [...out];
  }, [data]);
  const more = !!data?.at(-1)?.more; const shown = (Object.keys(KINDS) as (keyof typeof KINDS)[]).filter((k) => k !== "vendor" || data?.[0]?.vendors);
  return (
    <div>
      <PageHeader title="Recent activity" subtitle="New bids, progress and vendor answers on the bids you can open, newest first." />
      <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Kind of activity">{["", ...shown].map((k) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => set({ kind: k || undefined })} className={cx("rounded-full border px-4 py-1.5 text-sm font-semibold transition-colors", kind === k ? "border-(--accent) bg-(--accent) text-(--accent-ink)" : "bg-(--surface-solid) hover:border-(--accent)")}>{k ? KINDS[k as keyof typeof KINDS].label : "Everything"}</button>)}</div>
      {error && !data ? <Failed e={error} /> : !data ? <Skeleton className="h-96" /> : !days.length ? <div className="card"><Empty icon={<History className="size-7" />} title="No activity yet" text="New bids, status changes and vendor answers appear here." /></div> : (
        <div className="space-y-6">
          {days.map(([d, items]) => <section key={d}><h2 className="mb-2 text-sm font-bold muted">{d}</h2><ol className="card divide-y overflow-hidden">{items.map((i) => { const K = KINDS[i.kind]; return (
            <li key={i.id}><Link href={`${base}${i.link}`} className="flex items-start gap-3 px-4 py-3 text-sm transition-colors hover:bg-(--surface-2) md:items-center md:px-5">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl text-white" style={{ background: K.color }}><K.icon className="size-4" /></span>
              <span className="min-w-0 flex-1">
                <span className="block">{i.kind === "vendor" ? <><b data-no-translate>{i.by ?? "Vendor"}</b> <span>{i.text === "declined" ? "declined the request" : "sent a costing"}</span></> : i.kind === "received" ? <b>New bid</b> : <><span>Moved to</span> <b>{i.text}</b></>} <span className="whitespace-nowrap font-mono text-xs muted">{i.ref}</span></span>
                <span className="block truncate text-xs muted" data-no-translate>{[i.title, i.kind === "vendor" ? null : i.by, i.note].filter(Boolean).join(" · ")}</span>
              </span>
              <time dateTime={i.at} title={fmtDateTime(i.at)} className="shrink-0 text-xs muted">{timeAgo(i.at)}</time>
            </Link></li>); })}</ol></section>)}
          {more && <div className="text-center"><Button variant="soft" loading={isValidating} onClick={() => setSize(size + 1)}>Show older activity</Button></div>}
        </div>
      )}
    </div>
  );
}
