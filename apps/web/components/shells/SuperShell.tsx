"use client";
import { WelcomeGreeting } from "@/components/features/Welcome";
import { SubscriptionGate } from "@/components/features/subscription/Gate";
import { ReactNode, useState } from "react";
import { Activity, Building2, Crown, FileStack, FolderKanban, Inbox, LayoutGrid, LifeBuoy, Mail, MessagesSquare, Palette, Plug, UserPlus, Users, ShoppingCart, Table2, LayoutTemplate, CalendarClock, Scale, Repeat, BarChart3, Package, Factory, FileSignature, GitBranch, Archive, HardDrive, Coins, AlarmClock , Ticket, ChartSpline, CheckSquare, Send, BellRing, ThumbsDown, TrendingUp, Gauge, SlidersHorizontal } from "lucide-react";
import { Logo, LogoIntro, Mark } from "@/components/brand/Logo";
import { useAppearance } from "@/lib/appearance";
import { useT } from "@/lib/i18n";
import { CommandPalette, PageTransition, Ready, UserChip, useGuard, useNav, type NavItem } from "./common";
import { MenuButton, SectionRibbon, Sidebar, useSectionColors } from "./Sidebar";
import { HeaderTools } from "./HeaderTools";

const NAV: NavItem[] = [
  { href: "/super", label: "nav.overview", icon: <LayoutGrid className="size-4" />, section: "sec.overview" },
  { href: "/super/reports", label: "nav.reports", icon: <BarChart3 className="size-4" />, feature: "reports", section: "sec.overview" },
  { href: "/super/analytics", label: "nav.biddingAnalytics", icon: <ChartSpline className="size-4" />, feature: ["team_performance", "reports"], section: "sec.overview" },
  { href: "/super/rfqs", label: "nav.rfqs", icon: <Inbox className="size-4" />, feature: "rfqs", section: "sec.pipeline" },
  { href: "/super/bids", label: "nav.bids", icon: <FileStack className="size-4" />, feature: "bids", section: "sec.pipeline" },
  { href: "/super/approvals", label: "nav.approvals", icon: <CheckSquare className="size-4" />, feature: "approvals", section: "sec.pipeline" },
  { href: "/super/submissions", label: "nav.submissions", icon: <Send className="size-4" />, feature: "submissions", section: "sec.pipeline" },
  { href: "/super/follow-up-tasks", label: "nav.followUpTasks", icon: <BellRing className="size-4" />, feature: "follow_up_tasks", section: "sec.pipeline" },
  { href: "/super/lost-bids", label: "nav.lostBids", icon: <ThumbsDown className="size-4" />, feature: "lost_analysis", section: "sec.pipeline" },
  { href: "/super/procurement", label: "nav.procurement", icon: <ShoppingCart className="size-4" />, feature: "procurement", section: "sec.procurement" },
  { href: "/super/vendor-rates", label: "nav.vendorRates", icon: <TrendingUp className="size-4" />, feature: "vendor_rate_history", section: "sec.procurement" },
  { href: "/super/rate-cards", label: "nav.rateCards", icon: <Table2 className="size-4" />, feature: "rate_cards", section: "sec.pricing" },
  { href: "/super/catalog", label: "nav.catalog", icon: <Package className="size-4" />, feature: "catalog", section: "sec.pricing" },
  { href: "/super/industries", label: "nav.industries", icon: <Factory className="size-4" />, feature: "industry_studio", section: "sec.pricing" },
  { href: "/super/contracts", label: "nav.contracts", icon: <FileSignature className="size-4" />, feature: "contracts", section: "sec.clients" },
  { href: "/super/clients", label: "nav.clients", icon: <Building2 className="size-4" />, feature: "clients", section: "sec.clients" },
  { href: "/super/projects", label: "nav.projects", icon: <FolderKanban className="size-4" />, feature: "samptrek", section: "sec.clients" },
  { href: "/super/onboarding", label: "nav.onboarding", icon: <UserPlus className="size-4" />, feature: ["client_onboarding", "vendor_onboarding"], badge: "onboarding", section: "sec.clients" },
  { href: "/super/workspaces", label: "nav.workspaces", icon: <Crown className="size-4" />, section: "sec.team" },
  { href: "/super/people", label: "nav.people", icon: <Users className="size-4" />, feature: "users", section: "sec.team" },
  { href: "/super/team", label: "nav.team", icon: <Users className="size-4" />, feature: "team_performance", section: "sec.team" },
  { href: "/super/workload", label: "nav.workload", icon: <Gauge className="size-4" />, feature: "workload", section: "sec.team" },
  { href: "/super/invitations", label: "nav.invitations", icon: <Ticket className="size-4" />, feature: "users", section: "sec.team" },
  { href: "/super/chat", label: "nav.chat", icon: <MessagesSquare className="size-4" />, feature: "workspace_chat", section: "sec.communication" },
  { href: "/super/support", label: "nav.support", icon: <LifeBuoy className="size-4" />, feature: "support_chat", section: "sec.communication" },
  { href: "/super/email", label: "nav.email", icon: <Mail className="size-4" />, feature: "smtp", section: "sec.communication" },
  { href: "/super/settings/inbox", label: "nav.inbox", icon: <Inbox className="size-4" />, feature: "smtp", section: "sec.communication" },
  { href: "/super/templates", label: "nav.templates", icon: <LayoutTemplate className="size-4" />, feature: "templates", section: "sec.communication" },
  { href: "/super/schedule", label: "nav.schedule", icon: <CalendarClock className="size-4" />, feature: "scheduling", section: "sec.automation" },
  { href: "/super/follow-ups", label: "nav.followUps", icon: <Repeat className="size-4" />, feature: "follow_ups", section: "sec.automation" },
  { href: "/super/settings/escalations", label: "nav.escalations", icon: <AlarmClock className="size-4" />, feature: "notifications", section: "sec.automation" },
  { href: "/super/workflows", label: "nav.workflows", icon: <GitBranch className="size-4" />, feature: "workflows", section: "sec.automation" },
  { href: "/super/integrations", label: "nav.integrations", icon: <Plug className="size-4" />, feature: ["sampforce", "samptrek", "sampconnect", "smtp"], section: "sec.integrations" },
  { href: "/super/terms", label: "nav.terms", icon: <Scale className="size-4" />, feature: "terms", section: "sec.system" },
  { href: "/super/settings/currency", label: "nav.currency", icon: <Coins className="size-4" />, section: "sec.system" },
  { href: "/super/settings/bidding", label: "nav.biddingRules", icon: <SlidersHorizontal className="size-4" />, section: "sec.system" },
  { href: "/super/branding", label: "nav.branding", icon: <Palette className="size-4" />, feature: "branding", section: "sec.system" },
  { href: "/super/activity", label: "nav.activity", icon: <Activity className="size-4" />, feature: "audit", section: "sec.system" },
  { href: "/super/system/archive", label: "nav.archive", icon: <Archive className="size-4" />, feature: "log_archive", section: "sec.system" },
  { href: "/super/system/storage", label: "nav.storage", icon: <HardDrive className="size-4" />, feature: "storage", section: "sec.system" },
];

