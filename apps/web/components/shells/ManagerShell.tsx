"use client";
import { WelcomeGreeting } from "@/components/features/Welcome";
import { SubscriptionGate } from "@/components/features/subscription/Gate";
import { ReactNode, useState } from "react";
import { usePathname } from "next/navigation";
import { Building2, CheckSquare, ClipboardList, FileStack, FolderKanban, Gauge, History, Inbox, Mail, MessagesSquare, Plug, UserPlus, Users, ShoppingCart, Table2, LayoutTemplate, CalendarClock, Scale, Repeat, BarChart3, Package, Factory, FileSignature, GitBranch , Ticket, ChartSpline, Send, BellRing, ThumbsDown, TrendingUp } from "lucide-react";
import { Logo, LogoIntro, Mark } from "@/components/brand/Logo";
import { useAppearance } from "@/lib/appearance";
import { useT } from "@/lib/i18n";
import { CommandPalette, PageTransition, Ready, UserChip, isActive, useGuard, useNav, type NavItem } from "./common";
import { MenuButton, SectionRibbon, Sidebar, useSectionColors } from "./Sidebar";
import { HeaderTools } from "./HeaderTools";

const NAV: NavItem[] = [
  { href: "/manager", label: "nav.opsBoard", icon: <Gauge className="size-4" />, feature: "dashboard", section: "sec.overview" },
  { href: "/manager/reports", label: "nav.reports", icon: <BarChart3 className="size-4" />, feature: "reports", section: "sec.overview" },
  { href: "/manager/analytics", label: "nav.biddingAnalytics", icon: <ChartSpline className="size-4" />, feature: ["team_performance", "reports"], section: "sec.overview" },
  { href: "/manager/rfqs", label: "nav.rfqInbox", icon: <Inbox className="size-4" />, feature: "rfqs", section: "sec.pipeline" },
  { href: "/manager/bids", label: "nav.bidsQuotes", icon: <FileStack className="size-4" />, feature: "bids", section: "sec.pipeline" },
  { href: "/manager/submissions", label: "nav.submissions", icon: <Send className="size-4" />, feature: "submissions", section: "sec.pipeline" },
  { href: "/manager/follow-up-tasks", label: "nav.followUpTasks", icon: <BellRing className="size-4" />, feature: "follow_up_tasks", section: "sec.pipeline" },
  { href: "/manager/procurement", label: "nav.procurement", icon: <ShoppingCart className="size-4" />, feature: "procurement", section: "sec.pipeline" },
  { href: "/manager/rate-cards", label: "nav.rateCards", icon: <Table2 className="size-4" />, feature: "rate_cards", section: "sec.pipeline" },
  { href: "/manager/catalog", label: "nav.catalog", icon: <Package className="size-4" />, feature: "catalog", section: "sec.pipeline" },
  { href: "/manager/industries", label: "nav.industries", icon: <Factory className="size-4" />, feature: "industry_studio", section: "sec.pipeline" },
  { href: "/manager/contracts", label: "nav.contracts", icon: <FileSignature className="size-4" />, feature: "contracts", section: "sec.pipeline" },
  { href: "/manager/approvals", label: "nav.approvals", icon: <CheckSquare className="size-4" />, feature: "approvals", section: "sec.pipeline" },
  { href: "/manager/lost-bids", label: "nav.lostBids", icon: <ThumbsDown className="size-4" />, feature: "lost_analysis", section: "sec.pipeline" },
  { href: "/manager/vendor-rates", label: "nav.vendorRates", icon: <TrendingUp className="size-4" />, feature: "vendor_rate_history", section: "sec.pipeline" },
  { href: "/manager/projects", label: "nav.projects", icon: <FolderKanban className="size-4" />, feature: "samptrek", section: "sec.pipeline" },
  { href: "/manager/team", label: "nav.team", icon: <Users className="size-4" />, feature: "team_performance", section: "sec.team" },
  { href: "/manager/workload", label: "nav.workload", icon: <Gauge className="size-4" />, feature: "workload", section: "sec.team" },
  { href: "/manager/people", label: "nav.people", icon: <ClipboardList className="size-4" />, feature: "users", section: "sec.team" },
  { href: "/manager/invitations", label: "nav.invitations", icon: <Ticket className="size-4" />, feature: "users", section: "sec.team" },
  { href: "/manager/chat", label: "nav.chat", icon: <MessagesSquare className="size-4" />, feature: "workspace_chat", section: "sec.communication" },
  { href: "/manager/email", label: "nav.email", icon: <Mail className="size-4" />, feature: "smtp", section: "sec.communication" },
  { href: "/manager/templates", label: "nav.templates", icon: <LayoutTemplate className="size-4" />, feature: "templates", section: "sec.communication" },
  { href: "/manager/schedule", label: "nav.schedule", icon: <CalendarClock className="size-4" />, feature: "scheduling", section: "sec.communication" },
  { href: "/manager/follow-ups", label: "nav.followUps", icon: <Repeat className="size-4" />, feature: "follow_ups", section: "sec.communication" },
  { href: "/manager/workflows", label: "nav.workflows", icon: <GitBranch className="size-4" />, feature: "workflows", section: "sec.communication" },
  { href: "/manager/terms", label: "nav.terms", icon: <Scale className="size-4" />, feature: "terms", section: "sec.communication" },
  { href: "/manager/integrations", label: "nav.integrations", icon: <Plug className="size-4" />, feature: ["sampforce", "samptrek", "sampconnect"], section: "sec.integrations" },
  { href: "/manager/onboarding", label: "nav.onboarding", icon: <UserPlus className="size-4" />, feature: ["client_onboarding", "vendor_onboarding"], badge: "onboarding", section: "sec.directory" },
  { href: "/manager/clients", label: "nav.directory", icon: <Building2 className="size-4" />, feature: "clients", section: "sec.directory" },
  { href: "/manager/activity", label: "nav.activityLog", icon: <History className="size-4" />, feature: "audit", section: "sec.directory" },
];

