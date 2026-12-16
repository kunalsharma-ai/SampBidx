"use client";
import { ReactNode, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Activity, Boxes, Building2, CreditCard, Gauge, Settings2, ShieldCheck, UserCog } from "lucide-react";
import { Logo, LogoIntro, Mark } from "@/components/brand/Logo";
import { CommandPalette, NavLink, PageTransition, Ready, UserChip, isActive, useGuard, useNav, type NavItem } from "./common";

const NAV: NavItem[] = [
  { href: "/console", label: "Command Deck", icon: <Gauge className="size-[18px]" /> },
  { href: "/console/clients", label: "Clients", icon: <Building2 className="size-[18px]" /> },
  { href: "/console/plans", label: "Plans and Pricing", icon: <CreditCard className="size-[18px]" /> },
  { href: "/console/features", label: "Feature Library", icon: <Boxes className="size-[18px]" /> },
  { href: "/console/settings", label: "Global Settings", icon: <Settings2 className="size-[18px]" /> },
  { href: "/console/audit", label: "Audit and Logins", icon: <Activity className="size-[18px]" /> },
  { href: "/console/account", label: "My Security", icon: <UserCog className="size-[18px]" /> },
];

function Clock() {
  const [t, setT] = useState<string>("");
  useEffect(() => {
    const f = () => setT(new Date().toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
    f();
    const i = setInterval(f, 1000);
    return () => clearInterval(i);
  }, []);
  return <span className="tabular-nums">{t}</span>;
}

/** Console Admin: dark, premium control center with a neon icon rail. */
export function ConsoleShell({ children }: { children: ReactNode }) {
  const { me, ready } = useGuard("console");
  const pathname = usePathname();
  const nav = useNav(me, NAV);
  return (
    <div className="ws ws-console console-bg">
      <LogoIntro dark />
      <div className="console-grid pointer-events-none fixed inset-0" />
      <div className="relative flex min-h-screen">
        <aside className="sticky top-0 hidden h-screen w-[260px] shrink-0 flex-col border-r border-white/5 bg-[#060a14]/70 px-4 py-6 backdrop-blur-xl lg:flex" style={{ ["--nav-active" as string]: "linear-gradient(90deg, rgba(251,191,36,0.16), rgba(249,115,22,0.04))" }}>
          <Logo dark animated height={36} className="mb-2 px-2" />
          <div className="mb-8 px-2 text-[0.65rem] font-bold uppercase tracking-[0.3em] text-amber-300/80">Console Admin</div>
          <nav className="flex flex-1 flex-col gap-1" aria-label="Console">
            {nav.map((i) => {
              const active = isActive(pathname, i.href, "/console");
              return (
                <NavLink key={i.href} item={i} active={active} pillId="console-nav" className="group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-400 transition hover:text-white" activeClass="text-white!">
                  {active && <span className="absolute -left-4 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-[linear-gradient(180deg,#fbbf24,#f97316)] shadow-[0_0_14px_#f97316]" />}
                </NavLink>
              );
            })}
          </nav>
          <div className="card mt-6 flex items-center gap-3 p-3 text-xs">
            <ShieldCheck className="size-5 text-emerald-300" />
            <div><div className="font-semibold text-white">Secure session</div><div className="muted">{me?.mfaEnabled ? "Two-step on" : "Turn on two-step"}</div></div>
          </div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-white/5 bg-[#070b16]/60 px-4 backdrop-blur-xl md:px-8">
            <Mark size={30} className="lg:hidden" />
            <CommandPalette items={NAV.map((n) => ({ href: n.href, label: n.label }))} />
            <div className="ml-auto flex items-center gap-4 text-xs muted">
              <span className="hidden items-center gap-2 md:flex"><span className="pulse-dot size-2 rounded-full bg-emerald-400" />Live · <Clock /></span>
              {me && <UserChip me={me} level="console" accountHref="/console/account" />}
            </div>
          </header>
          <nav className="flex gap-1 overflow-x-auto border-b border-white/5 px-3 py-2 lg:hidden" aria-label="Console mobile">
            {nav.map((i) => <a key={i.href} href={i.href} className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs ${isActive(pathname, i.href, "/console") ? "bg-white/10 text-white" : "muted"}`}>{i.label}</a>)}
          </nav>
          <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-8 md:px-8">
            <Ready ready={ready} label="Loading console"><PageTransition>{children}</PageTransition></Ready>
          </main>
        </div>
      </div>
    </div>
  );
}
