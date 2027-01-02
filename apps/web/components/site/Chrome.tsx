"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { ArrowRight, Check, ChevronDown, Menu, Palette, X } from "lucide-react";
import { api } from "@/lib/api";
import { startFor } from "@/lib/routing";
import type { Me } from "@/lib/types";
import { glide } from "./Glide";
import { Icon, SiteLink } from "./parts";
import { SITE_LOOK } from "./theme";

export interface NavLink { title: string; href: string; text?: string; icon?: string }
export interface ThemeChoice { key: string; name: string; dark: boolean; c: readonly string[]; ground: string; line: string; btn: string; rooms: readonly string[]; auth: string }
const root = () => document.querySelector<HTMLElement>(".site")!;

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

export function LookPicker({ themes, first }: { themes: ThemeChoice[]; first: string }) {
  const [open, setOpen] = useState(false), [theme, setTheme] = useState(first), ref = useAway(open, () => setOpen(false));
  // The early script has chosen already: the saved theme, or the one for dark devices
  useEffect(() => { setTheme(root().dataset.theme ?? first); }, [first]);
  const set = (t: ThemeChoice) => {
    setTheme(t.key); const e = root(); glide(() => { e.dataset.theme = t.key; e.classList.toggle("mode-dark", t.dark); e.classList.toggle("mode-light", !t.dark); });
    try {
      localStorage.setItem(SITE_LOOK, JSON.stringify({ theme: t.key }));
      // The sign-in pages follow, so the way into the workspace keeps its colours.
      const look = JSON.parse(localStorage.getItem("sbx-auth-look-app") ?? "{}"); localStorage.setItem("sbx-auth-look-app", JSON.stringify({ ...look, colorMode: t.dark ? "dark" : "light", palette: t.auth }));
    } catch { /* private window: the choice lasts until the page closes */ }
  };
  return (
    <div className="s-drop" ref={ref}>
      <button type="button" className="s-round" aria-label="Choose a theme" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}><Palette className="size-[18px]" /></button>
      {open && <div className="s-pop look" role="dialog" aria-label="Choose a theme"><p className="lbl">Theme</p>
        <div className="themes">{themes.map((t) => <button key={t.key} type="button" aria-pressed={theme === t.key} onClick={() => set(t)}><i style={{ background: t.ground, borderColor: t.line }}><u style={{ background: t.rooms[0] }} /><u style={{ background: t.btn }} /></i>{t.name}{theme === t.key && <Check className="size-4" aria-hidden />}</button>)}</div></div>}
    </div>
  );
}

/** Shows "Open workspace" to people who are still signed in. Asks the server only when this browser remembers a sign-in. */
export function useWorkspace(): string | null {
  const [to, setTo] = useState<string | null>(null);
  useEffect(() => { try { if (!localStorage.getItem("sbx-signed-in-app")) return; } catch { return; } api<Me>("/auth/me").then((m) => { if (m.stage === "FULL" && m.level !== "console") setTo(startFor(m)); }).catch(() => undefined); }, []);
  return to;
}
export function Entry({ login, signup, demo, onGo }: { login: string; signup: string | null; demo: string | null; onGo?: () => void }) {
  const to = useWorkspace();
  if (to) return <a className="s-btn main" href={to}>Open workspace<ArrowRight className="size-4" aria-hidden /></a>;
  return <><SiteLink href="/login" className="s-btn plain login" onClick={onGo}>{login}</SiteLink>{demo && <SiteLink href="/book-a-demo" className="s-btn soft" onClick={onGo}>{demo}</SiteLink>}{signup && <SiteLink href="/signup" className="s-btn main" onClick={onGo}>{signup}</SiteLink>}</>;
}

/** Which part of the homepage is being read, for the links of the menu that lead to one. */
function useSpot(path: string, ids: string): string {
  const [at, setAt] = useState("");
  useEffect(() => {
    setAt(""); if (path !== "/" || !ids) return;
    const all = ids.split(" ").map((i) => document.getElementById(i)).filter((x): x is HTMLElement => !!x), seen = new Set<string>();
    const o = new IntersectionObserver((l) => { for (const e of l) if (e.isIntersecting) seen.add(e.target.id); else seen.delete(e.target.id); setAt(all.find((x) => seen.has(x.id))?.id ?? ""); }, { rootMargin: "-35% 0px -55% 0px" });
    all.forEach((x) => o.observe(x)); return () => o.disconnect();
  }, [path, ids]);
  return at;
}

