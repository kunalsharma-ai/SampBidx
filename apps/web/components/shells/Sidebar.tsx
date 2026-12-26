"use client";
import { ReactNode, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown, Lock, Menu, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { cx } from "@/lib/format";
import { itemActive, type useNav } from "./common";
import { UnreadBadge } from "./UnreadBadge";

type Item = ReturnType<typeof useNav>[number];
export type SideVariant = "console" | "app";

/** Two-colour gradients, one per menu section, in order. The Console and the application each have their own set. */
const PALETTES: Record<SideVariant, [string, string][]> = {
  console: [["#22d3ee", "#6366f1"], ["#a855f7", "#ec4899"], ["#f59e0b", "#ef4444"], ["#10b981", "#06b6d4"], ["#38bdf8", "#818cf8"]],
  app: [["#7c3aed", "#ec4899"], ["#f97316", "#f43f5e"], ["#0ea5e9", "#6366f1"], ["#10b981", "#0d9488"], ["#eab308", "#f97316"], ["#d946ef", "#8b5cf6"], ["#06b6d4", "#3b82f6"], ["#f43f5e", "#be123c"]],
};

/** Look of the menu: a dark rail in the Console, a light one in the application. */
const LOOK: Record<SideVariant, { aside: string; bg: string; text: string; head: string; item: string; active: string; tile: string; activeTile: string; section: string; border: string }> = {
  console: {
    aside: "border-e border-white/5 backdrop-blur-xl", bg: "var(--sidebar-bg, rgba(6,10,20,0.86))", text: "text-slate-400", head: "text-white", border: "border-white/10",
    item: "rounded-xl px-2.5 py-2 hover:text-white hover:bg-white/[0.04]", active: "text-white! shadow-[0_0_24px_-6px_var(--c1)]",
    tile: "rounded-lg bg-white/[0.04] ring-1 ring-white/10", activeTile: "ring-0 shadow-[0_0_16px_var(--c1)]", section: "text-[0.62rem] tracking-[0.28em]",
  },
  app: {
    aside: "border-e border-(--border) backdrop-blur-2xl", bg: "var(--sidebar-bg, color-mix(in srgb, var(--surface-solid) 82%, transparent))", text: "text-(--muted)", head: "text-(--text)", border: "border-(--border)",
    item: "rounded-2xl px-2.5 py-2 hover:text-(--text) hover:bg-[color-mix(in_srgb,var(--c1)_8%,transparent)]", active: "text-white! shadow-[0_12px_26px_-12px_var(--c2)]",
    tile: "rounded-xl bg-[color-mix(in_srgb,var(--c1)_12%,transparent)] text-(--c1)", activeTile: "bg-white/25! text-white!", section: "text-[0.66rem] tracking-[0.18em]",
  },
};

const ACTIVE_BG: Record<SideVariant, string> = {
  console: "linear-gradient(90deg, color-mix(in srgb, var(--c1) 26%, transparent), color-mix(in srgb, var(--c2) 8%, transparent))",
  app: "linear-gradient(135deg, var(--c1), var(--c2))",
};

interface Section { name: string; items: Item[]; c1: string; c2: string }

function groupSections(nav: Item[], variant: SideVariant): Section[] {
  const names: string[] = [];
  for (const n of nav) { const s = n.section ?? ""; if (!names.includes(s)) names.push(s); }
  const pal = PALETTES[variant];
  let at = 0;
  // A section of cards brings its own colours, so the others keep theirs.
  return names.map((name) => { const items = nav.filter((n) => (n.section ?? "") === name); const own = items[0].tone; const [c1, c2] = own ?? pal[at++ % pal.length]; return { name, items, c1, c2 }; });
}

/** The colours of the section the person is in, so the page can echo them. */
export function useSectionColors(nav: Item[], variant: SideVariant, root: string) {
  const pathname = usePathname();
  return useMemo(() => {
    const secs = groupSections(nav, variant);
    const s = secs.find((x) => x.items.some((i) => itemActive(pathname, i, root))) ?? secs[0];
    const own = s?.items.find((i) => itemActive(pathname, i, root))?.tone;
    return s ? { c1: own?.[0] ?? s.c1, c2: own?.[1] ?? s.c2, name: s.name } : { c1: "var(--accent)", c2: "var(--accent-2)", name: "" };
  }, [nav, variant, root, pathname]);
}

function useCollapsed(key: string) {
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => { setCollapsed(localStorage.getItem(key) === "1"); }, [key]);
  return [collapsed, (v: boolean) => { setCollapsed(v); localStorage.setItem(key, v ? "1" : "0"); }] as const;
}

