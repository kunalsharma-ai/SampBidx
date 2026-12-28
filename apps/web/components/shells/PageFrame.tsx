"use client";
import { useEffect, useRef, type ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, LockKeyhole } from "lucide-react";
import { BI_SECTIONS } from "@sampbidx/core";
import { Button, Empty } from "@/components/ui";
import { AppMark } from "@/components/brand/AppBrand";
import { sampApp } from "@/lib/apps";
import { useT } from "@/lib/i18n";
import { APP } from "@/lib/routing";
import { cx } from "@/lib/format";
import { canUse } from "@/lib/hooks";
import type { Me } from "@/lib/types";
import type { Place } from "./menu";

/** Section, entry and page, in the header. Smaller screens show the last part only, phones just the title of the page. */
export function Crumbs({ place, pathname }: { place: Place | null; pathname: string }) {
  const t = useT();
  if (!place) return <div className="hidden min-w-0 truncate text-sm font-bold sm:block">{pathname.startsWith(`${APP}/account`) ? t("menu.account") : ""}</div>;
  const { section, entry, page, top } = place; const many = page.text !== entry.text;
  const last = many ? page : entry; const start = entry.key === section.key; const Icon = section.icon;
  const end = (text: string, href: string) => (top ? <span aria-current="page" title={text} className="min-w-16 truncate font-bold">{text}</span> : <Link href={href} title={text} className="min-w-16 truncate font-bold hover:underline">{text}</Link>);
  return (
    <nav aria-label={t("menu.path")} className="hidden min-w-0 items-center gap-1.5 text-sm sm:flex">
      <span className="hidden min-w-0 items-center gap-2 muted md:flex"><Icon className="size-4 shrink-0" style={{ color: section.tone[1] }} />{!start && <><span title={section.text} className={cx("truncate", many && "hidden 2xl:inline")}>{section.text}</span><ChevronRight className="size-3.5 shrink-0 rtl:rotate-180" /></>}</span>
      {many && <span className="hidden min-w-0 items-center gap-1.5 muted xl:flex"><span className="truncate">{entry.text}</span><ChevronRight className="size-3.5 shrink-0 rtl:rotate-180" /></span>}
      {end(last.text, last.href)}
    </nav>
  );
}

/** The pages behind one menu entry, as a row of links above the page. */
export function RelatedPages({ place }: { place: Place | null }) {
  const t = useT(); const on = useRef<HTMLAnchorElement>(null); const now = place?.page.href;
  useEffect(() => { on.current?.scrollIntoView({ block: "nearest", inline: "center" }); }, [now]);
  if (!place?.top || place.entry.pages.length < 2) return null;
  return (
    <nav aria-label={t("menu.related")} className="scroll-none -mx-4 mb-6 overflow-x-auto px-4 md:mx-0 md:px-0">
      <div className="inline-flex gap-1 rounded-2xl border bg-(--surface) p-1 md:flex md:w-fit md:max-w-full md:flex-wrap">
        {place.entry.pages.map((p) => { const active = p.href === now, app = sampApp(p.text); return <Link key={p.href} ref={active ? on : undefined} href={p.href} aria-current={active ? "page" : undefined} className={cx("inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-semibold transition-colors", active ? "bg-(--surface-solid) shadow-sm" : "muted hover:text-(--text)")} style={active ? { boxShadow: `inset 0 -2px 0 ${place.section.tone[1]}, 0 1px 3px rgba(15,23,42,.12)` } : undefined}>{app && <AppMark app={app} size={20} />}{p.text}</Link>; })}
      </div>
    </nav>
  );
}

/** Rules for pages that are not in the menu, such as a single record: "/clients/:id". */
function ruleFor(pathname: string, me: Me | undefined) {
  const parts = pathname.slice(APP.length).split("/");
  for (const [path, e] of Object.entries(me?.controls?.pages ?? {})) { const p = path.split("/"); if (e.state && p.length === parts.length && p.every((x, i) => x === parts[i] || (x.startsWith(":") && !!parts[i]))) return e.state; }
  return null;
}
/** An address somebody may not open shows this instead of the page. The server refuses the data as well. */
export function AccessGate({ place, home, pathname, me, children }: { place: Place | null; home: string; pathname: string; me: Me | undefined; children: ReactNode }) {
  // The first Analytics address leads people without the overview to the first page they may open.
  const onward = place?.page.href === `${APP}/analytics` && !place.page.platform && BI_SECTIONS.some((s) => canUse(me, s.feature));
  const own = place?.page.href === pathname ? null : ruleFor(pathname, me); const shut = own === "off" || own === "locked"; const platform = shut || !!place?.page.platform;
  if (!shut && (!place || place.page.state === "active" || onward)) return <>{(own === "readonly" || place?.page.readOnly) && <p role="note" className="mb-4 flex items-center gap-2 rounded-xl border bg-(--surface) px-4 py-2.5 text-sm font-semibold"><LockKeyhole aria-hidden className="size-4 shrink-0 text-(--warn)" />This page is read only, set by the platform.</p>}{children}</>;
  const page = place?.page;
  return (
    <div className="card mx-auto max-w-2xl py-6">
      <Empty icon={<LockKeyhole className="size-7" />} title={platform ? "This page is not available at the moment" : "You do not have access to this page"} text={platform ? "The platform switched it off. Your records are kept." : page?.state === "locked" && page.reason ? `${page.reason}.` : "Ask a Super Admin of your organisation if you need it."} action={<div className="flex flex-wrap justify-center gap-2">{!platform && page && !page.superOnly && page.feature && <Link href={`${APP}/access/mine?ask=${Array.isArray(page.feature) ? page.feature[0] : page.feature}`}><Button>Ask for access</Button></Link>}<Link href={home}><Button variant="soft">Go to your first page</Button></Link></div>} />
    </div>
  );
}