export function Header({ logo, menu, resources, login, signup, demo, picker }: { logo: ReactNode; menu: NavLink[]; resources: NavLink[]; login: string; signup: string | null; demo: string | null; picker: ReactNode }) {
  const path = usePathname(), [more, setMore] = useState(false), [open, setOpen] = useState(false), [down, setDown] = useState(false), ref = useAway(more, () => setMore(false));
  const spot = useSpot(path, menu.filter((m) => m.href.startsWith("/#")).map((m) => m.href.slice(2)).join(" "));
  const here = (h: string) => (h.startsWith("/#") ? spot === h.slice(2) : path === h.split(/[?#]/)[0] || path.startsWith(`${h.split(/[?#]/)[0]}/`)), inRes = resources.some((r) => here(r.href) && !menu.some((m) => here(m.href)));
  useEffect(() => { const f = () => setDown(window.scrollY > 12); f(); addEventListener("scroll", f, { passive: true }); return () => removeEventListener("scroll", f); }, []);
  useEffect(() => { setMore(false); setOpen(false); }, [path]);
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false); document.body.style.overflow = "hidden"; addEventListener("keydown", k); return () => { document.body.style.overflow = ""; removeEventListener("keydown", k); }; }, [open]);
  const contact = menu.filter((m) => m.href.startsWith("/contact")), main = menu.filter((m) => !m.href.startsWith("/contact")), mark = (m: NavLink) => (here(m.href) ? (m.href.startsWith("/#") ? "location" : "page") : undefined);
  const item = (m: NavLink) => <SiteLink key={m.title + m.href} href={m.href} aria-current={mark(m)}>{m.title}</SiteLink>;
  return (
    <header className={`s-header ${down || open ? "down" : ""}`}>
      <div className="s-wrap">
        <SiteLink href="/" className="logo" aria-label="SampBidx, home">{logo}</SiteLink>
        <nav aria-label="Main menu">
          <SiteLink href="/" className="home" aria-current={path === "/" && !spot ? "page" : undefined}>Home</SiteLink>{main.map(item)}
          {resources.length > 0 && <div className="s-drop" ref={ref}><button type="button" className={inRes ? "on" : ""} aria-expanded={more} aria-haspopup="true" onClick={() => setMore(!more)}>Help &amp; Support<ChevronDown className="size-4" aria-hidden /></button>
            {more && <div className="s-pop res">{resources.map((r) => <SiteLink key={r.title} href={r.href} onClick={() => setMore(false)}><Icon name={r.icon ?? ""} /><span><b>{r.title}</b><small>{r.text}</small></span></SiteLink>)}</div>}</div>}
          {contact.map(item)}
        </nav>
        <div className="end">{picker}<span className="wide"><Entry login={login} signup={signup} demo={demo} /></span>
          <button type="button" className="s-round burger" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="s-mobile" onClick={() => setOpen(!open)}>{open ? <X className="size-5" /> : <Menu className="size-5" />}</button></div>
      </div>
      <div id="s-mobile" className={`s-mobile ${open ? "open" : ""}`} inert={!open}><nav aria-label="Menu">
        <SiteLink href="/" onClick={() => setOpen(false)}>Home</SiteLink>{menu.map((m) => <SiteLink key={m.title} href={m.href} aria-current={mark(m)} onClick={() => setOpen(false)}>{m.title}</SiteLink>)}
        {resources.length > 0 && <><p className="lbl">Help &amp; Support</p><div className="grid2">{resources.map((r) => <SiteLink key={r.title} href={r.href} onClick={() => setOpen(false)}><Icon name={r.icon ?? ""} />{r.title}</SiteLink>)}</div></>}
        <div className="cta"><Entry login={login} signup={signup} demo={demo} onGo={() => setOpen(false)} /></div></nav></div>
    </header>
  );
}

export function Banner({ id, title, button, href }: { id: string; title: string; button: string; href: string }) {
  const [gone, setGone] = useState(false);
  useEffect(() => { try { setGone(sessionStorage.getItem("sbx-banner") === id); } catch { /* shown again next time */ } }, [id]);
  if (gone) return null;
  return <div className="s-banner" role="region" aria-label="Announcement"><span>{title}</span>{href && <SiteLink href={href}>{button || "Read more"}<ArrowRight className="size-4" aria-hidden /></SiteLink>}<button type="button" aria-label="Hide this announcement" onClick={() => { setGone(true); try { sessionStorage.setItem("sbx-banner", id); } catch { /* fine */ } }}><X className="size-4" /></button></div>;
}
