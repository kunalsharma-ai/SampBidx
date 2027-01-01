"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowUpRight, ExternalLink, FileText, Images, Inbox, LayoutDashboard, SearchCheck, MailWarning, Settings2 } from "lucide-react";
import { SITE_KINDS } from "@sampbidx/core";
import { Badge, Button, PageHeader, Skeleton, Tabs, errorText, useToast } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { Content, openPreview } from "./Content";
import { Enquiries } from "./Enquiries";
import { MediaLibrary } from "./Media";
import { Seo } from "./Seo";
import { SiteSettings } from "./Settings";
import { SITE_API, type Overview } from "./types";

type Tab = "overview" | "content" | "media" | "enquiries" | "seo" | "settings";
/** Everything the public website shows, managed without code. */
export function WebsiteConsole() {
  const p = useSearchParams(), router = useRouter(), toast = useToast(), tab = (["overview", "content", "media", "enquiries", "seo", "settings"].includes(p.get("tab") ?? "") ? p.get("tab") : "overview") as Tab;
  const go = (t: Tab, more: Record<string, string> = {}) => router.replace(`/console/website?${new URLSearchParams({ tab: t, ...more })}`, { scroll: false });
  const { data: o, mutate } = useApi<Overview>(SITE_API), fresh = o?.enquiries.NEW ?? 0;
  const label = (I: typeof Inbox, t: string, n?: number) => <span className="inline-flex items-center gap-2"><I className="size-4" />{t}{!!n && <Badge tone="accent">{n}</Badge>}</span>;
  return (
    <div>
      <PageHeader title="Public website" subtitle="Pages, Help Centre, enquiries, plans on show, colours and search engines." actions={<><a href={o?.origin ?? "/"} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-(--radius-sm) border px-4 text-sm font-semibold hover:border-(--accent)"><ExternalLink className="size-4" />Open website</a><Button icon={<ArrowUpRight className="size-4" />} onClick={() => openPreview().catch((e) => toast({ tone: "bad", text: errorText(e) }))}>Preview drafts</Button></>} />
      <div className="mb-5"><Tabs value={tab} onChange={(t) => go(t)} tabs={[{ key: "overview", label: label(LayoutDashboard, "Overview") }, { key: "content", label: label(FileText, "Content") }, { key: "media", label: label(Images, "Pictures") }, { key: "enquiries", label: label(Inbox, "Enquiries", fresh) }, { key: "seo", label: label(SearchCheck, "Search engines") }, { key: "settings", label: label(Settings2, "Settings") }]} /></div>
      {tab === "overview" && (o ? <Start o={o} go={go} /> : <Skeleton className="h-96" />)}
      {tab === "content" && <Content kind={p.get("kind") ?? "SECTION"} onKind={(k) => go("content", { kind: k })} first={p.get("edit")} overview={o} refresh={() => void mutate()} />}
      {tab === "media" && <MediaLibrary />}
      {tab === "enquiries" && <Enquiries first={p.get("open")} refresh={() => void mutate()} />}
      {tab === "seo" && <Seo origin={o?.origin ?? ""} go={go} />}
      {tab === "settings" && <SiteSettings part={p.get("part") ?? "look"} onPart={(k) => go("settings", { part: k })} refresh={() => void mutate()} />}
    </div>
  );
}

function Start({ o, go }: { o: Overview; go: (t: Tab, more?: Record<string, string>) => void }) {
  const waiting = o.kinds.reduce((n, k) => n + k.drafts + k.changed, 0), mail = !o.address ? "No address for enquiries is set. Enquiries are kept here, but nobody gets an e-mail." : !o.mailReady ? "The platform mail server is not set up. Enquiries are kept here, but no e-mail goes out." : null;
  const box = (n: number | string, t: string, f: () => void, tone = "") => <button type="button" onClick={f} className="card p-5 text-left transition hover:-translate-y-0.5"><span className={`block text-3xl font-extrabold tabular-nums ${tone}`}>{n}</span><span className="text-sm muted">{t}</span></button>;
  return (
    <div className="space-y-5">
      {mail && <div className="card flex flex-wrap items-center gap-3 border-(--warn)/60 p-4 text-sm"><MailWarning className="size-5 text-(--warn)" /><span className="min-w-0 flex-1 basis-60">{mail}</span>{o.address ? <a href="/console/email" className="font-semibold underline">Set up the mail server</a> : <button type="button" className="font-semibold underline" onClick={() => go("settings", { part: "support" })}>Set the address</button>}</div>}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {box(o.on ? "On" : "Off", o.on ? "Everybody can visit the website" : "The address opens the sign-in page", () => go("settings", { part: "pages" }), o.on ? "text-(--ok)" : "text-(--warn)")}
        {box(o.enquiries.NEW, "New enquiries", () => go("enquiries"))}
        {box(waiting, "Drafts and changes that are not published", () => go("content"))}
        {box(o.media, "Own pictures", () => go("media"))}
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {SITE_KINDS.map((k) => { const c = o.kinds.find((x) => x.key === k.key)!; return <button key={k.key} type="button" onClick={() => go("content", { kind: k.key })} className="card p-5 text-left transition hover:-translate-y-0.5"><span className="flex items-baseline justify-between gap-3"><b>{k.many}</b><span className="text-xl font-extrabold tabular-nums">{c.published}</span></span><span className="mt-1 block text-sm muted">{k.text}</span><span className="mt-3 flex flex-wrap gap-1.5">{c.drafts > 0 && <Badge tone="warn">{`${c.drafts} drafts`}</Badge>}{c.changed > 0 && <Badge tone="info">{`${c.changed} changed`}</Badge>}{c.hidden > 0 && <Badge>{`${c.hidden} hidden`}</Badge>}{c.archived > 0 && <Badge>{`${c.archived} archived`}</Badge>}</span></button>; })}
      </div>
    </div>
  );
}
