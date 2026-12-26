"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { ArrowRight, Check, ChevronDown, Laptop, Menu, Moon, Palette, Sun, X } from "lucide-react";
import { api } from "@/lib/api";
import { startFor } from "@/lib/routing";
import type { Me } from "@/lib/types";
import { Icon, SiteLink } from "./parts";
import { SITE_LOOK } from "./theme";

export interface NavLink { title: string; href: string; text?: string; icon?: string }
export interface ThemeChoice { key: string; name: string; c: readonly string[]; auth: string }
const root = () => document.querySelector<HTMLElement>(".site")!;
const saved = (): { theme?: string; mode?: string } => { try { return JSON.parse(localStorage.getItem(SITE_LOOK) ?? "{}"); } catch { return {}; } };

/** Closes a menu on Escape and on a click elsewhere. */
function useAway(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null), end = useRef(close); end.current = close;
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) end.current(); }, key = (e: KeyboardEvent) => { if (e.key === "Escape") { end.current(); ref.current?.querySelector("button")?.focus(); } };
    document.addEventListener("pointerdown", out); document.addEventListener("keydown", key); return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", key); };
  }, [open]);
  return ref;
}

export function LookPicker({ themes, first, mode: firstMode }: { themes: ThemeChoice[]; first: string; mode: string }) {
  const [open, setOpen] = useState(false), [theme, setTheme] = useState(first), [mode, setMode] = useState(firstMode), ref = useAway(open, () => setOpen(false));
  useEffect(() => { const s = saved(); if (s.theme && themes.some((t) => t.key === s.theme)) setTheme(s.theme); if (s.mode) setMode(s.mode); }, [themes]);
  useEffect(() => {
    if (mode !== "system") return;
    const q = matchMedia("(prefers-color-scheme: dark)"), f = () => { root().classList.toggle("mode-dark", q.matches); root().classList.toggle("mode-light", !q.matches); };
    q.addEventListener("change", f); return () => q.removeEventListener("change", f);
  }, [mode]);
  const set = (t: string, m: string) => {
    setTheme(t); setMode(m); const e = root(), dark = m === "dark" || (m === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    e.dataset.theme = t; e.classList.toggle("mode-dark", dark); e.classList.toggle("mode-light", !dark);
    try {
      localStorage.setItem(SITE_LOOK, JSON.stringify({ theme: t, mode: m }));
      // The sign-in pages follow, so the way into the workspace keeps its colours.
      const look = JSON.parse(localStorage.getItem("sbx-auth-look-app") ?? "{}"); localStorage.setItem("sbx-auth-look-app", JSON.stringify({ ...look, colorMode: m, palette: themes.find((x) => x.key === t)?.auth ?? look.palette }));
    } catch { /* private window: the choice lasts until the page closes */ }
  };
  return (
    <div className="s-drop" ref={ref}>
      <button type="button" className="s-round" aria-label="Colours and dark mode" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}><Palette className="size-[18px]" /></button>
      {open && <div className="s-pop look" role="dialog" aria-label="Colours and dark mode">
        <h2>Mode</h2>
        <div className="modes">{([["light", Sun, "Light"], ["dark", Moon, "Dark"], ["system", Laptop, "System"]] as const).map(([k, I, n]) => <button key={k} type="button" aria-pressed={mode === k} onClick={() => set(theme, k)}><I className="size-4" />{n}</button>)}</div>
        {themes.length > 1 && <><h2>Colours</h2><div className="themes">{themes.map((t) => <button key={t.key} type="button" aria-pressed={theme === t.key} onClick={() => set(t.key, mode)}><i style={{ background: `linear-gradient(135deg, ${t.c[0]} 30%, ${t.c[1]} 30% 55%, ${t.c[2]} 55% 78%, ${t.c[3]} 78%)` }}>{theme === t.key && <Check />}</i>{t.name}</button>)}</div></>}
      </div>}
    </div>
  );
}

/** Shows "Open workspace" to people who are still signed in. Asks the server only when this browser remembers a sign-in. */
export function useWorkspace(): string | null {
  const [to, setTo] = useState<string | null>(null);
  useEffect(() => { try { if (!localStorage.getItem("sbx-signed-in-app")) return; } catch { return; } api<Me>("/auth/me").then((m) => { if (m.stage === "FULL" && m.level !== "console") setTo(startFor(m)); }).catch(() => undefined); }, []);
  return to;
}
export function Entry({ login, signup, onGo }: { login: string; signup: string | null; onGo?: () => void }) {
  const to = useWorkspace();
  if (to) return <a className="s-btn main" href={to}>Open workspace<ArrowRight className="size-4" aria-hidden /></a>;
  return <><SiteLink href="/login" className="s-btn plain login" onClick={onGo}>{login}</SiteLink>{signup && <SiteLink href="/signup" className="s-btn main" onClick={onGo}>{signup}</SiteLink>}</>;
}