/** Bid Manager: structured operations layout with a sectioned, colour-coded dark rail. */
export function ManagerShell({ children }: { children: ReactNode }) {
  const { me, ready } = useGuard("manager");
  const pathname = usePathname();
  const nav = useNav(me, NAV);
  const t = useT();
  const look = useAppearance(me, "manager");
  const [open, setOpen] = useState(false);
  const sec = useSectionColors(nav, "manager", "/manager");
  return (
    <div className={`ws ws-manager manager-bg ${look.className}`} style={look.style}>
      <WelcomeGreeting me={me} level="manager" dark={look.mode === "dark"} />
      <LogoIntro dark={look.mode === "dark"} />
      <div className="flex min-h-screen">
        <Sidebar nav={nav} variant="manager" root="/manager" mobileOpen={open} setMobileOpen={setOpen}
          brand={(c) => c ? <Mark size={30} /> : <div><Logo dark height={28} /><div className="mt-2 text-[0.62rem] font-bold uppercase tracking-[0.25em] text-(--accent-2)">{t("hdr.manager")}</div></div>}
          footer={<div className="text-xs"><div className="text-slate-500">Workspace</div><div className="font-semibold text-white">{me?.workspace?.name}</div><div className="text-slate-500">{me?.tenant?.name}</div></div>} />
        <div className="relative min-w-0 flex-1">
          <SectionRibbon {...sec} />
          <header className="manager-rule sticky top-0 z-30 flex h-14 items-center gap-3 border-b px-4 backdrop-blur md:px-6" style={{ background: "var(--header-bg, color-mix(in srgb, var(--surface-solid) 95%, transparent))" }}>
            <MenuButton onClick={() => setOpen(true)} />
            <div className="truncate text-sm"><span className="font-semibold" style={{ color: sec.c2 }}>{sec.name}</span> <span className="muted">/</span> <b>{nav.find((n) => isActive(pathname, n.href, "/manager"))?.label ?? "Operations"}</b></div>
            <div className="ms-auto flex items-center gap-2 md:gap-3"><CommandPalette items={nav.map((n) => ({ href: n.href, label: n.label }))} />{me && <HeaderTools level="manager" />}{me && <UserChip me={me} level="manager" accountHref="/manager/account" />}</div>
          </header>
          <main className="relative mx-auto max-w-[1400px] px-4 py-6 md:px-6"><Ready ready={ready} label="Loading operations"><SubscriptionGate><PageTransition>{children}</PageTransition></SubscriptionGate></Ready></main>
        </div>
      </div>
    </div>
  );
}
