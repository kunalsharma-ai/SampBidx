"use client";
import Link from "next/link";
import { ArrowRight, BadgeCheck, Brush, CalendarClock, FilePlus2, FileText, History, LayoutTemplate, Mail, Palette, PartyPopper, Sparkles, SwatchBook, WandSparkles } from "lucide-react";
import { APP_THEMES, EMAIL_DESIGNS, type FestivalLook } from "@sampbidx/core";
import { AnimatedNumber, Button, Item, Skeleton, Stagger } from "@/components/ui";
import { useApi, useMe, canUse } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { fmtDay, timeAgo } from "@/lib/format";
import type { Look } from "@/lib/look";
import { FestivalArtwork } from "./Art";
import { ThemePicture } from "./ThemePicture";
import { MailThumb, STUDIO, StateBadge, mailHtml, readyDoc, type MailWorld } from "./shared";
import { actionWord } from "./words";

interface Row { type: "email" | "document"; id: string; name: string; status: string; design: string | null; updatedAt: string; uses: number; usedAt: string | null }
interface Overview {
  counts: { templates: number; active: number; drafts: number; inUse: number; favorites: number; themes: number; scheduledThemes: number; automations: number; activities: number }; look: Look; seasonal: { on: boolean; mode: string };
  upcoming: { id: string; name: string; category: string; day: string; start: string; end: string; look: FestivalLook }[]; recent: Row[]; mostUsed: Row[]; recentlyUsed: Row[]; themes: { id: string; name: string; updatedAt: string }[];
  activity: { id: string; entity: string; name: string; action: string; by: string | null; at: string }[]; manages: boolean; super: boolean; may: Record<string, boolean>;
}
const link = (r: Row) => (r.type === "email" ? `${STUDIO}/editor/${r.id}` : `${STUDIO}/documents/${r.id}`);

