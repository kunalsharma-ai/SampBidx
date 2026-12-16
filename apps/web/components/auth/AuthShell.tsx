"use client";
import { ReactNode, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, Laptop, Moon, Palette, Sun } from "lucide-react";
import { PALETTES } from "@sampbidx/core";
import { Logo, LogoIntro } from "@/components/brand/Logo";
import { PublicLanguagePicker } from "@/components/PageTranslator";
import { appearanceVars, resolveMode, useSystemDark } from "@/lib/appearance";
import { cx } from "@/lib/format";
import { HeroArt, Scene, VARIANT_COPY, type AuthVariant } from "./Scenes";
export type { AuthVariant };

const KEY = "sbx-auth-appearance";
const WS_CLASS: Record<AuthVariant, string> = { console: "ws-console", super: "ws-super", manager: "ws-manager", executive: "ws-exec" };
const LEVEL: Record<AuthVariant, string> = { console: "console", super: "super", manager: "manager", executive: "executive" };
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
                  <span className="truncate">{p.key === "signature" ? "Workspace colours" : p.name}</span>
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
 * Frame for every sign-in, sign-up and recovery page. Each workspace variant has its own
 * scene, font, layout and colours; the person's chosen palette and mode recolour it.
 */
export function AuthShell({ variant, children, aside, wide, chips }: { variant: AuthVariant; children: ReactNode; aside?: ReactNode; wide?: boolean; chips?: ReactNode }) {
  const [a, setA] = useAuthAppearance();
  const systemDark = useSystemDark();
  const mode = resolveMode(LEVEL[variant], a.colorMode, systemDark);
  const vars = appearanceVars({ theme: a.theme, colorMode: a.colorMode }, mode);
  const copy = VARIANT_COPY[variant];
  const darkLogo = mode === "dark";
  const card = (
    <motion.div key={variant} initial={{ opacity: 0, y: 24, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: "spring", stiffness: 140, damping: 20 }}
      className={cx("auth-panel card relative w-full p-6 sm:p-8", wide ? "max-w-2xl" : "max-w-md", variant === "console" && "neon-edge", variant === "manager" && "rounded-md!", variant === "super" && "rounded-[32px]!")}>
      {variant === "super" && <div className="pointer-events-none absolute inset-x-0 top-0 h-1.5 rounded-t-[32px]" style={{ background: "linear-gradient(90deg, var(--accent), var(--accent-2), var(--accent-3))" }} />}
      {variant === "manager" && <div className="pointer-events-none absolute inset-y-0 start-0 w-1 rounded-s-md" style={{ background: "var(--accent)" }} />}
      {children}
    </motion.div>
  );
  const hero = (
    <motion.div initial={{ opacity: 0, x: variant === "manager" ? 30 : -30 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.6, delay: 0.1 }} className="hidden max-w-lg lg:block">
      {variant === "console" && <HeroArt variant="console" />}
      <span className="auth-chip mb-5" style={{ color: "var(--accent)" }}>{copy.badge}</span>
      <h2 className={cx("font-extrabold leading-[1.05] tracking-tight", variant === "manager" ? "text-4xl" : "text-5xl")}>
        {variant === "console" ? <span className="font-mono text-4xl uppercase tracking-widest">{copy.title}</span> : <span className="accent-text">{copy.title}</span>}
      </h2>
      <p className="mt-4 text-lg muted">{copy.lead}</p>
      <ul className="mt-6 space-y-3">{copy.points.map((p, i) => <li key={i} className="flex items-center gap-3 text-sm font-semibold"><span className="grid size-8 place-items-center rounded-xl" style={{ background: "color-mix(in srgb, var(--accent) 16%, transparent)", color: "var(--accent)" }}>{p.icon}</span>{p.text}</li>)}</ul>
      {variant !== "console" && <HeroArt variant={variant} />}
      {aside}
    </motion.div>
  );
  return (
    <div className={cx("ws auth-root", WS_CLASS[variant], `mode-${mode}`)} style={vars}>
      <LogoIntro dark={darkLogo} />
      <Scene variant={variant} />
      <header className="relative z-20 flex items-center justify-between gap-3 px-4 py-4 sm:px-8">
        <Logo dark={darkLogo} animated height={38} />
        <div className="flex items-center gap-2">
          {chips}
          <div className="auth-chip px-1! py-0.5!"><PublicLanguagePicker className="bg-transparent px-1.5 py-1 text-xs font-semibold outline-none" /></div>
          <AppearanceMenu value={a} onChange={setA} />
        </div>
      </header>
      <main className={cx("relative z-10 mx-auto grid min-h-[calc(100vh-80px)] max-w-7xl items-center gap-10 px-4 pb-10 sm:px-8",
        variant === "executive" ? "justify-items-center" : "lg:grid-cols-2")}>
        {variant === "executive" ? (
          <div className="flex w-full flex-col items-center">
            <div className="mb-6 hidden text-center lg:block">
              <span className="auth-chip mb-3" style={{ color: "var(--accent)" }}>{copy.badge}</span>
              <h2 className="text-4xl font-black tracking-tight"><span className="accent-text">{copy.title}</span></h2>
            </div>
            {card}
          </div>
        ) : variant === "manager" ? (<>{<div className="flex justify-center lg:justify-start">{card}</div>}{hero}</>) : (<>{hero}<div className="flex justify-center lg:justify-end">{card}</div></>)}
      </main>
    </div>
  );
}
