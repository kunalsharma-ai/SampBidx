"use client";
import { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Activity, Building2, Crown, FileStack, Inbox, LayoutGrid, Palette, Users } from "lucide-react";
import { Logo, LogoIntro } from "@/components/brand/Logo";
import { CommandPalette, NavLink, PageTransition, Ready, UserChip, isActive, useGuard, useNav, type NavItem } from "./common";

const NAV: NavItem[] = [
  { href: "/super", label: "Overview", icon: <LayoutGrid className="size-4" /> },
  { href: "/super/workspaces", label: "Workspaces", icon: <Crown className="size-4" /> },
  { href: "/super/people", label: "People", icon: <Users className="size-4" />, feature: "users" },
  { href: "/super/rfqs", label: "RFQs", icon: <Inbox className="size-4" />, feature: "rfqs" },
  { href: "/super/bids", label: "Bids", icon: <FileStack className="size-4" />, feature: "bids" },
  { href: "/super/clients", label: "Clients", icon: <Building2 className="size-4" />, feature: "clients" },
  { href: "/super/branding", label: "Branding", icon: <Palette className="size-4" />, feature: "branding" },
  { href: "/super/activity", label: "Activity", icon: <Activity className="size-4" />, feature: "audit" },
];

/** Super Workspace: bright corporate SaaS with gradient mesh and pill navigation. */
export function SuperShell({ children }: { children: ReactNode }) {
  const { me, ready } = useGuard("super");
  const pathname = usePathname();
  const nav = useNav(me, NAV);
  const brand = me?.tenant?.branding;
  return (
    <div className="ws ws-super super-bg relative overflow-x-hidden" style={brand?.accent ? ({ ["--accent" as string]: brand.accent } as React.CSSProperties) : undefined}>
      <LogoIntro dark={false} />
      <div className="blob left-[-120px] top-[120px] size-[380px] bg-[#ff5c8a]/30" />
      <div className="blob right-[-160px] top-[-80px] size-[480px] bg-[#6d4aff]/25" style={{ animationDelay: "-6s" }} />
      <header className="sticky top-0 z-30 border-b border-white/60 bg-white/70 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-[1400px] items-center gap-4 px-4 md:px-8">
          {brand?.logoUrl ? (/* eslint-disable-next-line @next/next/no-img-element */ <img src={brand.logoUrl} alt="" className="h-8 w-auto" />) : <Logo height={30} />}
          <span className="hidden h-6 w-px bg-black/10 md:block" />
          <div className="hidden md:block"><div className="text-sm font-extrabold leading-tight">{brand?.displayName || me?.tenant?.name}</div><div className="text-[0.68rem] font-semibold uppercase tracking-widest text-(--accent)">Super Workspace</div></div>
          <div className="ml-auto flex items-center gap-3">
            <CommandPalette items={NAV.map((n) => ({ href: n.href, label: n.label }))} />
            {me && <UserChip me={me} level="super" accountHref="/super/account" />}
          </div>
        </div>
        <nav className="mx-auto flex max-w-[1400px] gap-1 overflow-x-auto px-4 pb-3 md:px-8" aria-label="Super Workspace" style={{ ["--nav-active" as string]: "linear-gradient(135deg, #6d4aff, #ff5c8a)" }}>
          {nav.map((i) => {
            const active = isActive(pathname, i.href, "/super");
            return <NavLink key={i.href} item={i} active={active} pillId="super-nav" className="flex items-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold text-(--muted) transition hover:text-(--text)" activeClass="text-white! shadow-[0_8px_20px_-8px_#6d4aff]" />;
          })}
        </nav>
      </header>
      <main className="relative mx-auto max-w-[1400px] px-4 py-8 md:px-8">
        <Ready ready={ready} label="Opening your workspace"><PageTransition>{children}</PageTransition></Ready>
      </main>
    </div>
  );
}
