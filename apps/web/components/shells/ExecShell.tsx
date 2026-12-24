"use client";
import { WelcomeGreeting } from "@/components/features/Welcome";
import { SubscriptionGate } from "@/components/features/subscription/Gate";
import { ReactNode, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { Building2, FileStack, FolderKanban, Inbox, Mail, MessagesSquare, Plug, Plus, Sun, UserPlus, ShoppingCart, Table2, LayoutTemplate, CalendarClock, Scale, Repeat, BarChart3, Package, ListChecks, ChartSpline, Send, BellRing, TrendingUp } from "lucide-react";
import { Logo, LogoIntro, Mark } from "@/components/brand/Logo";
import { canUse } from "@/lib/hooks";
import { useAppearance } from "@/lib/appearance";
import { useT } from "@/lib/i18n";
import { PageTransition, Ready, UserChip, isActive, useGuard, useNav, type NavItem } from "./common";
import { MenuButton, SectionRibbon, Sidebar, useSectionColors } from "./Sidebar";
import { HeaderTools } from "./HeaderTools";

const NAV: NavItem[] = [
  { href: "/exec", label: "nav.today", icon: <Sun className="size-4" />, feature: "dashboard", section: "sec.myWork" },
  { href: "/exec/tasks", label: "nav.myTasks", icon: <ListChecks className="size-4" />, feature: "rfqs", section: "sec.myWork" },
  { href: "/exec/reports", label: "nav.reports", icon: <BarChart3 className="size-4" />, feature: "reports", section: "sec.myWork" },
  { href: "/exec/analytics", label: "nav.myAnalytics", icon: <ChartSpline className="size-4" />, feature: "reports", section: "sec.myWork" },
  { href: "/exec/rfqs", label: "nav.myRfqs", icon: <Inbox className="size-4" />, feature: "rfqs", section: "sec.myWork" },
  { href: "/exec/bids", label: "nav.myBids", icon: <FileStack className="size-4" />, feature: "bids", section: "sec.myWork" },
  { href: "/exec/submissions", label: "nav.submissions", icon: <Send className="size-4" />, feature: "submissions", section: "sec.myWork" },
  { href: "/exec/follow-up-tasks", label: "nav.followUpTasks", icon: <BellRing className="size-4" />, feature: "follow_up_tasks", section: "sec.myWork" },
  { href: "/exec/procurement", label: "nav.procurement", icon: <ShoppingCart className="size-4" />, feature: "procurement", section: "sec.pricing" },
  { href: "/exec/rate-cards", label: "nav.rateCards", icon: <Table2 className="size-4" />, feature: "rate_cards", section: "sec.pricing" },
  { href: "/exec/vendor-rates", label: "nav.vendorRates", icon: <TrendingUp className="size-4" />, feature: "vendor_rate_history", section: "sec.pricing" },
  { href: "/exec/catalog", label: "nav.catalog", icon: <Package className="size-4" />, feature: "catalog", section: "sec.pricing" },
  { href: "/exec/clients", label: "nav.clients", icon: <Building2 className="size-4" />, feature: "clients", section: "sec.clients" },
  { href: "/exec/projects", label: "nav.projects", icon: <FolderKanban className="size-4" />, feature: "samptrek", section: "sec.clients" },
  { href: "/exec/onboarding", label: "nav.onboarding", icon: <UserPlus className="size-4" />, feature: ["client_onboarding", "vendor_onboarding"], badge: "onboarding", section: "sec.clients" },
  { href: "/exec/terms", label: "nav.terms", icon: <Scale className="size-4" />, feature: "terms", section: "sec.clients" },
  { href: "/exec/chat", label: "nav.chat", icon: <MessagesSquare className="size-4" />, feature: "workspace_chat", section: "sec.communication" },
  { href: "/exec/email", label: "nav.email", icon: <Mail className="size-4" />, feature: "smtp", section: "sec.communication" },
  { href: "/exec/templates", label: "nav.templates", icon: <LayoutTemplate className="size-4" />, feature: "templates", section: "sec.communication" },
  { href: "/exec/schedule", label: "nav.schedule", icon: <CalendarClock className="size-4" />, feature: "scheduling", section: "sec.communication" },
  { href: "/exec/follow-ups", label: "nav.followUps", icon: <Repeat className="size-4" />, feature: "follow_ups", section: "sec.communication" },
  { href: "/exec/integrations", label: "nav.integrations", icon: <Plug className="size-4" />, feature: ["sampforce", "samptrek", "sampconnect"], section: "sec.integrations" },
];
const MOBILE = 5;

/** Bid Executive: light, quick and task-focused with a floating action button. */
export function ExecShell({ children }: { children: ReactNode }) {
  const { me, ready } = useGuard("executive");
  const pathname = usePathname();
  const nav = useNav(me, NAV);
  const t = useT();
  const look = useAppearance(me, "executive");
  const [open, setOpen] = useState(false);
  const sec = useSectionColors(nav, "exec", "/exec");
  return (
    <div className={`ws ws-exec exec-bg pb-24 md:pb-0 ${look.className}`} style={look.style}>
      <WelcomeGreeting me={me} level="executive" dark={look.mode === "dark"} />
      <LogoIntro dark={look.mode === "dark"} />
      <div className="flex min-h-screen">
      <Sidebar nav={nav} variant="exec" root="/exec" mobileOpen={open} setMobileOpen={setOpen}
        brand={(c) => c ? <Mark size={30} /> : <div><Logo height={28} dark={look.mode === "dark"} /><span className="mt-2 inline-block rounded-full bg-(--surface-2) px-3 py-1 text-[0.66rem] font-extrabold uppercase tracking-wider text-(--accent)">{t("hdr.exec")}</span></div>} />
      <div className="relative min-w-0 flex-1">
      <SectionRibbon {...sec} />
      <header className="sticky top-0 z-30 border-b backdrop-blur" style={{ background: "var(--header-bg, color-mix(in srgb, var(--surface-solid) 85%, transparent))" }}>
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4">
          <MenuButton onClick={() => setOpen(true)} />
          <div className="truncate text-sm font-extrabold" style={{ color: sec.c2 }}>{sec.name}</div>
          <div className="ms-auto flex items-center gap-2">
            {me && canUse(me, "rfqs", "edit") && <Link href="/exec/rfqs/new" className="hidden items-center gap-1.5 rounded-full bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] px-4 py-2 text-sm font-extrabold text-(--accent-ink) shadow-[0_10px_24px_-12px_var(--accent)] transition hover:scale-105 xl:flex"><Plus className="size-4" />{t("hdr.newRfq")}</Link>}
            {me && <HeaderTools level="executive" />}
            {me && <UserChip me={me} level="executive" accountHref="/exec/account" />}
          </div>
        </div>
      </header>
      <main className="relative mx-auto max-w-6xl px-4 py-6"><Ready ready={ready} label="Getting your day ready"><SubscriptionGate><PageTransition>{children}</PageTransition></SubscriptionGate></Ready></main>
      </div>
      </div>
      {me && canUse(me, "rfqs", "edit") && (
        <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", delay: 0.4 }} className="fixed bottom-24 end-5 z-40 md:bottom-8 xl:hidden">
          <Link href="/exec/rfqs/new" className="flex items-center gap-2 rounded-full bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] px-5 py-3.5 font-extrabold text-(--accent-ink) shadow-[0_14px_30px_-10px_var(--accent)] transition hover:scale-105 md:bottom-8"><Plus className="size-5" />{t("hdr.newRfq")}</Link>
        </motion.div>
      )}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex justify-around border-t py-2 backdrop-blur md:hidden" style={{ background: "color-mix(in srgb, var(--surface-solid) 95%, transparent)" }} aria-label="Bid Executive mobile">
        {nav.slice(0, MOBILE).map((i) => <Link key={i.href} href={i.href} className={`flex flex-col items-center gap-0.5 px-2 text-[0.68rem] font-bold ${isActive(pathname, i.href, "/exec") ? "text-(--accent)" : "muted"}`}>{i.icon}{i.label}</Link>)}
      </nav>
    </div>
  );
}
