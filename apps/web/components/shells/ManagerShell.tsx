"use client";
import { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Building2, CheckSquare, ClipboardList, FileStack, FolderKanban, Gauge, History, Inbox, Mail, MessagesSquare, Plug, UserPlus, Users, ShoppingCart, Table2, LayoutTemplate, CalendarClock, Scale, Repeat, BarChart3, Package, Factory, FileSignature, GitBranch } from "lucide-react";
import { Logo, LogoIntro } from "@/components/brand/Logo";
import { useAppearance } from "@/lib/appearance";
import { useT } from "@/lib/i18n";
import { CommandPalette, NavLink, PageTransition, Ready, UserChip, isActive, useGuard, useNav, type NavItem } from "./common";
import { HeaderTools } from "./HeaderTools";

const NAV: NavItem[] = [
  { href: "/manager", label: "nav.opsBoard", icon: <Gauge className="size-4" />, feature: "dashboard", section: "sec.overview" },
  { href: "/manager/reports", label: "nav.reports", icon: <BarChart3 className="size-4" />, feature: "reports", section: "sec.overview" },
  { href: "/manager/rfqs", label: "nav.rfqInbox", icon: <Inbox className="size-4" />, feature: "rfqs", section: "sec.pipeline" },
  { href: "/manager/bids", label: "nav.bidsQuotes", icon: <FileStack className="size-4" />, feature: "bids", section: "sec.pipeline" },
  { href: "/manager/procurement", label: "nav.procurement", icon: <ShoppingCart className="size-4" />, feature: "procurement", section: "sec.pipeline" },
  { href: "/manager/rate-cards", label: "nav.rateCards", icon: <Table2 className="size-4" />, feature: "rate_cards", section: "sec.pipeline" },
  { href: "/manager/catalog", label: "nav.catalog", icon: <Package className="size-4" />, feature: "catalog", section: "sec.pipeline" },
  { href: "/manager/industries", label: "nav.industries", icon: <Factory className="size-4" />, feature: "industry_studio", section: "sec.pipeline" },
  { href: "/manager/contracts", label: "nav.contracts", icon: <FileSignature className="size-4" />, feature: "contracts", section: "sec.pipeline" },
  { href: "/manager/approvals", label: "nav.approvals", icon: <CheckSquare className="size-4" />, feature: "approvals", section: "sec.pipeline" },
  { href: "/manager/projects", label: "nav.projects", icon: <FolderKanban className="size-4" />, feature: "samptrek", section: "sec.pipeline" },
  { href: "/manager/team", label: "nav.team", icon: <Users className="size-4" />, feature: "team_performance", section: "sec.team" },
  { href: "/manager/people", label: "nav.people", icon: <ClipboardList className="size-4" />, feature: "users", section: "sec.team" },
  { href: "/manager/chat", label: "nav.chat", icon: <MessagesSquare className="size-4" />, feature: "workspace_chat", section: "sec.communication" },
  { href: "/manager/email", label: "nav.email", icon: <Mail className="size-4" />, feature: "smtp", section: "sec.communication" },
  { href: "/manager/templates", label: "nav.templates", icon: <LayoutTemplate className="size-4" />, feature: "templates", section: "sec.communication" },
  { href: "/manager/schedule", label: "nav.schedule", icon: <CalendarClock className="size-4" />, feature: "scheduling", section: "sec.communication" },
  { href: "/manager/follow-ups", label: "nav.followUps", icon: <Repeat className="size-4" />, feature: "follow_ups", section: "sec.communication" },
  { href: "/manager/workflows", label: "nav.workflows", icon: <GitBranch className="size-4" />, feature: "workflows", section: "sec.communication" },
  { href: "/manager/terms", label: "nav.terms", icon: <Scale className="size-4" />, feature: "terms", section: "sec.communication" },
  { href: "/manager/integrations", label: "nav.integrations", icon: <Plug className="size-4" />, feature: ["sampforce", "samptrek", "sampconnect"], section: "sec.integrations" },
  { href: "/manager/onboarding", label: "nav.onboarding", icon: <UserPlus className="size-4" />, feature: ["client_onboarding", "vendor_onboarding"], section: "sec.directory" },
  { href: "/manager/clients", label: "nav.directory", icon: <Building2 className="size-4" />, feature: "clients", section: "sec.directory" },
  { href: "/manager/activity", label: "nav.activityLog", icon: <History className="size-4" />, feature: "audit", section: "sec.directory" },
];

