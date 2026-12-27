"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { ArrowUpDown, Lock, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { useHubAccess } from "@/components/features/hub/shared";
import { UnreadCount } from "@/components/features/hub/UnreadCount";
import { useRealtime } from "@/lib/realtime";
import { useT } from "@/lib/i18n";
import { cx } from "@/lib/format";
import type { MenuArrangement } from "@sampbidx/core";
import { MenuArrange, arrangeMenu } from "./MenuArrange";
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

function EntryLink({ e, active, unread, mark, onNavigate }: { e: MenuEntry; active: boolean; unread: Unread; /** Name of the marker that glides from the last page to this one */ mark?: string; onNavigate?: () => void }) {
  const n = e.badge ? unread[e.badge] : 0; const Icon = e.icon;
  const body = <><span className="side-dot"><Icon className="size-4" /></span><span className="min-w-0 flex-1">{e.text}</span>{n > 0 && <UnreadCount n={n} />}</>;
  if (e.state !== "active") return <span className="side-entry cursor-not-allowed opacity-55" title={e.reason ?? "Locked"}>{body}<Lock className="size-3.5" /></span>;
  return (
    <Link href={e.href} onClick={onNavigate} aria-current={active ? "page" : undefined} className="side-entry" data-active={active || undefined}>
      {active && (mark ? <motion.span layoutId={mark} className="side-mark" transition={{ type: "spring", stiffness: 420, damping: 38 }} /> : <span className="side-mark" />)}{body}
    </Link>
  );
}

const waiting = (s: MenuSection, unread: Unread) => s.entries.reduce((x, e) => x + (e.badge ? unread[e.badge] : 0), 0);

/** Every section with everything in it, one below the other. Nothing has to be opened first. */
function Sections({ sections, place, unread, name, onNavigate }: { sections: MenuSection[]; place: Place | null; unread: Unread; name: string; onNavigate?: () => void }) {
  const t = useT(); const box = useRef<HTMLElement>(null); const first = useRef(true); const [seen, setSeen] = useState<string>();
  const here = place?.section.key; const entry = place?.entry.key; const filled = sections.length > 0;
  const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("anim-off");
  const part = (key: string) => box.current?.querySelector<HTMLElement>(`[data-menu="${key}"]`);
  // Measured without the entrance animation, which still moves the sections at first
  const y = (el: HTMLElement) => { let n = 0; for (let x: HTMLElement | null = el; x && x !== box.current; x = x.offsetParent as HTMLElement | null) n += x.offsetTop; return n; };
  const go = (el: HTMLElement, soft: boolean) => { box.current!.scrollTo({ top: y(el) - 6, behavior: soft && !calm() ? "smooth" : "instant" }); };
  // Brings the section of the open page into view, and leaves the list alone when its entry can be seen already.
  useEffect(() => {
    const b = box.current; if (!b || !here || !filled) return; const soft = !first.current; first.current = false;
    const at = b.querySelector<HTMLElement>('[aria-current="page"]') ?? part(here); if (!at) return;
    const top = y(at), end = top + at.offsetHeight; if (top >= b.scrollTop + 8 && end <= b.scrollTop + b.clientHeight - 8) return;
    const s = part(here)!; go(end - y(s) < b.clientHeight - 16 ? s : at, soft);
  }, [here, entry, filled]); // eslint-disable-line react-hooks/exhaustive-deps
  const watch = useCallback(() => {
    const b = box.current; if (!b) return; const top = b.getBoundingClientRect().top; const all = [...b.querySelectorAll<HTMLElement>("[data-menu]")];
    const end = b.scrollTop > 0 && b.scrollTop + b.clientHeight >= b.scrollHeight - 4; const now = end ? all.at(-1) : all.filter((x) => x.getBoundingClientRect().top <= top + 70).at(-1) ?? all[0]; if (now) setSeen(now.dataset.menu);
  }, []);
  return (
    <>
      <div className="side-jump" role="group" aria-label={t("side.jump")}>
        {sections.map((s) => { const Icon = s.icon; return (
          <button key={s.key} type="button" style={tone(s)} title={s.text} aria-label={`${t("side.jump")}: ${s.text}`} data-seen={(seen ?? sections[0].key) === s.key || undefined} data-here={here === s.key || undefined} onClick={() => { const el = part(s.key); if (el) go(el, true); }}>
            <Icon className="size-4" />{waiting(s, unread) > 0 && <span className="absolute end-1 top-1 size-2 rounded-full bg-(--bad)" />}
          </button>); })}
      </div>
      <motion.nav layoutScroll ref={box} onScroll={watch} className="side-scroll relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 pb-6 pt-1" aria-label="Main menu">
        <ul className="space-y-3">
          {sections.map((s, i) => {
            const active = here === s.key; const Icon = s.icon; const id = `side-${name}-${s.key.replace(".", "-")}`;
            const head = <><span className="side-tile"><Icon className="size-5" /></span><span className="min-w-0 flex-1"><span className="block">{s.text}</span><span className="side-hint">{s.hint}</span></span></>;
            return (
              <li key={s.key} style={{ ...tone(s), "--i": i } as CSSProperties} className="side-part" data-menu={s.key} data-active={active || undefined}>
                <h2 id={id} className="side-head">{s.home?.state === "active" ? <Link href={s.home.href} onClick={onNavigate} aria-current={active && place?.entry.key === s.key ? "page" : undefined}>{head}</Link> : <span>{head}</span>}</h2>
                <ul aria-labelledby={id} className="side-entries">{s.entries.map((e, n) => <li key={e.key} style={{ "--n": n } as CSSProperties}><EntryLink e={e} active={active && entry === e.key} unread={unread} mark={`side-mark-${name}`} onNavigate={onNavigate} /></li>)}</ul>
              </li>
            );
          })}
        </ul>
      </motion.nav>
    </>
  );
}

