"use client";
import { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Building2, CheckSquare, ClipboardList, FileStack, Gauge, History, Inbox, Users } from "lucide-react";
import { Logo, LogoIntro } from "@/components/brand/Logo";
import { CommandPalette, NavLink, PageTransition, Ready, UserChip, isActive, useGuard, useNav, type NavItem } from "./common";

const NAV: NavItem[] = [
  { href: "/manager", label: "Operations board", icon: <Gauge className="size-4" />, feature: "dashboard", section: "Overview" },
  { href: "/manager/rfqs", label: "RFQ Inbox", icon: <Inbox className="size-4" />, feature: "rfqs", section: "Pipeline" },
  { href: "/manager/bids", label: "Bids and quotations", icon: <FileStack className="size-4" />, feature: "bids", section: "Pipeline" },
  { href: "/manager/approvals", label: "Approvals", icon: <CheckSquare className="size-4" />, feature: "approvals", section: "Pipeline" },
  { href: "/manager/team", label: "Team", icon: <Users className="size-4" />, feature: "team_performance", section: "Team" },
  { href: "/manager/people", label: "People", icon: <ClipboardList className="size-4" />, feature: "users", section: "Team" },
  { href: "/manager/clients", label: "Clients and vendors", icon: <Building2 className="size-4" />, feature: "clients", section: "Directory" },
  { href: "/manager/activity", label: "Activity log", icon: <History className="size-4" />, feature: "audit", section: "Directory" },
];

/** Bid Manager: structured operations layout with sectioned sidebar. */
export function ManagerShell({ children }: { children: ReactNode }) {
  const { me, ready } = useGuard("manager");
  const pathname = usePathname();
  const nav = useNav(me, NAV);
  const sections = [...new Set(nav.map((n) => n.section))];
  return (
    <div className="ws ws-manager manager-bg">
      <LogoIntro dark={false} />
      <div className="flex min-h-screen">
        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r bg-[#0c1f24] text-slate-300 lg:flex" style={{ ["--nav-active" as string]: "rgba(20,184,166,0.16)" }}>
          <div className="border-b border-white/10 px-5 py-5"><Logo dark height={28} /><div className="mt-2 text-[0.65rem] font-bold uppercase tracking-[0.25em] text-teal-300">Bid Manager</div></div>
          <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Bid Manager">
            {sections.map((s) => (
              <div key={s} className="mb-5">
                <div className="px-3 pb-2 text-[0.65rem] font-bold uppercase tracking-widest text-slate-500">{s}</div>
                {nav.filter((n) => n.section === s).map((i) => {
                  const active = isActive(pathname, i.href, "/manager");
                  return (
                    <NavLink key={i.href} item={i} active={active} pillId="mgr-nav" className="flex items-center gap-3 rounded-md px-3 py-2 text-sm transition hover:bg-white/5 hover:text-white" activeClass="text-white! font-semibold">
                      {active && <span className="absolute left-0 top-1 bottom-1 w-[3px] rounded bg-teal-400" />}
                    </NavLink>
                  );
                })}
              </div>
            ))}
          </nav>
          <div className="border-t border-white/10 px-5 py-4 text-xs"><div className="text-slate-500">Workspace</div><div className="font-semibold text-white">{me?.workspace?.name}</div><div className="text-slate-500">{me?.tenant?.name}</div></div>
        </aside>
        <div className="min-w-0 flex-1">
          <header className="manager-rule sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-white/95 px-4 backdrop-blur md:px-6">
            <div className="text-sm"><span className="muted">{me?.tenant?.name} /</span> <b>{nav.find((n) => isActive(pathname, n.href, "/manager"))?.label ?? "Operations"}</b></div>
            <div className="ml-auto flex items-center gap-3"><CommandPalette items={NAV.map((n) => ({ href: n.href, label: n.label }))} />{me && <UserChip me={me} level="manager" accountHref="/manager/account" />}</div>
          </header>
          <nav className="flex gap-1 overflow-x-auto border-b bg-white px-3 py-2 lg:hidden" aria-label="Manager mobile">
            {nav.map((i) => <a key={i.href} href={i.href} className={`whitespace-nowrap rounded px-3 py-1.5 text-xs ${isActive(pathname, i.href, "/manager") ? "bg-teal-700 text-white" : "muted"}`}>{i.label}</a>)}
          </nav>
          <main className="mx-auto max-w-[1400px] px-4 py-6 md:px-6"><Ready ready={ready} label="Loading operations"><PageTransition>{children}</PageTransition></Ready></main>
        </div>
      </div>
    </div>
  );
}