/** Bid Manager: structured operations layout with sectioned sidebar. */
export function ManagerShell({ children }: { children: ReactNode }) {
  const { me, ready } = useGuard("manager");
  const pathname = usePathname();
  const nav = useNav(me, NAV);
  const t = useT();
  const look = useAppearance(me, "manager");
  const sections = [...new Set(nav.map((n) => n.section))];
  return (
    <div className={`ws ws-manager manager-bg ${look.className}`} style={look.style}>
      <LogoIntro dark={look.mode === "dark"} />
      <div className="flex min-h-screen">
        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-e text-slate-300 lg:flex" style={{ background: "var(--sidebar-bg, #0c1f24)", ["--nav-active" as string]: "color-mix(in srgb, var(--accent-2) 22%, transparent)" }}>
          <div className="border-b border-white/10 px-5 py-5"><Logo dark height={28} /><div className="mt-2 text-[0.65rem] font-bold uppercase tracking-[0.25em] text-(--accent-2)">{t("hdr.manager")}</div></div>
          <nav className="flex-1 overflow-y-auto px-3 py-4 scroll-thin" aria-label="Bid Manager">
            {sections.map((s) => (
              <div key={s} className="mb-5">
                <div className="px-3 pb-2 text-[0.65rem] font-bold uppercase tracking-widest text-slate-500">{s}</div>
                {nav.filter((n) => n.section === s).map((i) => {
                  const active = isActive(pathname, i.href, "/manager");
                  return (
                    <NavLink key={i.href} item={i} active={active} pillId="mgr-nav" className="flex items-center gap-3 rounded-md px-3 py-2 text-sm transition hover:bg-white/5 hover:text-white" activeClass="text-white! font-semibold">
                      {active && <span className="absolute start-0 top-1 bottom-1 w-[3px] rounded bg-(--accent-2)" />}
                    </NavLink>
                  );
                })}
              </div>
            ))}
          </nav>
          <div className="border-t border-white/10 px-5 py-4 text-xs"><div className="text-slate-500">Workspace</div><div className="font-semibold text-white">{me?.workspace?.name}</div><div className="text-slate-500">{me?.tenant?.name}</div></div>
        </aside>
        <div className="min-w-0 flex-1">
          <header className="manager-rule sticky top-0 z-30 flex h-14 items-center gap-3 border-b px-4 backdrop-blur md:px-6" style={{ background: "var(--header-bg, color-mix(in srgb, var(--surface-solid) 95%, transparent))" }}>
            <div className="truncate text-sm"><span className="muted">{me?.tenant?.name} /</span> <b>{nav.find((n) => isActive(pathname, n.href, "/manager"))?.label ?? "Operations"}</b></div>
            <div className="ms-auto flex items-center gap-2 md:gap-3"><CommandPalette items={nav.map((n) => ({ href: n.href, label: n.label }))} />{me && <HeaderTools level="manager" />}{me && <UserChip me={me} level="manager" accountHref="/manager/account" />}</div>
          </header>
          <nav className="flex gap-1 overflow-x-auto border-b bg-(--surface-solid) px-3 py-2 lg:hidden" aria-label="Manager mobile">
            {nav.map((i) => <a key={i.href} href={i.href} className={`whitespace-nowrap rounded px-3 py-1.5 text-xs ${isActive(pathname, i.href, "/manager") ? "bg-(--accent) text-(--accent-ink)" : "muted"}`}>{i.label}</a>)}
          </nav>
          <main className="mx-auto max-w-[1400px] px-4 py-6 md:px-6"><Ready ready={ready} label="Loading operations"><PageTransition>{children}</PageTransition></Ready></main>
        </div>
      </div>
    </div>
  );
}
