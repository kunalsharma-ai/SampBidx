"use client";
import { ReactNode, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, Laptop, Moon, Palette, Sun } from "lucide-react";
import { PALETTES } from "@sampbidx/core";
import { Logo, LogoIntro } from "@/components/brand/Logo";
import { PublicLanguagePicker } from "@/components/PageTranslator";
import { EffectsLayer } from "@/components/studio/Effects";
import { FestivalArtwork } from "@/components/studio/Art";
import { appearanceVars, resolveMode, usePublicLook, useSystemDark } from "@/lib/appearance";
import { cx } from "@/lib/format";
import { HeroArt, Scene, VARIANT_COPY, type AuthVariant } from "./Scenes";
export type { AuthVariant };

const KEY = "sbx-auth-appearance";
export interface AuthAppearance { colorMode: "light" | "dark" | "system"; theme: string }

/** Appearance chosen before signing in. Kept on this device and copied to the account after the first sign-in. */
export function useAuthAppearance() {
  const [a, setA] = useState<AuthAppearance>({ colorMode: "system", theme: "signature" });
  useEffect(() => {
    try { const s = JSON.parse(localStorage.getItem(KEY) ?? "null"); if (s && typeof s.theme === "string") setA({ colorMode: ["light", "dark", "system"].includes(s.colorMode) ? s.colorMode : "system", theme: PALETTES.some((p) => p.key === s.theme) ? s.theme : "signature" }); } catch { /* ignore */ }
  }, []);
  const set = (n: AuthAppearance) => { setA(n); localStorage.setItem(KEY, JSON.stringify(n)); };
  return [a, set] as const;
}
export const readAuthAppearance = (): AuthAppearance | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? "null"); } catch { return null; } };

