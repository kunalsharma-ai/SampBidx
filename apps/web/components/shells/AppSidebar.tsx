"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown, Lock, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { useHubAccess } from "@/components/features/hub/shared";
import { UnreadCount } from "@/components/features/hub/UnreadCount";
import { useRealtime } from "@/lib/realtime";
import { useT } from "@/lib/i18n";
import { cx } from "@/lib/format";
import type { MenuEntry, MenuSection, Place } from "./menu";

const RAIL = "sbx-side-app";
const tone = (s: MenuSection) => ({ "--c1": s.tone[0], "--c2": s.tone[1] }) as CSSProperties;
type Unread = Record<"clients" | "vendors", number>;

/** Onboarding submissions nobody has opened yet, per side. */
function useUnread(on: boolean): Unread {
  const { data, mutate } = useHubAccess(on);
  useRealtime("notification", () => void mutate());
  return { clients: data?.clients.unread ?? 0, vendors: data?.vendors.unread ?? 0 };
}

function EntryLink({ e, active, unread, onNavigate }: { e: MenuEntry; active: boolean; unread: Unread; onNavigate?: () => void }) {
  const n = e.badge ? unread[e.badge] : 0; const Icon = e.icon;
  const body = <><Icon className="side-entry-icon" /><span className="min-w-0 flex-1">{e.text}</span>{n > 0 && <UnreadCount n={n} />}</>;
  if (e.state !== "active") return <span className="side-entry cursor-not-allowed opacity-50" title={e.reason ?? "Locked"}>{body}<Lock className="size-3.5" /></span>;
  return <Link href={e.href} onClick={onNavigate} aria-current={active ? "page" : undefined} className="side-entry" data-active={active || undefined}>{body}</Link>;
}