/** A dashboard in the menu: a small card in its own colours. */
function SideCard({ item, active, index, onNavigate }: { item: Item; active: boolean; index: number; onNavigate?: () => void }) {
  const [a, b] = item.tone!;
  return (
    <motion.div initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.03 * index, duration: 0.28, ease: "easeOut" }} className="pb-1">
      <Link href={item.href} onClick={onNavigate} aria-current={active ? "page" : undefined} className={cx("group relative flex items-center gap-3 overflow-hidden rounded-2xl border p-2 transition duration-200 hover:translate-x-0.5 rtl:hover:-translate-x-0.5", active ? "border-transparent text-white shadow-lg" : "text-(--text)")}
        style={active ? { background: `linear-gradient(120deg, ${a}, ${b})`, boxShadow: `0 8px 22px -10px ${a}` } : { background: `linear-gradient(120deg, color-mix(in srgb, ${a} 11%, transparent), color-mix(in srgb, ${b} 4%, transparent))`, borderColor: `color-mix(in srgb, ${a} 24%, transparent)` }}>
        {active && <span className="desk-gleam" />}
        <span className="relative grid size-9 shrink-0 place-items-center rounded-xl text-white transition-transform duration-300 group-hover:scale-105" style={{ background: active ? "rgba(255,255,255,.2)" : `linear-gradient(135deg, ${a}, ${b})` }}>{item.icon}</span>
        <span className="relative min-w-0 flex-1"><span className="block truncate text-sm font-bold leading-tight">{item.label}</span>{item.hint && <span className={cx("mt-0.5 block truncate text-[0.68rem]", active ? "text-white/85" : "muted")}>{item.hint}</span>}</span>
      </Link>
    </motion.div>
  );
}

function SideItem({ item, active, variant, collapsed, index, onNavigate }: { item: Item; active: boolean; variant: SideVariant; collapsed: boolean; index: number; onNavigate?: () => void }) {
  const L = LOOK[variant];
  if (item.tone && !collapsed && item.state === "active") return <SideCard item={item} active={active} index={index} onNavigate={onNavigate} />;
  const body = (
    <>
      <span className={cx("relative grid size-8 shrink-0 place-items-center transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-3", L.tile, active && L.activeTile)}
        style={active && variant !== "app" ? { background: "linear-gradient(135deg, var(--c1), var(--c2))" } : undefined}>{item.icon}</span>
      {!collapsed && <span className="relative flex-1 truncate">{item.label}</span>}
      {item.badge && item.state === "active" && <UnreadBadge collapsed={collapsed} />}
    </>
  );
  const cls = cx("group relative flex items-center gap-3 text-sm font-medium transition-[color,background,transform] duration-200 hover:translate-x-0.5 rtl:hover:-translate-x-0.5", L.item, collapsed && "justify-center px-0!");
  return (
    <motion.div initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.03 * index, duration: 0.28, ease: "easeOut" }}>
      {item.state !== "active" ? (
        <span className={cx(cls, "cursor-not-allowed opacity-45")} title={item.state === "locked" ? item.reason ?? "Locked" : "Coming in a later release"}>
          {body}{!collapsed && (item.state === "locked" ? <Lock className="size-3.5" /> : <span className="rounded-full border px-1.5 text-[0.6rem] font-bold uppercase">Soon</span>)}
        </span>
      ) : (
        <Link href={item.href} onClick={onNavigate} title={collapsed ? item.label : undefined} aria-current={active ? "page" : undefined} className={cx(cls, active && L.active)}>
          {active && <motion.span layoutId={`side-${variant}`} className="absolute inset-0 rounded-[inherit]" style={{ background: ACTIVE_BG[variant] }} transition={{ type: "spring", stiffness: 380, damping: 32 }} />}
          {active && variant === "console" && <motion.span layoutId={`side-bar-${variant}`} className="absolute -start-3 top-1.5 bottom-1.5 w-1 rounded-e-full" style={{ background: "linear-gradient(180deg, var(--c1), var(--c2))", boxShadow: "0 0 12px var(--c1)" }} />}
          {body}
        </Link>
      )}
    </motion.div>
  );
}

