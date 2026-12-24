"use client";
import { ReactNode, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, AlarmClock, Archive, BarChart3, BellRing, Building2, CalendarClock, ChartSpline, CheckSquare, Coins, Contact, Factory, FileSignature, FileStack, FolderKanban, Gauge, GitBranch, HardDrive, Inbox, KeyRound, LayoutGrid, LayoutTemplate, LifeBuoy, ListChecks, Mail, MessagesSquare, Network, Package, Palette, Plug, Plus, Repeat, Scale, Send, ShoppingCart, SlidersHorizontal, Table2, ThumbsDown, Ticket, TrendingUp, UserPlus, Users } from "lucide-react";
import { WelcomeGreeting } from "@/components/features/Welcome";
import { SubscriptionGate } from "@/components/features/subscription/Gate";
import { Logo, LogoIntro, Mark } from "@/components/brand/Logo";
import { useAppearance } from "@/lib/appearance";
import { canUse } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { APP } from "@/lib/routing";
import { CommandPalette, PageTransition, Ready, UserChip, isActive, useGuard, useNav, type NavItem } from "./common";
import { MenuButton, SectionRibbon, Sidebar, useSectionColors } from "./Sidebar";
import { HeaderTools } from "./HeaderTools";
import { ScopeLine } from "./ScopeLine";