export function Header({ logo, menu, resources, login, signup, picker }: { logo: ReactNode; menu: NavLink[]; resources: NavLink[]; login: string; signup: string | null; picker: ReactNode }) {
  const path = usePathname(), [more, setMore] = useState(false), [open, setOpen] = useState(false), [down, setDown] = useState(false), ref = useAway(more, () => setMore(false));
  const here = (h: string) => path === h.split(/[?#]/)[0], inRes = resources.some((r) => here(r.href) && !menu.some((m) => here(m.href)));
  useEffect(() => { const f = () => setDown(window.scrollY > 12); f(); addEventListener("scroll", f, { passive: true }); return () => removeEventListener("scroll", f); }, []);
  useEffect(() => { setMore(false); setOpen(false); }, [path]);
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false); document.body.style.overflow = "hidden"; addEventListener("keydown", k); return () => { document.body.style.overflow = ""; removeEventListener("keydown", k); }; }, [open]);
  const contact = menu.filter((m) => m.href.startsWith("/contact")), main = menu.filter((m) => !m.href.startsWith("/contact"));
  const item = (m: NavLink) => <SiteLink key={m.title + m.href} href={m.href} aria-current={here(m.href) ? "page" : undefined}>{m.title}</SiteLink>;
  return (
    <header className={`s-header ${down ? "down" : ""}`}>
      <div className="s-wrap">
        <SiteLink href="/" className="logo" aria-label="SampBidx, home">{logo}</SiteLink>
        <nav aria-label="Main menu">
          <SiteLink href="/" className="home" aria-current={path === "/" ? "page" : undefined}>Home</SiteLink>{main.map(item)}
          {resources.length > 0 && <div className="s-drop" ref={ref}><button type="button" className={inRes ? "on" : ""} aria-expanded={more} aria-haspopup="true" onClick={() => setMore(!more)}>Resources<ChevronDown className="size-4" /></button>
            {more && <div className="s-pop res">{resources.map((r) => <SiteLink key={r.title} href={r.href} onClick={() => setMore(false)}><span className="ic"><Icon name={r.icon ?? ""} /></span><span><b>{r.title}</b><small>{r.text}</small></span></SiteLink>)}</div>}</div>}
          {contact.map(item)}
        </nav>
        <div className="end">{picker}<span className="wide"><Entry login={login} signup={signup} /></span>
          <button type="button" className="s-round burger" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="s-mobile" onClick={() => setOpen(!open)}>{open ? <X className="size-5" /> : <Menu className="size-5" />}</button></div>
      </div>
      <div id="s-mobile" className={`s-mobile ${open ? "open" : ""}`} inert={!open}><nav aria-label="Menu">
        <SiteLink href="/" onClick={() => setOpen(false)}>Home</SiteLink>{menu.map((m) => <SiteLink key={m.title} href={m.href} aria-current={here(m.href) ? "page" : undefined} onClick={() => setOpen(false)}>{m.title}</SiteLink>)}
        {resources.length > 0 && <><h2>Resources</h2><div className="grid2">{resources.map((r) => <SiteLink key={r.title} href={r.href} onClick={() => setOpen(false)}><Icon name={r.icon ?? ""} />{r.title}</SiteLink>)}</div></>}
        <div className="cta"><Entry login={login} signup={signup} onGo={() => setOpen(false)} /></div></nav></div>
    </header>
  );
}

export function Banner({ id, title, button, href }: { id: string; title: string; button: string; href: string }) {
  const [gone, setGone] = useState(false);
  useEffect(() => { try { setGone(sessionStorage.getItem("sbx-banner") === id); } catch { /* shown again next time */ } }, [id]);
  if (gone) return null;
  return <div className="s-banner" role="region" aria-label="Announcement"><span>{title}</span>{href && <SiteLink href={href}>{button || "Read more"}<ArrowRight className="size-4" aria-hidden /></SiteLink>}<button type="button" aria-label="Hide this announcement" onClick={() => { setGone(true); try { sessionStorage.setItem("sbx-banner", id); } catch { /* fine */ } }}><X className="size-4" /></button></div>;
}
