"use client";
import { useState } from "react";
import { ArrowRight, CircleAlert, CircleCheck, ExternalLink, Info, TriangleAlert } from "lucide-react";
import type { SeoLevel, SeoPage, SeoReport } from "@sampbidx/core";
import { Badge, Skeleton, Tabs } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { cx } from "@/lib/format";
import { SITE_API } from "./types";

interface View extends SeoReport { enquiries: { landing: string; demo: number; other: number }[] }
type Go = (tab: "content" | "settings" | "enquiries", more?: Record<string, string>) => void;
const LOOK: Record<SeoLevel, [typeof Info, string, string]> = { bad: [CircleAlert, "text-(--bad)", "Must be corrected"], warn: [TriangleAlert, "text-(--warn)", "Worth correcting"], tip: [Info, "muted", "Note"] };
const Said = ({ level, text }: { level: SeoLevel; text: string }) => { const [I, tone, name] = LOOK[level]; return <li className="flex gap-2 text-sm"><I className={cx("mt-0.5 size-4 shrink-0", tone)} aria-label={name} /><span>{text}</span></li>; };
/** The services of Google and Microsoft that look at a finished page. They open with the address of this website. */
const outside = (o: string) => [
  ["Google Search Console", "Which searches show the website, and which pages Google knows", `https://search.google.com/search-console?resource_id=${encodeURIComponent(`${o}/`)}`],
  ["PageSpeed Insights", "Speed and Core Web Vitals of a page", `https://pagespeed.web.dev/analysis?url=${encodeURIComponent(o)}`],
  ["Rich Results Test", "Whether Google can read the structured data", `https://search.google.com/test/rich-results?url=${encodeURIComponent(o)}`],
  ["Bing Webmaster Tools", "The same for Bing and the services that use it", "https://www.bing.com/webmasters/"],
  ["Sitemap", "The list of pages that search engines receive", `${o}/sitemap.xml`],
];

