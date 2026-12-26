"use client";
import { ReactNode, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, Plus } from "lucide-react";
import { WelcomeGreeting } from "@/components/features/Welcome";
import { ConnectDock } from "@/components/features/sampconnect/ConnectDock";
import { SubscriptionGate } from "@/components/features/subscription/Gate";
import { Logo, LogoIntro, Mark } from "@/components/brand/Logo";
import { useAppearance } from "@/lib/appearance";
import { canUse } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { APP } from "@/lib/routing";
import { cx } from "@/lib/format";
import { CommandPalette, PageTransition, Ready, UserChip, useGuard } from "./common";
import { MenuButton, SectionRibbon } from "./Sidebar";
import { AppSidebar } from "./AppSidebar";
import { AccessGate, Crumbs, RelatedPages } from "./PageFrame";
import { useMenu } from "./menu";
import { HeaderTools } from "./HeaderTools";
import { ScopeLine } from "./ScopeLine";

/** Width of the page area: the whole screen up to very large monitors. */
const WIDTH = "mx-auto w-full max-w-[1880px] px-4 md:px-8";

/** The application for everyone in an organisation: Super Admins, Admins and Members. One menu, see menu.tsx. */
export function AppShell({ children }: { children: ReactNode }) {
  const { me, ready } = useGuard(["super", "admin", "member"]);
  const pathname = usePathname();
  const { sections, locate } = useMenu(me);
  const place = locate(pathname);
  const t = useT();
  const level = me?.level ?? "member";
  const look = useAppearance(me, level);
  const [open, setOpen] = useState(false);
  const brand = me?.tenant?.branding;
  const brandAccent = brand?.accent && (!me?.preferences?.theme || me.preferences.theme === "signature") ? { ["--accent" as string]: brand.accent } : {};
  // A client's own logo may be dark, so it stands on a light plate in the dark menu.
  // eslint-disable-next-line @next/next/no-img-element
  const logo = brand?.logoUrl ? <span className="inline-block rounded-lg bg-white px-2 py-1"><img src={brand.logoUrl} alt="" className="h-7 w-auto max-w-40 object-contain" /></span> : <Logo height={42} dark className="-ms-1" />;
  const quick = sections.flatMap((s) => s.entries).filter((e) => e.quick && e.state === "active").slice(0, 4);
  const home = sections.flatMap((s) => s.entries).find((e) => e.state === "active")?.href ?? `${APP}/account`;
  // The lists of bids have a New bid button of their own.
  const ownNewBid = !!place && place.top && ["menu.allBids", "menu.newBid", "menu.rfqs"].includes(place.entry.key);
  const [c1, c2] = place?.section.tone ?? ["var(--accent)", "var(--accent-2)"];
  return (
    <div className={`ws ws-app app-bg relative overflow-x-clip pb-20 md:pb-0 ${look.className}`} style={{ ...brandAccent, ...look.style }}>
      <WelcomeGreeting me={me} level={level} dark={look.mode === "dark"} />
      <LogoIntro dark={look.mode === "dark"} />
      <div className="blob start-[-120px] top-[120px] size-[380px] bg-(--accent-2)/30" />
      <div className="blob end-[-160px] top-[-80px] size-[480px] bg-(--accent)/25" style={{ animationDelay: "-6s" }} />
      <div className="relative flex min-h-screen">
        <AppSidebar sections={sections} place={place} mobileOpen={open} setMobileOpen={setOpen}
          brand={(c) => c ? <Mark size={36} className="mx-auto" /> : <Link href={home} className="block">{logo}{me && <span className="mt-2 block truncate text-xs font-semibold text-(--side-muted)" data-no-translate>{brand?.displayName || me.tenant?.name}</span>}</Link>}
          footer={me && <ScopeLine me={me} />} />
        <div className="relative min-w-0 flex-1">
          <SectionRibbon c1={c1} c2={c2} name={place?.section.key ?? ""} />
          <header className="sticky top-0 z-30 border-b backdrop-blur-xl" style={{ background: "var(--header-bg, color-mix(in srgb, var(--surface-solid) 75%, transparent))" }}>
            <div className={cx(WIDTH, "flex h-16 items-center gap-3")}>
              <MenuButton onClick={() => setOpen(true)} />
              <Crumbs place={place} pathname={pathname} />
              <div className="ms-auto flex shrink-0 items-center gap-2 md:gap-3">
                {!!me && canUse(me, "bids", "edit") && !ownNewBid && <Link href={`${APP}/bids/new`} className="hidden items-center gap-1.5 whitespace-nowrap rounded-full bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] px-4 py-2 text-sm font-bold text-(--accent-ink) transition hover:scale-105 xl:flex"><Plus className="size-4" />{t("hdr.newBid")}</Link>}
                <CommandPalette items={sections.flatMap((s) => s.entries.flatMap((e) => e.pages.map((p) => ({ href: p.href, label: p.text, hint: p.text === e.text ? s.text : `${s.text} › ${e.text}` }))))} />
                {me && <HeaderTools level={level} />}
                {me && <UserChip me={me} level={level} accountHref={`${APP}/account`} />}
              </div>
            </div>
          </header>
          <main className={cx(WIDTH, "relative py-6 md:py-8")}>
            <Ready ready={ready} label="Opening SampBidX"><SubscriptionGate><AccessGate place={place} home={home}><RelatedPages place={place} /><PageTransition>{children}</PageTransition></AccessGate></SubscriptionGate></Ready>
          </main>
        </div>
      </div>
      <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden" style={{ background: "color-mix(in srgb, var(--surface-solid) 95%, transparent)" }} aria-label="Quick menu">
        {quick.map((e) => { const Icon = e.icon; const on = place?.entry.key === e.key; return <Link key={e.key} href={e.href} aria-current={on ? "page" : undefined} className={cx("flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[0.68rem] font-bold", on ? "text-(--accent)" : "muted")}><Icon className="size-[18px]" /><span className="line-clamp-2 text-center leading-tight">{e.text}</span></Link>; })}
        <button type="button" onClick={() => setOpen(true)} className="flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[0.68rem] font-bold muted"><Menu className="size-[18px]" />{t("menu.more")}</button>
      </nav>
      <ConnectDock key={me?.id} />
    </div>
  );
}