/** The sections. One is open at a time, and the one the person is in opens by itself. */
function Sections({ sections, place, unread, onNavigate }: { sections: MenuSection[]; place: Place | null; unread: Unread; onNavigate?: () => void }) {
  const here = place?.section.key ?? null; const pathname = usePathname(); const router = useRouter();
  const [open, setOpen] = useState<string | null>(here);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (here) setOpen(here); }, [here, pathname]);
  return (
    <nav className="side-scroll flex-1 overflow-y-auto overflow-x-hidden px-3 pb-4 pt-2" aria-label="Main menu">
      <ul className="space-y-1">
        {sections.map((s) => {
          const on = open === s.key, active = here === s.key; const Icon = s.icon; const id = `side-${s.key.replace(".", "-")}`;
          const n = s.entries.reduce((x, e) => x + (e.badge ? unread[e.badge] : 0), 0);
          return (
            <li key={s.key} style={tone(s)}>
              <button type="button" className="side-section" data-menu={s.key} data-active={active || undefined} data-open={on || undefined} aria-expanded={on} aria-controls={id} onClick={() => { const go = s.home?.state === "active" && pathname !== s.home.href; if (go) { setOpen(s.key); router.push(s.home!.href); onNavigate?.(); } else setOpen(on ? null : s.key); }}>
                <span className="side-tile"><Icon className="size-[18px]" /></span>
                <span className="min-w-0 flex-1 leading-snug">{s.text}</span>
                {!on && n > 0 && <UnreadCount n={n} />}
                <ChevronDown className={cx("size-4 shrink-0 opacity-50 transition-transform duration-200", !on && "-rotate-90 rtl:rotate-90")} />
              </button>
              <AnimatePresence initial={false}>
                {on && (
                  <motion.div id={id} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }} className="overflow-hidden">
                    <ul className="side-entries">{s.entries.map((e) => <li key={e.key}><EntryLink e={e} active={active && place?.entry.key === e.key} unread={unread} onNavigate={onNavigate} /></li>)}</ul>
                  </motion.div>
                )}
              </AnimatePresence>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Icons only. Pointing at one, focusing or tapping it shows its name and entries beside it. */
function Rail({ sections, place, unread }: { sections: MenuSection[]; place: Place | null; unread: Unread }) {
  const [fly, setFly] = useState<{ key: string; y: number } | null>(null); const [top, setTop] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined); const box = useRef<HTMLDivElement>(null); const pathname = usePathname();
  const show = useCallback((key: string, el: HTMLElement) => { clearTimeout(timer.current); setFly({ key, y: el.getBoundingClientRect().top }); }, []);
  const hide = useCallback(() => { clearTimeout(timer.current); timer.current = setTimeout(() => setFly(null), 160); }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setFly(null); return () => clearTimeout(timer.current); }, [pathname]);
  // Keeps a long list inside the window
  useLayoutEffect(() => { if (fly && box.current) setTop(Math.max(8, Math.min(fly.y - 6, window.innerHeight - box.current.offsetHeight - 8))); }, [fly]);
  const s = sections.find((x) => x.key === fly?.key);
  return (
    <nav className="side-scroll flex-1 overflow-y-auto overflow-x-hidden px-3 pb-4 pt-2" aria-label="Main menu" onMouseLeave={hide}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) hide(); }} onKeyDown={(e) => { if (e.key === "Escape") setFly(null); }}>
      <ul className="space-y-1.5">
        {sections.map((x) => {
          const Icon = x.icon; const n = x.entries.reduce((a, e) => a + (e.badge ? unread[e.badge] : 0), 0);
          return (
            <li key={x.key} style={tone(x)}>
              <button type="button" className="side-section justify-center px-0!" data-menu={x.key} data-active={place?.section.key === x.key || undefined} data-open={fly?.key === x.key || undefined} aria-label={x.text} aria-expanded={fly?.key === x.key}
                onMouseEnter={(e) => show(x.key, e.currentTarget)} onFocus={(e) => show(x.key, e.currentTarget)} onClick={(e) => show(x.key, e.currentTarget)}>
                <span className="side-tile relative"><Icon className="size-[18px]" />{n > 0 && <span className="absolute -end-1 -top-1 size-2.5 rounded-full bg-(--bad) ring-2 ring-[#0b1022]" />}</span>
              </button>
              {s?.key === x.key && (
                <div ref={box} className="side-fly" style={{ top }} onMouseEnter={() => clearTimeout(timer.current)} onMouseLeave={hide}>
                  {x.home?.state === "active" ? <Link href={x.home.href} onClick={() => setFly(null)} className="block px-3 pb-2 pt-1 text-sm font-bold text-(--side-ink) hover:underline">{x.text}</Link> : <div className="px-3 pb-2 pt-1 text-sm font-bold text-(--side-ink)">{x.text}</div>}
                  <ul className="space-y-0.5">{x.entries.map((e) => <li key={e.key}><EntryLink e={e} active={place?.entry.key === e.key} unread={unread} onNavigate={() => setFly(null)} /></li>)}</ul>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** The left menu of the application: a dark rail in every theme, wide or icons only (remembered), and a drawer on small screens. */
export function AppSidebar({ sections, place, brand, footer, narrow, mobileOpen, setMobileOpen }: { sections: MenuSection[]; place: Place | null; brand: (collapsed: boolean) => ReactNode; footer?: ReactNode; /** The theme starts with icons only; the person's own choice wins */ narrow?: boolean; mobileOpen: boolean; setMobileOpen: (v: boolean) => void }) {
  const t = useT(); const pathname = usePathname(); const unread = useUnread(sections.some((s) => s.entries.some((e) => e.badge)));
  const [collapsed, setCollapsed] = useState(false); const [moving, setMoving] = useState(false); const drawer = useRef<HTMLElement>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useLayoutEffect(() => { try { const own = localStorage.getItem(RAIL); setCollapsed(own === null ? !!narrow : own === "1"); } catch { /* private mode */ } }, [narrow]);
  const toggle = () => { setMoving(true); setCollapsed(!collapsed); try { localStorage.setItem(RAIL, collapsed ? "0" : "1"); } catch { /* private mode */ } };
  useEffect(() => { setMobileOpen(false); }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!mobileOpen) return;
    const before = document.activeElement as HTMLElement | null; const overflow = document.body.style.overflow; document.body.style.overflow = "hidden"; drawer.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setMobileOpen(false); };
    const wide = window.matchMedia("(min-width: 1024px)"); const gone = () => { if (wide.matches) setMobileOpen(false); };
    window.addEventListener("keydown", key); wide.addEventListener("change", gone);
    return () => { document.body.style.overflow = overflow; window.removeEventListener("keydown", key); wide.removeEventListener("change", gone); before?.focus?.(); };
  }, [mobileOpen, setMobileOpen]);
  const look = place ? tone(place.section) : undefined; const label = t(collapsed ? "nav.expand" : "nav.collapse");
  return (
    <>
      <aside className={cx("side sticky top-0 z-40 hidden h-screen shrink-0 flex-col lg:flex", moving && "side-moving", collapsed ? "w-[76px]" : "w-[292px]")} style={look} data-collapsed={collapsed || undefined}>
        <div className={cx("flex items-center gap-2 pb-3 pt-5", collapsed ? "flex-col px-2" : "px-5")}>
          <div className="min-w-0 flex-1">{brand(collapsed)}</div>
          <button type="button" onClick={toggle} aria-label={label} title={label} className="side-toggle">{collapsed ? <PanelLeftOpen className="size-[18px] rtl:-scale-x-100" /> : <PanelLeftClose className="size-[18px] rtl:-scale-x-100" />}</button>
        </div>
        {collapsed ? <Rail sections={sections} place={place} unread={unread} /> : <Sections sections={sections} place={place} unread={unread} />}
        {footer && !collapsed && <div className="side-foot px-5 py-3">{footer}</div>}
      </aside>
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <motion.div className="absolute inset-0 bg-black/55 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMobileOpen(false)} />
            <motion.aside ref={drawer} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t("menu.more")} initial={{ x: t.dir === "rtl" ? "100%" : "-100%" }} animate={{ x: 0 }} exit={{ x: t.dir === "rtl" ? "100%" : "-100%" }} transition={{ duration: 0.26, ease: [0.2, 0.8, 0.2, 1] }}
              className="side side-touch relative flex h-full w-[86vw] max-w-[330px] flex-col shadow-2xl outline-none" style={look}>
              <div className="flex items-center gap-2 px-5 pb-3 pt-5"><div className="min-w-0 flex-1">{brand(false)}</div><button type="button" onClick={() => setMobileOpen(false)} aria-label={t("menu.close")} className="side-toggle size-11!"><X className="size-5" /></button></div>
              <Sections sections={sections} place={place} unread={unread} onNavigate={() => setMobileOpen(false)} />
              {footer && <div className="side-foot px-5 py-3">{footer}</div>}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