const i = "size-4";
/** The one menu of the application. What a person sees follows from their access; the role only adds the few organisation-wide settings. */
const NAV: NavItem[] = [
  { href: APP, label: "nav.overview", memberLabel: "nav.today", icon: <LayoutGrid className={i} />, feature: "dashboard", section: "sec.overview" },
  { href: `${APP}/tasks`, label: "nav.myTasks", icon: <ListChecks className={i} />, feature: "rfqs", section: "sec.overview" },
  { href: `${APP}/reports`, label: "nav.reports", icon: <BarChart3 className={i} />, feature: "reports", section: "sec.overview" },
  { href: `${APP}/analytics`, label: "nav.biddingAnalytics", memberLabel: "nav.myAnalytics", icon: <ChartSpline className={i} />, feature: ["team_performance", "reports"], section: "sec.overview" },
  { href: `${APP}/rfqs`, label: "nav.rfqs", memberLabel: "nav.myRfqs", icon: <Inbox className={i} />, feature: "rfqs", section: "sec.pipeline" },
  { href: `${APP}/bids`, label: "nav.bids", memberLabel: "nav.myBids", icon: <FileStack className={i} />, feature: "bids", section: "sec.pipeline" },
  { href: `${APP}/approvals`, label: "nav.approvals", icon: <CheckSquare className={i} />, feature: "approvals", section: "sec.pipeline" },
  { href: `${APP}/submissions`, label: "nav.submissions", icon: <Send className={i} />, feature: "submissions", section: "sec.pipeline" },
  { href: `${APP}/follow-up-tasks`, label: "nav.followUpTasks", icon: <BellRing className={i} />, feature: "follow_up_tasks", section: "sec.pipeline" },
  { href: `${APP}/lost-bids`, label: "nav.lostBids", icon: <ThumbsDown className={i} />, feature: "lost_analysis", section: "sec.pipeline" },
  { href: `${APP}/procurement`, label: "nav.procurement", icon: <ShoppingCart className={i} />, feature: "procurement", section: "sec.procurement" },
  { href: `${APP}/vendor-rates`, label: "nav.vendorRates", icon: <TrendingUp className={i} />, feature: "vendor_rate_history", section: "sec.procurement" },
  { href: `${APP}/rate-cards`, label: "nav.rateCards", icon: <Table2 className={i} />, feature: "rate_cards", section: "sec.pricing" },
  { href: `${APP}/catalog`, label: "nav.catalog", icon: <Package className={i} />, feature: "catalog", section: "sec.pricing" },
  { href: `${APP}/industries`, label: "nav.industries", icon: <Factory className={i} />, feature: "industry_studio", section: "sec.pricing" },
  { href: `${APP}/contracts`, label: "nav.contracts", icon: <FileSignature className={i} />, feature: "contracts", section: "sec.clients" },
  { href: `${APP}/clients`, label: "nav.clients", icon: <Building2 className={i} />, feature: "clients", section: "sec.clients" },
  { href: `${APP}/projects`, label: "nav.projects", icon: <FolderKanban className={i} />, feature: "samptrek", section: "sec.clients" },
  { href: `${APP}/onboarding`, label: "nav.onboarding", icon: <UserPlus className={i} />, feature: ["client_onboarding", "vendor_onboarding"], badge: "onboarding", section: "sec.clients" },
  { href: `${APP}/people`, label: "nav.people", icon: <Users className={i} />, feature: "users", section: "sec.team" },
  { href: `${APP}/teams`, label: "nav.teams", icon: <Network className={i} />, feature: "users", section: "sec.team" },
  { href: `${APP}/access`, label: "nav.access", icon: <KeyRound className={i} />, superOnly: true, section: "sec.team" },
  { href: `${APP}/invitations`, label: "nav.invitations", icon: <Ticket className={i} />, feature: "users", section: "sec.team" },
  { href: `${APP}/team`, label: "nav.team", icon: <Gauge className={i} />, feature: "team_performance", section: "sec.team" },
  { href: `${APP}/workload`, label: "nav.workload", icon: <Gauge className={i} />, feature: "workload", section: "sec.team" },
  { href: `${APP}/chat`, label: "nav.chat", icon: <MessagesSquare className={i} />, feature: "workspace_chat", section: "sec.communication" },
  { href: `${APP}/chat-directory`, label: "nav.chatDirectory", icon: <Contact className={i} />, feature: "sampconnect", section: "sec.communication" },
  { href: `${APP}/support`, label: "nav.support", icon: <LifeBuoy className={i} />, feature: "support_chat", section: "sec.communication" },
  { href: `${APP}/email`, label: "nav.email", icon: <Mail className={i} />, feature: "smtp", section: "sec.communication" },
  { href: `${APP}/settings/inbox`, label: "nav.inbox", icon: <Inbox className={i} />, feature: "smtp", superOnly: true, section: "sec.communication" },
  { href: `${APP}/templates`, label: "nav.templates", icon: <LayoutTemplate className={i} />, feature: "templates", section: "sec.communication" },
  { href: `${APP}/schedule`, label: "nav.schedule", icon: <CalendarClock className={i} />, feature: "scheduling", section: "sec.automation" },
  { href: `${APP}/follow-ups`, label: "nav.followUps", icon: <Repeat className={i} />, feature: "follow_ups", section: "sec.automation" },
  { href: `${APP}/settings/escalations`, label: "nav.escalations", icon: <AlarmClock className={i} />, feature: "notifications", superOnly: true, section: "sec.automation" },
  { href: `${APP}/workflows`, label: "nav.workflows", icon: <GitBranch className={i} />, feature: "workflows", section: "sec.automation" },
  { href: `${APP}/integrations`, label: "nav.integrations", icon: <Plug className={i} />, feature: ["sampforce", "samptrek", "sampconnect"], section: "sec.integrations" },
  { href: `${APP}/terms`, label: "nav.terms", icon: <Scale className={i} />, feature: "terms", section: "sec.system" },
  { href: `${APP}/settings/currency`, label: "nav.currency", icon: <Coins className={i} />, superOnly: true, section: "sec.system" },
  { href: `${APP}/settings/bidding`, label: "nav.biddingRules", icon: <SlidersHorizontal className={i} />, superOnly: true, section: "sec.system" },
  { href: `${APP}/branding`, label: "nav.branding", icon: <Palette className={i} />, feature: "branding", section: "sec.system" },
  { href: `${APP}/activity`, label: "nav.activity", icon: <Activity className={i} />, feature: "audit", section: "sec.system" },
  { href: `${APP}/system/archive`, label: "nav.archive", icon: <Archive className={i} />, feature: "log_archive", section: "sec.system" },
  { href: `${APP}/system/storage`, label: "nav.storage", icon: <HardDrive className={i} />, feature: "storage", section: "sec.system" },
];
const MOBILE = 5;

