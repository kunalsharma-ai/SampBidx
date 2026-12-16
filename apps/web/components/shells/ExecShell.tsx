"use client";
import { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { Building2, FileStack, Inbox, Plus, Sun } from "lucide-react";
import { Logo, LogoIntro } from "@/components/brand/Logo";
import { canUse } from "@/lib/hooks";
import { NavLink, PageTransition, Ready, UserChip, isActive, useGuard, useNav, type NavItem } from "./common";

const NAV: NavItem[] = [
  { href: "/exec", label: "Today", icon: <Sun className="size-4" />, feature: "dashboard" },
  { href: "/exec/rfqs", label: "My RFQs", icon: <Inbox className="size-4" />, feature: "rfqs" },
  { href: "/exec/bids", label: "My bids", icon: <FileStack className="size-4" />, feature: "bids" },
  { href: "/exec/clients", label: "Clients", icon: <Building2 className="size-4" />, feature: "clients" },
];

/** Bid Executive: light, quick and task-focused with a floating action button. */
export function ExecShell({ children }: { children: ReactNode }) {
  const { me, ready } = useGuard("executive");
  const pathname = usePathname();
  const nav = useNav(me, NAV);
  return (
    <div className="ws ws-exec exec-bg pb-24 md:pb-0">
      <LogoIntro dark={false} />
      <header className="sticky top-0 z-30 border-b bg-white/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4">
          <Logo height={28} />
          <span className="hidden rounded-full bg-[#fff0e8] px-3 py-1 text-[0.7rem] font-extrabold uppercase tracking-wider text-(--accent) sm:inline">Bid Executive</span>
          <nav className="mx-auto hidden gap-1 md:flex" aria-label="Bid Executive" style={{ ["--nav-active" as string]: "#fff0e8" }}>
            {nav.map((i) => <NavLink key={i.href} item={i} active={isActive(pathname, i.href, "/exec")} pillId="exec-nav" className="flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold text-(--muted) hover:text-(--text)" activeClass="text-(--accent)!" />)}
          </nav>
          <div className="ml-auto flex items-center gap-3">{me && canUse(me, "rfqs", "edit") && <Link href="/exec/rfqs/new" className="hidden items-center gap-1.5 rounded-full bg-[linear-gradient(135deg,#f0533a,#ff9f1c)] px-4 py-2 text-sm font-extrabold text-white shadow-[0_10px_24px_-12px_#f0533a] transition hover:scale-105 md:flex"><Plus className="size-4" />New RFQ</Link>}{me && <UserChip me={me} level="executive" accountHref="/exec/account" />}</div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6"><Ready ready={ready} label="Getting your day ready"><PageTransition>{children}</PageTransition></Ready></main>
      {me && canUse(me, "rfqs", "edit") && (
        <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", delay: 0.4 }} className="fixed bottom-24 right-5 z-40 md:hidden">
          <Link href="/exec/rfqs/new" className="flex items-center gap-2 rounded-full bg-[linear-gradient(135deg,#f0533a,#ff9f1c)] px-5 py-3.5 font-extrabold text-white shadow-[0_14px_30px_-10px_#f0533a] transition hover:scale-105"><Plus className="size-5" />New RFQ</Link>
        </motion.div>
      )}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex justify-around border-t bg-white/95 py-2 backdrop-blur md:hidden" aria-label="Bid Executive mobile">
        {nav.map((i) => <Link key={i.href} href={i.href} className={`flex flex-col items-center gap-0.5 px-3 text-[0.7rem] font-bold ${isActive(pathname, i.href, "/exec") ? "text-(--accent)" : "muted"}`}>{i.icon}{i.label}</Link>)}
      </nav>
    </div>
  );
}
