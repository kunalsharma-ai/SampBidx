"use client";
import { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Activity, Building2, Crown, FileStack, FolderKanban, Inbox, LayoutGrid, LifeBuoy, Mail, MessagesSquare, Palette, Plug, UserPlus, Users, ShoppingCart, Table2, LayoutTemplate, CalendarClock, Scale, Repeat, BarChart3, Package, Factory, FileSignature, GitBranch, Archive, HardDrive } from "lucide-react";
import { Logo, LogoIntro } from "@/components/brand/Logo";
import { useAppearance } from "@/lib/appearance";
import { useT } from "@/lib/i18n";
import { CommandPalette, NavLink, PageTransition, Ready, UserChip, isActive, useGuard, useNav, type NavItem } from "./common";
import { HeaderTools } from "./HeaderTools";

const NAV: NavItem[] = [
  { href: "/super", label: "nav.overview", icon: <LayoutGrid className="size-4" /> },
  { href: "/super/reports", label: "nav.reports", icon: <BarChart3 className="size-4" />, feature: "reports" },
  { href: "/super/workspaces", label: "nav.workspaces", icon: <Crown className="size-4" /> },
  { href: "/super/people", label: "nav.people", icon: <Users className="size-4" />, feature: "users" },
  { href: "/super/rfqs", label: "nav.rfqs", icon: <Inbox className="size-4" />, feature: "rfqs" },
  { href: "/super/bids", label: "nav.bids", icon: <FileStack className="size-4" />, feature: "bids" },
  { href: "/super/procurement", label: "nav.procurement", icon: <ShoppingCart className="size-4" />, feature: "procurement" },
  { href: "/super/rate-cards", label: "nav.rateCards", icon: <Table2 className="size-4" />, feature: "rate_cards" },
  { href: "/super/catalog", label: "nav.catalog", icon: <Package className="size-4" />, feature: "catalog" },
  { href: "/super/industries", label: "nav.industries", icon: <Factory className="size-4" />, feature: "industry_studio" },
  { href: "/super/contracts", label: "nav.contracts", icon: <FileSignature className="size-4" />, feature: "contracts" },
  { href: "/super/clients", label: "nav.clients", icon: <Building2 className="size-4" />, feature: "clients" },
  { href: "/super/projects", label: "nav.projects", icon: <FolderKanban className="size-4" />, feature: "samptrek" },
  { href: "/super/onboarding", label: "nav.onboarding", icon: <UserPlus className="size-4" />, feature: ["client_onboarding", "vendor_onboarding"] },
  { href: "/super/chat", label: "nav.chat", icon: <MessagesSquare className="size-4" />, feature: "workspace_chat" },
  { href: "/super/support", label: "nav.support", icon: <LifeBuoy className="size-4" />, feature: "support_chat" },
  { href: "/super/integrations", label: "nav.integrations", icon: <Plug className="size-4" />, feature: ["sampforce", "samptrek", "sampconnect", "smtp"] },
  { href: "/super/email", label: "nav.email", icon: <Mail className="size-4" />, feature: "smtp" },
  { href: "/super/templates", label: "nav.templates", icon: <LayoutTemplate className="size-4" />, feature: "templates" },
  { href: "/super/schedule", label: "nav.schedule", icon: <CalendarClock className="size-4" />, feature: "scheduling" },
  { href: "/super/follow-ups", label: "nav.followUps", icon: <Repeat className="size-4" />, feature: "follow_ups" },
  { href: "/super/workflows", label: "nav.workflows", icon: <GitBranch className="size-4" />, feature: "workflows" },
  { href: "/super/terms", label: "nav.terms", icon: <Scale className="size-4" />, feature: "terms" },
  { href: "/super/branding", label: "nav.branding", icon: <Palette className="size-4" />, feature: "branding" },
  { href: "/super/activity", label: "nav.activity", icon: <Activity className="size-4" />, feature: "audit" },
  { href: "/super/system/archive", label: "nav.archive", icon: <Archive className="size-4" />, feature: "log_archive" },
  { href: "/super/system/storage", label: "nav.storage", icon: <HardDrive className="size-4" />, feature: "storage" },
];

/** Super Workspace: bright corporate SaaS with gradient mesh and pill navigation. */
export function SuperShell({ children }: { children: ReactNode }) {
  const { me, ready } = useGuard("super");
  const pathname = usePathname();
  const nav = useNav(me, NAV);
  const t = useT();
  const look = useAppearance(me, "super");
  const brand = me?.tenant?.branding;
  const brandAccent = brand?.accent && (!me?.preferences?.theme || me.preferences.theme === "signature") ? { ["--accent" as string]: brand.accent } : {};
  return (
    <div className={`ws ws-super super-bg relative overflow-x-hidden ${look.className}`} style={{ ...brandAccent, ...look.style }}>
      <LogoIntro dark={look.mode === "dark"} />
      <div className="blob start-[-120px] top-[120px] size-[380px] bg-(--accent-2)/30" />
      <div className="blob end-[-160px] top-[-80px] size-[480px] bg-(--accent)/25" style={{ animationDelay: "-6s" }} />
      <header className="sticky top-0 z-30 border-b backdrop-blur-xl" style={{ background: "var(--header-bg, color-mix(in srgb, var(--surface-solid) 75%, transparent))" }}>
        <div className="mx-auto flex h-16 max-w-[1400px] items-center gap-4 px-4 md:px-8">
          {brand?.logoUrl ? (/* eslint-disable-next-line @next/next/no-img-element */ <img src={brand.logoUrl} alt="" className="h-8 w-auto" />) : <Logo height={30} dark={look.mode === "dark"} />}
          <span className="hidden h-6 w-px bg-(--border) md:block" />
          <div className="hidden md:block"><div className="text-sm font-extrabold leading-tight">{brand?.displayName || me?.tenant?.name}</div><div className="text-[0.68rem] font-semibold uppercase tracking-widest text-(--accent)">{t("hdr.superWs")}</div></div>
          <div className="ms-auto flex items-center gap-2 md:gap-3">
            <CommandPalette items={nav.map((n) => ({ href: n.href, label: n.label }))} />
            {me && <HeaderTools level="super" />}
            {me && <UserChip me={me} level="super" accountHref="/super/account" />}
          </div>
        </div>
        <nav className="mx-auto flex max-w-[1400px] gap-1 overflow-x-auto lg:flex-wrap lg:overflow-visible px-4 pb-3 scroll-thin md:px-8" aria-label="Super Workspace" style={{ ["--nav-active" as string]: "linear-gradient(135deg, var(--accent), var(--accent-2))" }}>
          {nav.map((i) => {
            const active = isActive(pathname, i.href, "/super");
            return <NavLink key={i.href} item={i} active={active} pillId="super-nav" className="flex items-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold text-(--muted) transition hover:text-(--text)" activeClass="text-(--accent-ink)! shadow-[0_8px_20px_-8px_var(--accent)]" />;
          })}
        </nav>
      </header>
      <main className="relative mx-auto max-w-[1400px] px-4 py-8 md:px-8">
        <Ready ready={ready} label="Opening your workspace"><PageTransition>{children}</PageTransition></Ready>
      </main>
    </div>
  );
}
