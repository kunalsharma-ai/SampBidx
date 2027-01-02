"use client";
import { ReactNode, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useDialog } from "@/components/ui/layer";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown, Lock, Menu, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { cx } from "@/lib/format";
import { isActive, type useNav } from "./common";

type Item = ReturnType<typeof useNav>[number];

interface Section { name: string; items: Item[] }
function groupSections(nav: Item[]): Section[] {
  const names: string[] = [];
  for (const n of nav) { const s = n.section ?? ""; if (!names.includes(s)) names.push(s); }
  return names.map((name) => ({ name, items: nav.filter((n) => (n.section ?? "") === name) }));
}

function useCollapsed(key: string) {
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => { setCollapsed(localStorage.getItem(key) === "1"); }, [key]);
  return [collapsed, (v: boolean) => { setCollapsed(v); localStorage.setItem(key, v ? "1" : "0"); }] as const;
}

function SideItem({ item, active, mark, collapsed, onNavigate }: { item: Item; active: boolean; mark: string; collapsed: boolean; onNavigate?: () => void }) {
  const body = <><span className="side-dot">{item.icon}</span>{!collapsed && <span className="min-w-0 flex-1">{item.label}</span>}</>;
  const cls = cx("side-entry", collapsed && "min-h-10! justify-center px-0!");
  if (item.state !== "active") return <span className={cx(cls, "cursor-not-allowed opacity-55")} title={item.state === "locked" ? item.reason ?? "Locked" : "Coming in a later release"}>{body}{!collapsed && (item.state === "locked" ? <Lock className="size-3.5" /> : <span className="rounded-full border px-1.5 text-[0.6rem] font-bold uppercase">Soon</span>)}</span>;
  return <Link href={item.href} onClick={onNavigate} title={collapsed ? item.label : undefined} aria-current={active ? "page" : undefined} data-active={active || undefined} className={cls}>{active && <motion.span layoutId={mark} className="side-mark" transition={{ type: "spring", stiffness: 420, damping: 38 }} />}{body}</Link>;
}

function SideNav({ nav, name, root, collapsed, onNavigate }: { nav: Item[]; name: string; root: string; collapsed: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const sections = useMemo(() => groupSections(nav), [nav]);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  return (
    <nav className="side-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 pb-4" aria-label="Main menu">
      {sections.map((s) => {
        const open = collapsed || !closed[s.name];
        return (
          <div key={s.name || "main"} className="side-part mb-2">
            {s.name && !collapsed && <div className="side-head"><button type="button" onClick={() => setClosed({ ...closed, [s.name]: open })} aria-expanded={open} className="w-full text-start"><span className="min-w-0 flex-1">{s.name}</span><ChevronDown className={cx("size-4 opacity-70 transition-transform duration-200", !open && "-rotate-90 rtl:rotate-90")} /></button></div>}
            {open && <ul className="side-entries">{s.items.map((i) => <li key={i.href}><SideItem item={i} active={isActive(pathname, i.href, root)} mark={`side-mark-${name}`} collapsed={collapsed} onNavigate={onNavigate} /></li>)}</ul>}
          </div>
        );
      })}
    </nav>
  );
}

/** Left-hand menu of the Console, made of the same parts as the one of the application (AppSidebar.tsx). Sections fold, and the rail can shrink to icons (remembered). Below the large breakpoint it opens as a drawer. */
export function Sidebar({ nav, root, brand, footer, mobileOpen, setMobileOpen }: { nav: Item[]; root: string; brand: (collapsed: boolean) => ReactNode; footer?: ReactNode; mobileOpen: boolean; setMobileOpen: (v: boolean) => void }) {
  const t = useT();
  const [collapsed, setCollapsed] = useCollapsed("sbx-side-console");
  const pathname = usePathname();
  useEffect(() => { setMobileOpen(false); }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  const drawer = useDialog(mobileOpen, () => setMobileOpen(false));
  return (
    <>
      <motion.aside animate={{ width: collapsed ? 84 : 276 }} transition={{ type: "spring", stiffness: 300, damping: 34 }}
        className={"side sticky top-0 z-40 hidden h-screen shrink-0 flex-col overflow-hidden lg:flex"}>
        <div className={cx("flex items-center gap-2 px-4 pb-3 pt-5", collapsed && "flex-col px-2")}>
          <div className={cx("min-w-0 flex-1", collapsed && "flex justify-center")}>{brand(collapsed)}</div>
          <button type="button" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? t("nav.expand") : t("nav.collapse")} title={collapsed ? t("nav.expand") : t("nav.collapse")}
            className="side-toggle">
            {collapsed ? <PanelLeftOpen className="size-4 rtl:-scale-x-100" /> : <PanelLeftClose className="size-4 rtl:-scale-x-100" />}
          </button>
        </div>
        <SideNav nav={nav} name="wide" root={root} collapsed={collapsed} />
        {footer && !collapsed && <div className={"side-foot px-4 py-3"}>{footer}</div>}
      </motion.aside>
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <motion.div className="absolute inset-0 bg-black/50 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMobileOpen(false)} />
            <motion.aside ref={drawer} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t("nav.menu")} initial={{ x: t.dir === "rtl" ? "100%" : "-100%" }} animate={{ x: 0 }} exit={{ x: t.dir === "rtl" ? "100%" : "-100%" }} transition={{ type: "spring", stiffness: 320, damping: 34 }}
              className={"side side-touch relative flex h-full w-[86vw] max-w-[320px] flex-col overflow-hidden shadow-2xl outline-none rtl:ms-auto"}>
              <div className="flex items-center gap-2 px-4 pb-3 pt-5"><div className="min-w-0 flex-1">{brand(false)}</div>
                <button type="button" onClick={() => setMobileOpen(false)} aria-label="Close" className="side-toggle size-11!"><X className="size-4" /></button></div>
              <SideNav nav={nav} name="drawer" root={root} collapsed={false} onNavigate={() => setMobileOpen(false)} />
              {footer && <div className={"side-foot px-4 py-3"}>{footer}</div>}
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