/** The application for everyone in an organisation: Super Admins, Admins and Members. */
export function AppShell({ children }: { children: ReactNode }) {
  const { me, ready } = useGuard(["super", "admin", "member"]);
  const pathname = usePathname();
  const nav = useNav(me, NAV);
  const t = useT();
  const level = me?.level ?? "member";
  const look = useAppearance(me, level);
  const [open, setOpen] = useState(false);
  const sec = useSectionColors(nav, "app", APP);
  const brand = me?.tenant?.branding;
  const brandAccent = brand?.accent && (!me?.preferences?.theme || me.preferences.theme === "signature") ? { ["--accent" as string]: brand.accent } : {};
  const logo = brand?.logoUrl ? (/* eslint-disable-next-line @next/next/no-img-element */ <img src={brand.logoUrl} alt="" className="h-8 w-auto" />) : <Logo height={30} dark={look.mode === "dark"} />;
  const mayCreate = !!me && canUse(me, "rfqs", "edit");
  return (
    <div className={`ws ws-app app-bg relative overflow-x-clip pb-20 md:pb-0 ${look.className}`} style={{ ...brandAccent, ...look.style }}>
      <WelcomeGreeting me={me} level={level} dark={look.mode === "dark"} />
      <LogoIntro dark={look.mode === "dark"} />
      <div className="blob start-[-120px] top-[120px] size-[380px] bg-(--accent-2)/30" />
      <div className="blob end-[-160px] top-[-80px] size-[480px] bg-(--accent)/25" style={{ animationDelay: "-6s" }} />
      <div className="relative flex min-h-screen">
        <Sidebar nav={nav} variant="app" root={APP} mobileOpen={open} setMobileOpen={setOpen}
          brand={(c) => c ? <Mark size={34} /> : <div>{logo}<div className="mt-2 truncate text-sm font-extrabold leading-tight text-(--text)" data-no-translate>{brand?.displayName || me?.tenant?.name}</div>{me && <div className="text-[0.64rem] font-semibold uppercase tracking-widest text-(--accent)">{t(`role.${level}`)}</div>}</div>}
          footer={me && <ScopeLine me={me} />} />
        <div className="relative min-w-0 flex-1">
          <SectionRibbon {...sec} />
          <header className="sticky top-0 z-30 border-b backdrop-blur-xl" style={{ background: "var(--header-bg, color-mix(in srgb, var(--surface-solid) 75%, transparent))" }}>
            <div className="mx-auto flex h-16 max-w-[1400px] items-center gap-3 px-4 md:px-8">
              <MenuButton onClick={() => setOpen(true)} />
              <div className="truncate text-sm"><span className="font-extrabold bg-clip-text text-transparent" style={{ backgroundImage: `linear-gradient(90deg, ${sec.c1}, ${sec.c2})` }}>{sec.name}</span></div>
              <div className="ms-auto flex items-center gap-2 md:gap-3">
                {mayCreate && <Link href={`${APP}/rfqs/new`} className="hidden items-center gap-1.5 whitespace-nowrap rounded-full bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] px-4 py-2 text-sm font-bold text-(--accent-ink) transition hover:scale-105 xl:flex"><Plus className="size-4" />{t("hdr.newRfq")}</Link>}
                <CommandPalette items={nav.map((n) => ({ href: n.href, label: n.label }))} />
                {me && <HeaderTools level={level} />}
                {me && <UserChip me={me} level={level} accountHref={`${APP}/account`} />}
              </div>
            </div>
          </header>
          <main className="relative mx-auto max-w-[1400px] px-4 py-8 md:px-8">
            <Ready ready={ready} label="Opening SampBidX"><SubscriptionGate><PageTransition>{children}</PageTransition></SubscriptionGate></Ready>
          </main>
        </div>
      </div>
      <nav className="fixed inset-x-0 bottom-0 z-30 flex justify-around border-t py-2 backdrop-blur md:hidden" style={{ background: "color-mix(in srgb, var(--surface-solid) 95%, transparent)" }} aria-label="Quick menu">
        {nav.filter((n) => n.state === "active").slice(0, MOBILE).map((n) => <Link key={n.href} href={n.href} className={`flex min-w-0 flex-col items-center gap-0.5 px-2 text-[0.68rem] font-bold ${isActive(pathname, n.href, APP) ? "text-(--accent)" : "muted"}`}>{n.icon}<span className="max-w-16 truncate">{n.label}</span></Link>)}
      </nav>
    </div>
  );
}