/** Minimized: one icon per section. Pointing at one, focusing or tapping it shows its name and everything in it beside it. */
function Rail({ sections, place, unread }: { sections: MenuSection[]; place: Place | null; unread: Unread }) {
  const [fly, setFly] = useState<{ key: string; y: number } | null>(null); const [top, setTop] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined); const box = useRef<HTMLDivElement>(null); const pathname = usePathname();
  const show = useCallback((key: string, el: HTMLElement) => { clearTimeout(timer.current); setFly({ key, y: el.getBoundingClientRect().top }); }, []);
  const hide = useCallback(() => { clearTimeout(timer.current); timer.current = setTimeout(() => setFly(null), 160); }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setFly(null); return () => clearTimeout(timer.current); }, [pathname]);
  // Keeps a long list inside the window
  useLayoutEffect(() => { if (fly && box.current) setTop(Math.max(8, Math.min(fly.y - 6, window.innerHeight - box.current.offsetHeight - 8))); }, [fly]);
  return (
    <nav className="side-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 pb-4 pt-2" aria-label="Main menu" onMouseLeave={hide}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) hide(); }} onKeyDown={(e) => { if (e.key === "Escape") setFly(null); }}>
      <ul className="space-y-2">
        {sections.map((x, i) => {
          const Icon = x.icon; const on = fly?.key === x.key;
          return (
            <li key={x.key} style={{ ...tone(x), "--i": i } as CSSProperties} className="side-pop">
              <button type="button" className="side-knob" data-menu={x.key} data-active={place?.section.key === x.key || undefined} aria-label={x.text} aria-expanded={on}
                onMouseEnter={(e) => show(x.key, e.currentTarget)} onFocus={(e) => show(x.key, e.currentTarget)} onClick={(e) => show(x.key, e.currentTarget)}>
                <Icon className="size-5" />{waiting(x, unread) > 0 && <span className="absolute -end-0.5 -top-0.5 size-2.5 rounded-full bg-(--bad) ring-2 ring-[#0b1022]" />}
              </button>
              {on && (
                <div ref={box} className="side-fly" style={{ top }} onMouseEnter={() => clearTimeout(timer.current)} onMouseLeave={hide}>
                  <div className="side-part" data-active><div className="side-head">{x.home?.state === "active" ? <Link href={x.home.href} onClick={() => setFly(null)}>{x.text}</Link> : <span>{x.text}</span>}</div><p className="side-hint mt-2.5! px-3 pb-1">{x.hint}</p></div>
                  <ul className="mt-1.5 space-y-0.5">{x.entries.map((e) => <li key={e.key}><EntryLink e={e} active={place?.section.key === x.key && place.entry.key === e.key} unread={unread} onNavigate={() => setFly(null)} /></li>)}</ul>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** The left menu of the application: all sections open, or icons only (remembered per person), and a drawer on small screens. Each person may put it in an own order. */
export function AppSidebar({ sections: usual, who, own, still, place, brand, footer, narrow, mobileOpen, setMobileOpen }: { sections: MenuSection[]; /** Whose menu it is */ who?: string; /** The order this person saved */ own?: MenuArrangement; /** This person switched animations off */ still?: boolean; place: Place | null; brand: (collapsed: boolean) => ReactNode; footer?: ReactNode; /** The theme starts with icons only; the person's own choice wins */ narrow?: boolean; mobileOpen: boolean; setMobileOpen: (v: boolean) => void }) {
  const t = useT(); const pathname = usePathname(); const sections = useMemo(() => arrangeMenu(usual, own), [usual, own]); const [arranging, setArranging] = useState(false); const rail = who ? `${RAIL}:${who}` : RAIL;
  const unread = useUnread(usual.some((s) => s.entries.some((e) => e.badge)));
  const [collapsed, setCollapsed] = useState(false); const [moving, setMoving] = useState(false); const drawer = useRef<HTMLElement>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useLayoutEffect(() => { try { const kept = localStorage.getItem(rail) ?? localStorage.getItem(RAIL); setCollapsed(kept === null ? !!narrow : kept === "1"); } catch { /* private mode */ } }, [narrow, rail]);
  const toggle = () => { setMoving(true); setArranging(false); setCollapsed(!collapsed); try { localStorage.setItem(rail, collapsed ? "0" : "1"); } catch { /* private mode */ } };
  const arrange = () => { if (collapsed) toggle(); setArranging(true); };
  useEffect(() => { setMobileOpen(false); setArranging(false); }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!mobileOpen) return;
    const before = document.activeElement as HTMLElement | null; const overflow = document.body.style.overflow; document.body.style.overflow = "hidden"; drawer.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setMobileOpen(false); };
    const wide = window.matchMedia("(min-width: 1024px)"); const gone = () => { if (wide.matches) setMobileOpen(false); };
    window.addEventListener("keydown", key); wide.addEventListener("change", gone);
    return () => { document.body.style.overflow = overflow; window.removeEventListener("keydown", key); wide.removeEventListener("change", gone); before?.focus?.(); };
  }, [mobileOpen, setMobileOpen]);
  const look = place ? tone(place.section) : undefined; const label = t(collapsed ? "nav.expand" : "nav.collapse");
  const change = <button type="button" onClick={arrange} className="side-arrange" aria-label={t("side.arrange")} title={t("side.arrange")}><ArrowUpDown className="size-4 shrink-0" />{(mobileOpen || !collapsed) && <span>{t("side.arrange")}</span>}</button>;
  const list = (name: string, close?: () => void) => arranging ? <MenuArrange sections={sections} usual={usual} tone={tone} onDone={() => setArranging(false)} />
    : <><Sections sections={sections} place={place} unread={unread} name={name} onNavigate={close} /><div className="side-foot space-y-2.5 px-4 py-3">{change}{footer}</div></>;
  return (
    <MotionConfig reducedMotion={still ? "always" : "user"}>
      <aside className={cx("side sticky top-0 z-40 hidden h-screen shrink-0 lg:block", moving && "side-moving", collapsed ? "w-[80px]" : "w-[304px]")} style={look} data-collapsed={collapsed || undefined}>
        {/* The content keeps its width while the menu grows or shrinks */}
        <div className="h-full overflow-hidden"><div className={cx("flex h-full flex-col", collapsed ? "w-[79px]" : "w-[calc(var(--side-width,304px)-1px)]")}>
          <div className={cx("flex items-center gap-2 pb-3 pt-5", collapsed ? "flex-col px-2" : "px-5")}>
            <div className="min-w-0 flex-1">{brand(collapsed)}</div>
            <button type="button" onClick={toggle} aria-label={label} title={label} className="side-toggle">{collapsed ? <PanelLeftOpen className="size-[18px] rtl:-scale-x-100" /> : <PanelLeftClose className="size-[18px] rtl:-scale-x-100" />}</button>
          </div>
          {collapsed ? <><Rail sections={sections} place={place} unread={unread} /><div className="side-foot px-3 py-3">{change}</div></> : list("wide")}
        </div></div>
      </aside>
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <motion.div className="absolute inset-0 bg-black/55 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMobileOpen(false)} />
            <motion.aside ref={drawer} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t("menu.more")} initial={{ x: t.dir === "rtl" ? "100%" : "-100%" }} animate={{ x: 0 }} exit={{ x: t.dir === "rtl" ? "100%" : "-100%" }} transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
              className="side side-touch relative flex h-full w-[88vw] max-w-[360px] flex-col shadow-2xl outline-none" style={look}>
              <div className="flex items-center gap-2 px-5 pb-3 pt-5"><div className="min-w-0 flex-1">{brand(false)}</div><button type="button" onClick={() => setMobileOpen(false)} aria-label={t("menu.close")} className="side-toggle size-11!"><X className="size-5" /></button></div>
              {list("drawer", () => setMobileOpen(false))}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </MotionConfig>
  );
}
