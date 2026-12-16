"use client";
import { ReactNode, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Activity, Boxes, Building2, CreditCard, Gauge, KeySquare, LifeBuoy, Settings2, ShieldCheck, UserCog, HardDrive } from "lucide-react";
import { Logo, LogoIntro, Mark } from "@/components/brand/Logo";
import { useAppearance } from "@/lib/appearance";
import { useT } from "@/lib/i18n";
import { CommandPalette, NavLink, PageTransition, Ready, UserChip, isActive, useGuard, useNav, type NavItem } from "./common";
import { HeaderTools } from "./HeaderTools";

const NAV: NavItem[] = [
  { href: "/console", label: "nav.commandDeck", icon: <Gauge className="size-[18px]" /> },
  { href: "/console/clients", label: "nav.clients", icon: <Building2 className="size-[18px]" /> },
  { href: "/console/plans", label: "nav.plans", icon: <CreditCard className="size-[18px]" /> },
  { href: "/console/features", label: "nav.features", icon: <Boxes className="size-[18px]" /> },
  { href: "/console/permissions", label: "nav.permissions", icon: <KeySquare className="size-[18px]" /> },
  { href: "/console/support", label: "nav.supportInbox", icon: <LifeBuoy className="size-[18px]" /> },
  { href: "/console/settings", label: "nav.settings", icon: <Settings2 className="size-[18px]" /> },
  { href: "/console/audit", label: "nav.audit", icon: <Activity className="size-[18px]" /> },
  { href: "/console/storage", label: "nav.storage", icon: <HardDrive className="size-[18px]" /> },
  { href: "/console/account", label: "nav.security", icon: <UserCog className="size-[18px]" /> },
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
  const t = useT();
  const look = useAppearance(me, "console");
  return (
    <div className={`ws ws-console console-bg ${look.className}`} style={look.style}>
      <LogoIntro dark={look.mode === "dark"} />
      <div className="console-grid pointer-events-none fixed inset-0" />
      <div className="relative flex min-h-screen">
        <aside className="sticky top-0 hidden h-screen w-[268px] shrink-0 flex-col border-e border-white/5 px-4 py-6 backdrop-blur-xl lg:flex" style={{ background: "var(--sidebar-bg, rgba(6,10,20,0.78))", ["--nav-active" as string]: "linear-gradient(90deg, color-mix(in srgb, var(--accent) 18%, transparent), transparent)" }}>
          <Logo dark animated height={36} className="mb-2 px-2" />
          <div className="mb-8 px-2 text-[0.65rem] font-bold uppercase tracking-[0.3em] text-(--accent)">{t("hdr.console")}</div>
          <nav className="flex flex-1 flex-col gap-1 overflow-y-auto scroll-thin" aria-label="Console">
            {nav.map((i) => {
              const active = isActive(pathname, i.href, "/console");
              return (
                <NavLink key={i.href} item={i} active={active} pillId="console-nav" className="group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-400 transition hover:text-white" activeClass="text-white!">
                  {active && <span className="absolute -start-4 top-1/2 h-6 w-1 -translate-y-1/2 rounded-e-full bg-[linear-gradient(180deg,var(--accent),var(--accent-2))] shadow-[0_0_14px_var(--accent-2)]" />}
                </NavLink>
              );
            })}
          </nav>
          <div className="mt-6 flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 p-3 text-xs">
            <ShieldCheck className="size-5 text-emerald-300" />
            <div><div className="font-semibold text-white">Secure session</div><div className="text-slate-400">{me?.mfaEnabled ? "Two-step on" : "Turn on two-step"}</div></div>
          </div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b px-4 backdrop-blur-xl md:px-8" style={{ background: "var(--header-bg, color-mix(in srgb, var(--bg) 70%, transparent))" }}>
            <Mark size={30} className="lg:hidden" />
            <CommandPalette items={nav.map((n) => ({ href: n.href, label: n.label }))} />
            <div className="ms-auto flex items-center gap-3 text-xs muted">
              <span className="hidden items-center gap-2 xl:flex"><span className="pulse-dot size-2 rounded-full bg-emerald-400" />Live · <Clock /></span>
              {me && <HeaderTools level="console" />}
              {me && <UserChip me={me} level="console" accountHref="/console/account" />}
            </div>
          </header>
          <nav className="flex gap-1 overflow-x-auto border-b px-3 py-2 lg:hidden" aria-label="Console mobile">
            {nav.map((i) => <a key={i.href} href={i.href} className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs ${isActive(pathname, i.href, "/console") ? "bg-(--surface-2) text-(--text)" : "muted"}`}>{i.label}</a>)}
          </nav>
          <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-8 md:px-8">
            <Ready ready={ready} label="Loading console"><PageTransition>{children}</PageTransition></Ready>
          </main>
        </div>
      </div>
    </div>
  );
}