/** Looks at every public page the way a search engine does, and says what to correct and where. */
export function Seo({ origin, go }: { origin: string; go: Go }) {
  const { data: d, error } = useApi<View>(`${SITE_API}/seo`), [show, setShow] = useState<"all" | "open">("open");
  if (error) return <div className="card p-6 text-sm">The check could not be loaded. Please reload the page.</div>;
  if (!d) return <Skeleton className="h-96" />;
  const edit = (p: SeoPage) => (p.kind && p.id ? go("content", { kind: p.kind, edit: p.id }) : go("settings", { part: "seo" })), heavy = (p: SeoPage) => p.problems.some((x) => x.level !== "tip"), rows = d.pages.filter((p) => show === "all" || heavy(p));
  const box = (n: number, t: string, tone = "") => <div className="card p-5"><span className={cx("block text-3xl font-extrabold tabular-nums", tone)}>{n}</span><span className="text-sm muted">{t}</span></div>;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{box(d.pages.length, "Pages of the website")}{box(d.counts.good, "Pages without a complaint", "text-(--ok)")}{box(d.counts.warn, "Worth correcting", d.counts.warn ? "text-(--warn)" : "")}{box(d.counts.bad, "Must be corrected", d.counts.bad ? "text-(--bad)" : "")}</div>
      {d.general.length > 0 && <section className="card p-5"><h2 className="font-bold">The website as a whole</h2><ul className="mt-3 space-y-2.5">{d.general.map((g) => <li key={g.text} className="flex flex-wrap items-start justify-between gap-x-5 gap-y-1"><ul className="min-w-0 flex-1 basis-72"><Said {...g} /></ul>{g.part && <button type="button" className="text-sm font-semibold underline" onClick={() => go("settings", { part: g.part })}>Open the setting</button>}</li>)}</ul></section>}
      <section className="card p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><h2 className="font-bold">Pages</h2><Tabs value={show} onChange={setShow} tabs={[{ key: "open", label: "To correct" }, { key: "all", label: "All pages" }]} /></div>
        {!rows.length && <p className="flex items-center gap-2 py-4 text-sm"><CircleCheck className="size-5 text-(--ok)" />Nothing to correct. Every page has its own title, its own description and enough text.</p>}
        <ul className="divide-y">{rows.map((p) => <li key={p.path} className="grid gap-x-6 gap-y-2 py-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto]">
          <div className="min-w-0" data-no-translate><p className="text-xs muted">{p.path}{p.words !== null && `, ${p.words} words`}</p><p className="font-semibold break-words">{p.title}</p><p className="mt-0.5 text-sm muted">{p.description}</p>{p.focus && <p className="mt-1.5"><Badge>{p.focus}</Badge></p>}</div>
          <ul className="space-y-1.5">{p.problems.length ? p.problems.map((x) => <Said key={x.text} {...x} />) : <li className="flex gap-2 text-sm"><CircleCheck className="mt-0.5 size-4 text-(--ok)" />In order</li>}</ul>
          <button type="button" className="self-start text-sm font-semibold underline" onClick={() => edit(p)}>Edit<span className="sr-only"> {p.name}</span></button>
        </li>)}</ul>
      </section>
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card p-5"><div className="flex items-baseline justify-between gap-3"><h2 className="font-bold">Redirects</h2><button type="button" className="text-sm font-semibold underline" onClick={() => go("content", { kind: "REDIRECT" })}>Manage redirects</button></div>
          <p className="mt-1 text-sm muted">When the address of a published page changes, a redirect from the old one is made by itself.</p>
          <ul className="mt-3 space-y-2">{d.redirects.map((r) => <Said key={r.id + r.text} level={r.level} text={`${r.from}: ${r.text}`} />)}{!d.redirects.length && <li className="flex gap-2 text-sm"><CircleCheck className="mt-0.5 size-4 text-(--ok)" />No broken redirect</li>}</ul></section>
        <section className="card p-5"><h2 className="font-bold">Enquiries by first page, last 90 days</h2><p className="mt-1 text-sm muted">The page on which the visit began that led to an enquiry.</p>
          {d.enquiries.length ? <table className="mt-3 w-full text-sm"><thead><tr className="text-left muted"><th className="py-1 font-normal">Page</th><th className="w-24 py-1 text-right font-normal">Enquiries</th><th className="w-24 py-1 text-right font-normal">Of them demos</th></tr></thead><tbody>{d.enquiries.slice(0, 12).map((e) => <tr key={e.landing} className="border-t"><td className="py-1.5 break-all" data-no-translate>{e.landing || "Unknown"}</td><td className="text-right tabular-nums">{e.demo + e.other}</td><td className="text-right tabular-nums">{e.demo}</td></tr>)}</tbody></table> : <p className="mt-3 text-sm muted">No enquiry in this time.</p>}</section>
      </div>
      <section className="card p-5"><h2 className="font-bold">Look from outside</h2><p className="mt-1 text-sm muted">These services belong to Google and Microsoft. Enter their codes under <button type="button" className="font-semibold underline" onClick={() => go("settings", { part: "tracking" })}>Google, Bing and visitor counting</button> first.</p>
        <ul className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{outside(origin).map(([n, t, u]) => <li key={n}><a href={u} target="_blank" rel="noreferrer" className="flex h-full items-start gap-3 rounded-xl border p-3.5 text-sm hover:border-(--accent)"><span className="min-w-0 flex-1"><b className="block">{n}</b><span className="muted">{t}</span></span><ExternalLink className="size-4 shrink-0 muted" /></a></li>)}</ul>
        <p className="mt-4 flex gap-2 text-sm muted"><ArrowRight className="mt-0.5 size-4 shrink-0" />Nobody can promise a place in search results. This check removes obstacles; the ranking is decided by the search engines.</p></section>
    </div>
  );
}