/** Super Workspace: bright corporate SaaS with gradient mesh and a vivid, colour-coded left menu. */
export function SuperShell({ children }: { children: ReactNode }) {
  const { me, ready } = useGuard("super");
  const nav = useNav(me, NAV);
  const t = useT();
  const look = useAppearance(me, "super");
  const [open, setOpen] = useState(false);
  const sec = useSectionColors(nav, "super", "/super");
  const brand = me?.tenant?.branding;
  const brandAccent = brand?.accent && (!me?.preferences?.theme || me.preferences.theme === "signature") ? { ["--accent" as string]: brand.accent } : {};
  const logo = brand?.logoUrl ? (/* eslint-disable-next-line @next/next/no-img-element */ <img src={brand.logoUrl} alt="" className="h-8 w-auto" />) : <Logo height={30} dark={look.mode === "dark"} />;
  return (
    <div className={`ws ws-super super-bg relative overflow-x-clip ${look.className}`} style={{ ...brandAccent, ...look.style }}>
      <WelcomeGreeting me={me} level="super" dark={look.mode === "dark"} />
      <LogoIntro dark={look.mode === "dark"} />
      <div className="blob start-[-120px] top-[120px] size-[380px] bg-(--accent-2)/30" />
      <div className="blob end-[-160px] top-[-80px] size-[480px] bg-(--accent)/25" style={{ animationDelay: "-6s" }} />
      <div className="relative flex min-h-screen">
        <Sidebar nav={nav} variant="super" root="/super" mobileOpen={open} setMobileOpen={setOpen}
          brand={(c) => c ? <Mark size={34} /> : <div>{logo}<div className="mt-2 truncate text-sm font-extrabold leading-tight text-(--text)">{brand?.displayName || me?.tenant?.name}</div><div className="text-[0.64rem] font-semibold uppercase tracking-widest text-(--accent)">{t("hdr.superWs")}</div></div>} />
        <div className="relative min-w-0 flex-1">
          <SectionRibbon {...sec} />
          <header className="sticky top-0 z-30 border-b backdrop-blur-xl" style={{ background: "var(--header-bg, color-mix(in srgb, var(--surface-solid) 75%, transparent))" }}>
            <div className="mx-auto flex h-16 max-w-[1400px] items-center gap-3 px-4 md:px-8">
              <MenuButton onClick={() => setOpen(true)} />
              <div className="truncate text-sm"><span className="font-extrabold bg-clip-text text-transparent" style={{ backgroundImage: `linear-gradient(90deg, ${sec.c1}, ${sec.c2})` }}>{sec.name}</span></div>
              <div className="ms-auto flex items-center gap-2 md:gap-3">
                <CommandPalette items={nav.map((n) => ({ href: n.href, label: n.label }))} />
                {me && <HeaderTools level="super" />}
                {me && <UserChip me={me} level="super" accountHref="/super/account" />}
              </div>
            </div>
          </header>
          <main className="relative mx-auto max-w-[1400px] px-4 py-8 md:px-8">
            <Ready ready={ready} label="Opening your workspace"><SubscriptionGate><PageTransition>{children}</PageTransition></SubscriptionGate></Ready>
          </main>
        </div>
      </div>
    </div>
  );
}