function SideNav({ nav, variant, root, collapsed, onNavigate }: { nav: Item[]; variant: SideVariant; root: string; collapsed: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const L = LOOK[variant];
  const sections = useMemo(() => groupSections(nav, variant), [nav, variant]);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  let n = 0;
  return (
    <nav className="flex-1 space-y-3 overflow-y-auto overflow-x-hidden px-3 py-3 scroll-thin" aria-label="Main menu">
      {sections.map((s) => {
        const open = collapsed || !closed[s.name];
        const hasActive = s.items.some((i) => itemActive(pathname, i, root));
        return (
          <div key={s.name || "main"} style={{ ["--c1" as string]: s.c1, ["--c2" as string]: s.c2 }}>
            {s.name && !collapsed && (
              <button type="button" onClick={() => setClosed({ ...closed, [s.name]: !closed[s.name] })} aria-expanded={open}
                className={cx("group mb-1 flex w-full items-center gap-2 px-2 py-1 font-extrabold uppercase", L.section)}>
                <span className="relative size-2.5 rounded-full" style={{ background: `linear-gradient(135deg, ${s.c1}, ${s.c2})`, boxShadow: hasActive ? `0 0 10px ${s.c1}` : undefined }}>
                  {hasActive && <span className="absolute inset-0 animate-ping rounded-full opacity-60" style={{ background: s.c1 }} />}
                </span>
                <span className="bg-clip-text text-transparent" style={{ backgroundImage: `linear-gradient(90deg, ${s.c1}, ${s.c2})` }}>{s.name}</span>
                <span className="h-px flex-1 opacity-40" style={{ background: `linear-gradient(90deg, ${s.c1}, transparent)` }} />
                <ChevronDown className={cx("size-3.5 opacity-60 transition-transform duration-300", !open && "-rotate-90 rtl:rotate-90")} style={{ color: s.c1 }} />
              </button>
            )}
            {s.name && collapsed && <div className="mx-auto mb-2 h-1 w-6 rounded-full" style={{ background: `linear-gradient(90deg, ${s.c1}, ${s.c2})` }} />}
            <AnimatePresence initial={false}>
              {open && (
                <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.3, ease: [0.2, 0.8, 0.2, 1] }} className="space-y-0.5 overflow-hidden">
                  {s.items.map((i) => <SideItem key={i.href} item={i} active={itemActive(pathname, i, root)} variant={variant} collapsed={collapsed} index={n++} onNavigate={onNavigate} />)}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </nav>
  );
}

/**
 * Left-hand menu shared by the Console and the application. Sections carry their own colour pair, the active item glides between
 * positions, sections fold open and closed, and the whole rail can shrink to icons (remembered).
 * Below the large breakpoint the same menu opens as a drawer from the menu button.
 */
export function Sidebar({ nav, variant, root, brand, footer, mobileOpen, setMobileOpen }: { nav: Item[]; variant: SideVariant; root: string; brand: (collapsed: boolean) => ReactNode; footer?: ReactNode; mobileOpen: boolean; setMobileOpen: (v: boolean) => void }) {
  const t = useT();
  const L = LOOK[variant];
  const [collapsed, setCollapsed] = useCollapsed(`sbx-side-${variant}`);
  const pathname = usePathname();
  useEffect(() => { setMobileOpen(false); }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  const glow = (
    <div className="pointer-events-none absolute inset-x-0 top-0 h-1" style={{ background: `linear-gradient(90deg, ${PALETTES[variant].map((p) => p[0]).join(", ")})`, backgroundSize: "200% 100%", animation: "sbx-flow 8s linear infinite" }} />
  );
  return (
    <>
      <motion.aside animate={{ width: collapsed ? 84 : 276 }} transition={{ type: "spring", stiffness: 300, damping: 34 }}
        className={cx("sticky top-0 z-40 hidden h-screen shrink-0 flex-col overflow-hidden lg:flex", L.aside, L.text)} style={{ background: L.bg }}>
        {glow}
        <div className={cx("flex items-center gap-2 px-4 pb-3 pt-5", collapsed && "flex-col px-2")}>
          <div className={cx("min-w-0 flex-1", collapsed && "flex justify-center")}>{brand(collapsed)}</div>
          <button type="button" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? t("nav.expand") : t("nav.collapse")} title={collapsed ? t("nav.expand") : t("nav.collapse")}
            className={cx("grid size-8 place-items-center rounded-lg transition hover:scale-110", L.head, "opacity-70 hover:opacity-100")}>
            {collapsed ? <PanelLeftOpen className="size-4 rtl:-scale-x-100" /> : <PanelLeftClose className="size-4 rtl:-scale-x-100" />}
          </button>
        </div>
        <SideNav nav={nav} variant={variant} root={root} collapsed={collapsed} />
        {footer && !collapsed && <div className={cx("border-t px-4 py-3", L.border)}>{footer}</div>}
      </motion.aside>
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <motion.div className="absolute inset-0 bg-black/50 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMobileOpen(false)} />
            <motion.aside initial={{ x: t.dir === "rtl" ? "100%" : "-100%" }} animate={{ x: 0 }} exit={{ x: t.dir === "rtl" ? "100%" : "-100%" }} transition={{ type: "spring", stiffness: 320, damping: 34 }}
              className={cx("relative flex h-full w-[86vw] max-w-[300px] flex-col overflow-hidden shadow-2xl rtl:ms-auto", L.text)} style={{ background: variant === "app" ? "var(--surface-solid)" : L.bg }}>
              {glow}
              <div className="flex items-center gap-2 px-4 pb-3 pt-5"><div className="min-w-0 flex-1">{brand(false)}</div>
                <button type="button" onClick={() => setMobileOpen(false)} aria-label="Close" className={cx("grid size-8 place-items-center rounded-lg", L.head)}><X className="size-4" /></button></div>
              <SideNav nav={nav} variant={variant} root={root} collapsed={false} onNavigate={() => setMobileOpen(false)} />
              {footer && <div className={cx("border-t px-4 py-3", L.border)}>{footer}</div>}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}

export function MenuButton({ onClick }: { onClick: () => void }) {
  const t = useT();
  return <button type="button" onClick={onClick} aria-label={t("nav.menu")} className="grid size-9 shrink-0 place-items-center rounded-xl border border-(--border) bg-(--surface) transition hover:scale-105 lg:hidden"><Menu className="size-4" /></button>;
}

/** A thin animated ribbon and a soft glow in the colours of the current menu section; they cross-fade on navigation. */
export function SectionRibbon({ c1, c2, name }: { c1: string; c2: string; name: string }) {
  return (
    <>
      <div className="pointer-events-none fixed inset-x-0 top-0 z-0 h-[420px] opacity-60 transition-[background] duration-700" style={{ background: `radial-gradient(60% 100% at 70% 0%, color-mix(in srgb, ${c1} 16%, transparent), transparent 70%)` }} />
      <AnimatePresence mode="wait">
        <motion.div key={name} initial={{ scaleX: 0, opacity: 0 }} animate={{ scaleX: 1, opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }}
          className="pointer-events-none sticky top-0 z-20 h-[3px] origin-left rtl:origin-right" style={{ background: `linear-gradient(90deg, ${c1}, ${c2}, transparent)` }} />
      </AnimatePresence>
    </>
  );
}
