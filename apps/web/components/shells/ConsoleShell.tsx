"use client";
import { WelcomeExperience } from "@/components/features/welcome/WelcomeExperience";
import { ReactNode, useEffect, useState } from "react";
import { Activity, Award, Boxes, Building2, CalendarClock, Camera, CreditCard, Database, DatabaseBackup, Fingerprint, Gauge, Globe, HardDrive, KeySquare, LifeBuoy, LogIn, Mail, MessageSquareHeart, Radio, Receipt, Settings2, ShieldCheck, Sparkles, SlidersHorizontal, TrendingUp, UserCog, UserPlus, Users } from "lucide-react";
import { Logo, Mark } from "@/components/brand/Logo";
import { useAppearance } from "@/lib/appearance";
import { useT } from "@/lib/i18n";
import { CommandPalette, PageTransition, Ready, UserChip, useGuard, useNav, type NavItem } from "./common";
import { MenuButton, SectionRibbon, Sidebar, useSectionColors } from "./Sidebar";
import { CaptureTab } from "@/components/features/capture/Capture";
import { HeaderTools } from "./HeaderTools";

const NAV: NavItem[] = [
  { href: "/console", label: "nav.commandDeck", icon: <Gauge className="size-[18px]" />, section: "sec.overview" },
  { href: "/console/team-status", label: "nav.teamStatus", icon: <Radio className="size-[18px]" />, section: "sec.overview" },
  { href: "/console/work-status", label: "nav.workStatus", icon: <TrendingUp className="size-[18px]" />, section: "sec.overview" },
  { href: "/console/employee-performance", label: "nav.employeePerformance", icon: <Award className="size-[18px]" />, section: "sec.overview" },
  { href: "/console/captures", label: "nav.captures", icon: <Camera className="size-[18px]" />, section: "sec.overview" },
  { href: "/console/feedback", label: "nav.feedback", icon: <MessageSquareHeart className="size-[18px]" />, section: "sec.overview" },
  { href: "/console/clients", label: "nav.clients", icon: <Building2 className="size-[18px]" />, section: "sec.commercial" },
  { href: "/console/users", label: "nav.users", icon: <Users className="size-[18px]" />, section: "sec.commercial" },
  { href: "/console/plans", label: "nav.plans", icon: <CreditCard className="size-[18px]" />, section: "sec.commercial" },
  { href: "/console/subscriptions", label: "nav.subscriptions", icon: <CalendarClock className="size-[18px]" />, section: "sec.commercial" },
  { href: "/console/companies", label: "nav.companies", icon: <Receipt className="size-[18px]" />, section: "sec.commercial" },
  { href: "/console/control", label: "nav.control", icon: <SlidersHorizontal className="size-[18px]" />, section: "sec.overview" },
  { href: "/console/website", label: "nav.website", icon: <Globe className="size-[18px]" />, section: "sec.commercial" },
  { href: "/console/features", label: "nav.features", icon: <Boxes className="size-[18px]" />, section: "sec.platform" },
  { href: "/console/master-data", label: "nav.catalogue", icon: <Database className="size-[18px]" />, section: "sec.platform" },
  { href: "/console/registrations", label: "nav.registrations", icon: <UserPlus className="size-[18px]" />, section: "sec.commercial" },
  { href: "/console/email", label: "nav.email", icon: <Mail className="size-[18px]" />, section: "sec.platform" },
  { href: "/console/sampguard", label: "nav.sampguard", icon: <Fingerprint className="size-[18px]" />, section: "sec.platform" },
  { href: "/console/sign-in", label: "nav.signIn", icon: <LogIn className="size-[18px]" />, section: "sec.security" },
  { href: "/console/welcome", label: "nav.welcome", icon: <Sparkles className="size-[18px]" />, section: "sec.platform" },
  { href: "/console/permissions", label: "nav.permissions", icon: <KeySquare className="size-[18px]" />, section: "sec.platform" },
  { href: "/console/support", label: "nav.supportInbox", icon: <LifeBuoy className="size-[18px]" />, section: "sec.system" },
  { href: "/console/settings", label: "nav.settings", icon: <Settings2 className="size-[18px]" />, section: "sec.platform" },
  { href: "/console/audit", label: "nav.audit", icon: <Activity className="size-[18px]" />, section: "sec.system" },
  { href: "/console/backups", label: "nav.backups", icon: <DatabaseBackup className="size-[18px]" />, section: "sec.system" },
  { href: "/console/storage", label: "nav.storage", icon: <HardDrive className="size-[18px]" />, section: "sec.system" },
  { href: "/console/account", label: "nav.security", icon: <UserCog className="size-[18px]" />, section: "sec.security" },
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

/** Console Admin: dark, premium control center with a neon, sectioned left rail. */
export function ConsoleShell({ children }: { children: ReactNode }) {
  const { me, ready } = useGuard("console");
  const nav = useNav(me, NAV);
  const t = useT();
  const look = useAppearance(me, "console");
  const [open, setOpen] = useState(false);
  const sec = useSectionColors(nav, "console", "/console");
  return (
    <div data-role="console" className={`ws ws-console console-bg ${look.className}`} style={look.style}>
      <WelcomeExperience portal="console" me={me} level="console" dark={look.mode === "dark"} />
      <div className="console-grid pointer-events-none fixed inset-0" />
      <div className="relative flex min-h-screen">
        <Sidebar nav={nav} variant="console" root="/console" mobileOpen={open} setMobileOpen={setOpen}
          brand={(c) => c ? <Mark size={34} /> : <div><Logo dark animated height={34} /><div className="mt-1 text-[0.62rem] font-bold uppercase tracking-[0.3em] text-(--accent)">{t("hdr.console")}</div></div>}
          footer={<div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 p-3 text-xs"><ShieldCheck className="size-5 text-emerald-300" /><div><div className="font-semibold text-white">Secure session</div><div className="text-slate-400">{me?.mfaEnabled ? "Two-step on" : "Turn on two-step"}</div></div></div>} />
        <div className="relative flex min-w-0 flex-1 flex-col">
          <CaptureTab />
          <SectionRibbon {...sec} />
          <header className="tight-head sticky top-0 z-30 flex h-16 items-center gap-3 border-b px-4 backdrop-blur-xl md:px-8" style={{ background: "var(--header-bg, color-mix(in srgb, var(--bg) 70%, transparent))" }}>
            <MenuButton onClick={() => setOpen(true)} />
            <Mark size={30} className="max-[499px]:hidden lg:hidden" />
            <CommandPalette items={nav.map((n) => ({ href: n.href, label: n.label }))} />
            <div className="ms-auto flex items-center gap-2 text-xs muted sm:gap-3">
              <span className="hidden items-center gap-2 xl:flex"><span className="pulse-dot size-2 rounded-full bg-emerald-400" />Live · <Clock /></span>
              {me && <HeaderTools level="console" />}
              {me && <UserChip me={me} level="console" accountHref="/console/account" profileHref="/console/profile" />}
            </div>
          </header>
          <main className="page-end relative mx-auto w-full max-w-[1720px] flex-1 px-4 pt-8 md:px-8">
            <Ready ready={ready} label="Loading console"><PageTransition role="console">{children}</PageTransition></Ready>
          </main>
        </div>
      </div>
    </div>
  );
}