function AppearanceMenu({ value, onChange }: { value: AuthAppearance; onChange: (a: AuthAppearance) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const f = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", f); document.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", f); document.removeEventListener("keydown", k); };
  }, [open]);
  const palettes = PALETTES.filter((p) => p.key !== "custom");
  return (
    <div className="relative" ref={ref}>
      <button type="button" className="auth-chip" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}><Palette className="size-4" /><span className="hidden sm:inline">Theme</span></button>
      <AnimatePresence>
        {open && (
          <motion.div role="dialog" aria-label="Appearance" initial={{ opacity: 0, y: 8, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8 }} transition={{ duration: 0.16 }}
            className="absolute end-0 top-11 z-50 w-[19rem] rounded-(--radius-sm) border p-3 shadow-2xl" style={{ background: "var(--surface-solid)" }}>
            <div className="mb-2 text-xs font-bold uppercase tracking-wider muted">Mode</div>
            <div className="mb-3 grid grid-cols-3 gap-1.5">
              {([["light", <Sun key="l" className="size-4" />, "Light"], ["dark", <Moon key="d" className="size-4" />, "Dark"], ["system", <Laptop key="s" className="size-4" />, "System"]] as const).map(([m, icon, label]) => (
                <button key={m} type="button" aria-pressed={value.colorMode === m} onClick={() => onChange({ ...value, colorMode: m })} className="auth-chip justify-center">{icon}{label}</button>
              ))}
            </div>
            <div className="mb-2 text-xs font-bold uppercase tracking-wider muted">Colour palette</div>
            <div className="grid max-h-64 grid-cols-2 gap-1.5 overflow-y-auto pe-1 scroll-thin">
              {palettes.map((p) => (
                <button key={p.key} type="button" onClick={() => onChange({ ...value, theme: p.key })} aria-pressed={value.theme === p.key}
                  className={cx("flex items-center gap-2 rounded-lg border px-2 py-1.5 text-start text-xs font-semibold transition hover:border-(--accent)", value.theme === p.key && "border-(--accent) ring-2 ring-(--ring)")}>
                  <span className="relative size-6 shrink-0 overflow-hidden rounded-full" style={{ background: p.accent ? `conic-gradient(${p.accent} 0 33%, ${p.accent2} 0 66%, ${p.accent3} 0)` : "conic-gradient(#fbbf24 0 33%, #f97316 0 66%, #e11d48 0)" }}>
                    {value.theme === p.key && <Check className="absolute inset-0 m-auto size-3.5 text-white drop-shadow" />}
                  </span>
                  <span className="truncate">{p.key === "signature" ? "SampBidX colours" : p.name}</span>
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * Frame for every sign-in, sign-up and recovery page. The Console and the application each have
 * their own scene, font and colours; the person's chosen palette and mode recolour it.
 */
export function AuthShell({ variant, children, aside, wide, chips, slug }: { /** The organisation named in the address, whose look the page wears */ slug?: string;  variant: AuthVariant; children: ReactNode; aside?: ReactNode; wide?: boolean; chips?: ReactNode }) {
  const [a, setA] = useAuthAppearance();
  const systemDark = useSystemDark();
  const wanted = resolveMode(variant, a.colorMode, systemDark);
  const app = variant === "app"; const org = usePublicLook(wanted, app ? slug : "-"); const look = app ? org : null; const event = look?.event ?? null;
  const mode = look?.mode ?? wanted;
  const vars = { ...(look?.themed ? {} : appearanceVars({ theme: a.theme, colorMode: a.colorMode }, mode)), ...(look?.style ?? {}) };
  const copy = VARIANT_COPY[variant];
  const darkLogo = mode === "dark";
  const card = (
    <motion.div key={variant} initial={{ opacity: 0, y: 24, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: "spring", stiffness: 140, damping: 20 }}
      className={cx("auth-panel card relative w-full p-6 sm:p-8", wide ? "max-w-2xl" : "max-w-md", variant === "console" && "neon-edge", variant === "app" && "rounded-[32px]!")}>
      {variant === "app" && <div className="pointer-events-none absolute inset-x-0 top-0 h-1.5 rounded-t-[32px]" style={{ background: "linear-gradient(90deg, var(--accent), var(--accent-2), var(--accent-3))" }} />}
      {children}
    </motion.div>
  );
  const festive = event && (
    <motion.div key={event.id} initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.6 }} className="auth-hero hidden max-w-lg lg:block" data-festival-login={event.key ?? "OWN"}>
      <FestivalArtwork art={event.look.art} colors={event.look.colors} className="fest-art big" />
      <span className="fest-chip mt-4">{event.name}</span>
      <h2 className="mt-3 text-5xl font-extrabold leading-[1.05] tracking-tight">{event.look.greeting}</h2>
      <p className="mt-4 text-lg text-white/85">{event.look.line}</p>
      {aside}
    </motion.div>
  );
  const hero = festive || (
    <motion.div initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.6, delay: 0.1 }} className="hidden max-w-lg lg:block">
      {variant === "console" && <HeroArt variant="console" />}
      <span className="auth-chip mb-5" style={{ color: "var(--accent)" }}>{copy.badge}</span>
      <h2 className="text-5xl font-extrabold leading-[1.05] tracking-tight">
        {variant === "console" ? <span className="font-mono text-4xl uppercase tracking-widest">{copy.title}</span> : <span className="accent-text">{copy.title}</span>}
      </h2>
      <p className="mt-4 text-lg muted">{copy.lead}</p>
      <ul className="mt-6 space-y-3">{copy.points.map((p, i) => <li key={i} className="flex items-center gap-3 text-sm font-semibold"><span className="grid size-8 place-items-center rounded-xl" style={{ background: "color-mix(in srgb, var(--accent) 16%, transparent)", color: "var(--accent)" }}>{p.icon}</span>{p.text}</li>)}</ul>
      {variant !== "console" && <HeroArt variant={variant} />}
      {aside}
    </motion.div>
  );
  return (
    <div data-role={variant === "console" ? "console" : "super"} className={cx("ws auth-root", variant === "console" ? "ws-console" : "ws-app", `mode-${mode}`)} style={vars} {...(look?.attrs ?? {})}>
      <LogoIntro dark={darkLogo} />
      {event ? <div className="auth-fest" aria-hidden><div className="fest-pattern" /></div> : look?.themed ? <div className="look-back" style={{ zIndex: -1 }} aria-hidden><div className={`pt pt-${look.attrs["data-pattern"]}`} /></div> : <Scene variant={variant} />}
      {look && <EffectsLayer effects={look.effects} fixed={false} />}
      <header className="relative z-20 flex items-center justify-between gap-3 px-4 py-4 sm:px-8">
        <Logo dark={darkLogo || !!event} animated height={38} />
        <div className="flex items-center gap-2">
          {chips}
          <div className="auth-chip px-1! py-0.5!"><PublicLanguagePicker className="bg-transparent px-1.5 py-1 text-xs font-semibold outline-none" /></div>
          <AppearanceMenu value={a} onChange={setA} />
        </div>
      </header>
      <main className="relative z-10 mx-auto grid min-h-[calc(100vh-80px)] max-w-7xl items-center gap-10 px-4 pb-10 sm:px-8 lg:grid-cols-2">
        {hero}<div className="flex justify-center lg:justify-end">{card}</div>
      </main>
    </div>
  );
}