function List({ title, rows, empty, note }: { title: string; rows: Row[]; empty: string; note: (r: Row) => string }) {
  return (
    <section className="card p-5"><h2 className="font-bold">{title}</h2>
      {rows.length ? <ul className="mt-3 divide-y">{rows.map((r) => <li key={`${r.type}${r.id}`}><Link href={link(r)} className="flex min-h-12 items-center gap-3 py-2 hover:text-(--accent)">{r.type === "email" ? <Mail className="size-4 shrink-0 muted" /> : <FileText className="size-4 shrink-0 muted" />}<span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold" data-no-translate>{r.name}</span><span className="text-xs muted">{note(r)}</span></span><StateBadge status={r.status} /></Link></li>)}</ul> : <p className="mt-3 text-sm muted">{empty}</p>}
    </section>
  );
}

/** Start page of the studio. */
export function StudioLanding() {
  const { data: me } = useMe(); const { data: d } = useApi<Overview>("/design/overview"); const { data: mails } = useApi<MailWorld>("/design/emails?sort=name");
  if (!d || !me) return <div className="space-y-5"><Skeleton className="h-72" /><Skeleton className="h-40" /></div>;
  const create = d.manages || d.may.createPersonal; const theme = d.look.theme; const c = d.counts; const next = d.upcoming[0];
  const facts: [string, number, string][] = [["Templates", c.templates, `${STUDIO}/emails?view=saved`], ["Published", c.active, `${STUDIO}/emails?view=saved&status=PUBLISHED`], ["Drafts", c.drafts, `${STUDIO}/emails?view=saved&status=DRAFT`], ["Application themes", c.themes, `${STUDIO}/themes`], ["Planned festivals", c.scheduledThemes, `${STUDIO}/festivals`]];
  const tools: { href: string; icon: React.ReactNode; name: string; text: string; wide?: boolean; off?: boolean }[] = [
    { href: `${STUDIO}/themes`, icon: <SwatchBook />, name: "Application Theme Gallery", text: `${APP_THEMES.length} complete looks for the whole application` }, { href: `${STUDIO}/customizer`, icon: <Palette />, name: "Application Theme Customizer", text: "Colours, type, shapes, menu and cards" },
    { href: `${STUDIO}/festivals`, icon: <PartyPopper />, name: "Festival & Special Event Themes", text: "Calendar, own events and automatic return" }, { href: canUse(me, "branding") ? `${APP}/branding` : `${STUDIO}/branding`, icon: <BadgeCheck />, name: "Organization Branding Studio", text: "Logo, colours, signatures, shared parts" },
    { href: `${STUDIO}/effects`, icon: <Sparkles />, name: "Animation & Visual Effects Studio", text: "Snow, confetti, light and transitions" }, { href: `${STUDIO}/documents`, icon: <FileText />, name: "Document & Business Templates", text: "Letters, RFQs and forms as PDF or Word" },
    { href: `${STUDIO}/schedule`, icon: <CalendarClock />, name: "Template & Theme Scheduler", text: "Start and end by date, every year if you like" }, { href: `${STUDIO}/history`, icon: <History />, name: "Design History & Version Management", text: "Every change, with a way back" },
  ];
  return (
    <Stagger className="space-y-6">
      <Item><section className="st-hero grad-move px-6 py-8 sm:px-10 sm:py-11">
        <div className="relative grid items-center gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,480px)]">
          <div>
            <h1 className="max-w-xl text-3xl font-extrabold leading-[1.1] sm:text-[2.7rem]">Templates & Design Studio</h1>
            <p className="mt-3 max-w-lg text-base text-white/85">Design the e-mails and documents your clients receive, and the look your team works in.</p>
            {create && <div className="mt-6 flex flex-wrap gap-2.5">
              <Link href={`${STUDIO}/emails`}><Button size="lg" variant="soft" className="border-white! bg-[#fff]! text-[#0f172a]!" icon={<LayoutTemplate className="size-5" />}>Create new template</Button></Link>
              <Link href={`${STUDIO}/editor`}><Button size="lg" variant="outline" className="border-white/45! bg-white/10! text-white!" icon={<Brush className="size-5" />}>Create email design</Button></Link>
              <Link href={`${STUDIO}/documents`}><Button size="lg" variant="outline" className="border-white/45! bg-white/10! text-white!" icon={<FilePlus2 className="size-5" />}>Create document template</Button></Link>
              {canUse(me, "branding") && <Link href={`${APP}/branding`}><Button size="lg" variant="outline" className="border-white/45! bg-white/10! text-white!" icon={<WandSparkles className="size-5" />}>Manage branding</Button></Link>}
            </div>}
          </div>
          <div className="relative hidden h-64 lg:block" aria-hidden>
            {["corporate", "gradient", "luxury"].map((k, i) => <div key={k} className="absolute w-52 overflow-hidden rounded-2xl shadow-[0_30px_60px_-20px_rgba(0,0,0,.6)] ring-1 ring-white/25" style={{ insetInlineStart: 20 + i * 128, top: [26, 0, 40][i], transform: `rotate(${[-7, 1, 8][i]}deg)`, zIndex: i === 1 ? 3 : i }}><MailThumb label={k} height={i === 1 ? 250 : 210} html={() => mailHtml(readyDoc("QUOTE_SUBMIT", k), mails).html} /></div>)}
          </div>
        </div>
        <dl className="relative mt-9 grid grid-cols-2 gap-x-6 gap-y-5 border-t border-white/20 pt-6 sm:grid-cols-3 lg:grid-cols-5">
          {facts.map(([n, v, href]) => <Link key={n} href={href} className="group"><dd className="text-3xl font-extrabold tabular-nums"><AnimatedNumber value={v} /></dd><dt className="text-sm text-white/80 group-hover:underline">{n}</dt></Link>)}
        </dl>
      </section></Item>

      <Item><div className="grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section className="card overflow-hidden p-0">
          <div className="flex flex-wrap items-end justify-between gap-2 px-5 pt-5"><div><h2 className="text-lg font-bold">Email Template Library</h2><p className="text-sm muted">{c.activities} business activities, each in {EMAIL_DESIGNS.length} different designs</p></div><Link href={`${STUDIO}/emails`} className="flex items-center gap-1 text-sm font-semibold text-(--accent)">Open the library<ArrowRight className="size-4 rtl:rotate-180" /></Link></div>
          <div className="scroll-thin mt-4 flex snap-x gap-4 overflow-x-auto px-5 pb-5">
            {EMAIL_DESIGNS.map((x) => <Link key={x.key} href={`${STUDIO}/emails?design=${x.key}`} className="st-card w-44 shrink-0 snap-start"><MailThumb label={x.name} height={190} html={() => mailHtml(readyDoc("QUOTE_SUBMIT", x.key), mails).html} /><span className="border-t px-3 py-2.5 text-sm font-semibold">{x.name}</span></Link>)}
          </div>
        </section>
        <section className="card flex flex-col p-5">
          <h2 className="text-lg font-bold">Look of the application</h2>
          <Link href={`${STUDIO}/themes`} className="st-card mt-4"><ThemePicture spec={theme?.spec ?? null} event={d.look.event?.look} /><span className="flex items-center justify-between gap-2 border-t px-4 py-3"><b className="truncate text-sm" data-no-translate>{theme?.name ?? "SampBidX original"}</b><span className="text-xs muted">{d.look.themeSource === "PERSONAL" ? "Your choice" : d.look.themeSource === "SCHEDULE" ? "Planned" : d.look.themeSource === "TEAM" ? "Your team" : "Active for you"}</span></span></Link>
          <div className="mt-4 flex items-center gap-3 rounded-2xl p-3 text-white" style={{ background: next ? `linear-gradient(110deg, ${next.look.stage[0]}, ${next.look.stage[1]})` : "linear-gradient(110deg,#334155,#475569)" }}>
            {next ? <FestivalArtwork art={next.look.art} colors={next.look.colors} className="h-16 w-20 shrink-0" /> : <PartyPopper className="m-3 size-8 shrink-0" />}
            <div className="min-w-0 flex-1"><p className="font-bold">{next ? next.name : "No festival planned"}</p><p className="text-xs text-white/80">{next ? `${fmtDay(next.day)}${d.seasonal.on ? "" : ", seasonal looks are off"}` : "Choose the occasions your team celebrates."}</p></div>
            <Link href={`${STUDIO}/festivals`} className="shrink-0 rounded-full bg-white/20 px-3 py-1.5 text-xs font-bold hover:bg-white/30">{next ? "Calendar" : "Choose"}</Link>
          </div>
          {d.upcoming.length > 1 && <ul className="mt-3 space-y-1.5 text-sm">{d.upcoming.slice(1, 4).map((e) => <li key={e.id + e.day} className="flex items-center gap-2.5"><span className="size-3 rounded-full" style={{ background: e.look.colors[0] }} /><span className="min-w-0 flex-1 truncate">{e.name}</span><span className="text-xs muted">{fmtDay(e.day)}</span></li>)}</ul>}
        </section>
      </div></Item>

      <Item><nav aria-label="Tools of the studio" className="grid gap-px overflow-hidden rounded-(--radius) border bg-(--border) sm:grid-cols-2 xl:grid-cols-4">{tools.map((t) => <Link key={t.href + t.name} href={t.href} className="group flex items-start gap-3 bg-(--surface-solid) p-5 transition-colors hover:bg-(--surface-2)"><span className="mt-0.5 text-(--accent) transition-transform group-hover:scale-110 [&>svg]:size-6">{t.icon}</span><span><b className="block text-sm leading-snug">{t.name}</b><span className="mt-1 block text-xs leading-relaxed muted">{t.text}</span></span></Link>)}</nav></Item>

      <Item><div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-4">
        <List title="Recently edited" rows={d.recent} empty="Templates you save appear here." note={(r) => timeAgo(r.updatedAt)} />
        <List title="Most used" rows={d.mostUsed} empty="Counted from messages that were really sent and documents that were made." note={(r) => (r.uses === 1 ? "Used once" : `Used ${r.uses} times`)} />
        <List title="Recently used" rows={d.recentlyUsed} empty="Nothing has been sent with a designed template yet." note={(r) => (r.usedAt ? timeAgo(r.usedAt) : "")} />
        <section className="card p-5"><h2 className="font-bold">Latest changes</h2>{d.activity.length ? <ul className="mt-3 space-y-3">{d.activity.slice(0, 6).map((a) => <li key={a.id} className="text-sm leading-snug"><b data-no-translate>{a.name}</b> <span className="muted">{actionWord(a.action)}</span><span className="block text-xs muted">{[a.by, timeAgo(a.at)].filter(Boolean).join(", ")}</span></li>)}</ul> : <p className="mt-3 text-sm muted">No changes yet.</p>}{d.themes.length > 0 && <><h3 className="mt-5 text-sm font-bold">Recently published themes</h3><ul className="mt-2 space-y-1 text-sm">{d.themes.map((t) => <li key={t.id}><Link href={`${STUDIO}/customizer?theme=${t.id}`} className="hover:text-(--accent)" data-no-translate>{t.name}</Link></li>)}</ul></>}</section>
      </div></Item>
    </Stagger>
  );
}
