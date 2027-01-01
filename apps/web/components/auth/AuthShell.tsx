"use client";
import { ReactNode, useEffect, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { Check, Laptop, Moon, Palette, RotateCcw, Sun, X } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { PublicLanguagePicker } from "@/components/PageTranslator";
import { EffectsLayer } from "@/components/studio/Effects";
import { FestivalArtwork } from "@/components/studio/Art";
import { resolveMode, usePublicLook, useSystemDark } from "@/lib/appearance";
import { cx } from "@/lib/format";
import { ConsoleArt, ConsoleBackdrop } from "./ConsoleWorld";
import { MarketArt, MarketBackdrop } from "./MarketWorld";
import { ARTS, AUTH_PALETTES, CHOICES, DEFAULT_LOOK, earlyLook, lookVars, useAuthLook, type AuthLook, type Portal } from "./look";

function Group({ title, className, children }: { title: string; className?: string; children: ReactNode }) {
  return <div className={cx("mt-4", className)}><div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider muted">{title}</div>{children}</div>;
}

function LookMenu({ portal, value, onChange, themed }: { portal: Portal; value: AuthLook; onChange: (a: AuthLook) => void; /** The organisation's own theme colours this page */ themed: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const f = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", f); document.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", f); document.removeEventListener("keydown", k); };
  }, [open]);
  const pick = (k: keyof AuthLook, list: readonly (readonly [string, string])[]) => (
    <div className="flex gap-1.5">{list.map(([key, label]) => <button key={key} type="button" aria-pressed={value[k] === key} onClick={() => onChange({ ...value, [k]: key })} className="opt">{label}</button>)}</div>
  );
  return (
    <div className="relative" ref={ref}>
      <button type="button" className="auth-chip" aria-label="Design of this page" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}><Palette className="size-4" /><span className="hidden sm:inline">Design</span></button>
      <AnimatePresence>
        {open && (
          <motion.div role="dialog" aria-label="Design of this page" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={{ duration: 0.16 }} className="look-menu scroll-thin">
            <div className="flex items-center justify-between gap-2"><b className="text-sm">Design of this page</b><button type="button" aria-label="Close" onClick={() => setOpen(false)} className="rounded p-1 muted hover:text-(--text)"><X className="size-4" /></button></div>
            {themed && <p className="mt-2 text-xs muted">Your organisation has set the colours of this page. Your own colours show again when it removes them.</p>}
            <Group title="Mode"><div className="flex gap-1.5">{([["light", <Sun key="l" className="size-4" />, "Light"], ["dark", <Moon key="d" className="size-4" />, "Dark"], ["system", <Laptop key="s" className="size-4" />, "System"]] as const).map(([m, icon, label]) => <button key={m} type="button" aria-pressed={value.colorMode === m} onClick={() => onChange({ ...value, colorMode: m })} className="opt">{icon}{label}</button>)}</div></Group>
            <Group title="Colours">
              <div className="grid grid-cols-2 gap-1.5">{AUTH_PALETTES.map((p) => (
                <button key={p.key} type="button" aria-pressed={value.palette === p.key} onClick={() => onChange({ ...value, palette: p.key })} className="opt swatch"><i style={{ background: `conic-gradient(${p.c.map((x, i) => `${x} ${i * 25}% ${(i + 1) * 25}%`).join(",")})` }}>{value.palette === p.key && <Check />}</i><span>{p.name}</span></button>
              ))}</div>
            </Group>
            <Group title="Colour strength">{pick("gradient", CHOICES.gradient)}</Group>
            <Group title="Background"><div className="[&>div]:grid [&>div]:grid-cols-2">{pick("background", CHOICES.background)}</div></Group>
            <Group title="Movement">{pick("motion", CHOICES.motion)}</Group>
            <Group title="Form surface">{pick("panel", CHOICES.panel)}</Group>
            <Group title="Illustration" className="hidden lg:block">{pick("art", ARTS[portal])}</Group>
            <Group title="Position of the form" className="hidden lg:block">{pick("side", CHOICES.side)}</Group>
            <button type="button" onClick={() => onChange(DEFAULT_LOOK[portal])} className="opt mt-4 w-full"><RotateCcw className="size-3.5" />Back to the original design</button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const COPY: Record<Portal, { title: string; lead: string }> = {
  console: { title: "The control room of SampBidx", lead: "Organisations, plans, trials, access and security, all run from one place." },
  app: { title: "Where every bid comes together", lead: "Requests, bids, quotations, vendors and your team, in one structured workspace." },
};

/** Layers follow the pointer a little. Only for a mouse, never while motion is reduced, and at most once per frame. */
function useParallax(on: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !on || !window.matchMedia("(pointer: fine) and (min-width: 1024px) and (prefers-reduced-motion: no-preference)").matches) return;
    let frame = 0;
    const move = (e: PointerEvent) => { if (frame) return; frame = requestAnimationFrame(() => { frame = 0; el.style.setProperty("--px", ((e.clientX / window.innerWidth) * 2 - 1).toFixed(3)); el.style.setProperty("--py", ((e.clientY / window.innerHeight) * 2 - 1).toFixed(3)); }); };
    window.addEventListener("pointermove", move, { passive: true });
    return () => { window.removeEventListener("pointermove", move); cancelAnimationFrame(frame); el.style.removeProperty("--px"); el.style.removeProperty("--py"); };
  }, [on]);
  return ref;
}

/**
 * Frame of every sign-in, sign-up and recovery page. The Console and the application share nothing one can see:
 * each has its own scene, panel, colours and saved design.
 */
export function AuthShell({ variant, children, title, lead, wide, slug }: { variant: Portal; children: ReactNode; /** Replaces the words beside the form */ title?: string; lead?: string; wide?: boolean; /** The organisation named in the address, whose look the page wears */ slug?: string }) {
  const [v, setV] = useAuthLook(variant);
  const app = variant === "app";
  const wanted = resolveMode(variant, v.colorMode, useSystemDark());
  // Only the organisations' page wears the theme or the festival of an organisation.
  const org = usePublicLook(wanted, app ? slug : "-"); const look = app ? org : null; const event = look?.event ?? null; const themed = !!look?.themed;
  const mode = look?.mode ?? wanted;
  const vars = { ...(themed ? { "--deep-1": "color-mix(in srgb, var(--accent) 78%, #0a1030)", "--deep-2": "color-mix(in srgb, var(--accent-2) 72%, #0a1030)", "--deep-3": "color-mix(in srgb, var(--accent-3) 72%, #0a1030)" } : lookVars(v.palette, mode)), ...(look?.style ?? {}) } as React.CSSProperties;
  const root = useParallax(v.motion === "full");
  const dark = mode === "dark" || !!event;
  return (
    <MotionConfig reducedMotion={v.motion === "off" ? "always" : "user"}>
      <div ref={root} suppressHydrationWarning className={cx("ws px", app ? "ws-app mk" : "ws-console cc", `mode-${mode}`)} style={vars} {...(look?.attrs ?? {})}
        data-background={v.background} data-gradient={v.gradient} data-art={v.art} data-motion={v.motion} data-side={v.side} data-panel={v.panel} data-event={event ? "1" : undefined} data-wide={wide || undefined}>
        <script dangerouslySetInnerHTML={{ __html: earlyLook(variant) }} />
        {event ? <div className="auth-fest" aria-hidden><div className="fest-pattern" /></div> : app ? <MarketBackdrop /> : <ConsoleBackdrop />}
        {look && <EffectsLayer effects={look.effects} fixed={false} />}
        <header className="px-head">
          {app ? <a className="px-logo" href="/" aria-label="SampBidx homepage"><Logo dark={dark} height={36} /></a> : <span className="px-logo"><Logo dark={dark} height={36} /></span>}
          <div className="flex items-center gap-2">
            <div className="auth-chip px-1! py-0.5!"><PublicLanguagePicker className="bg-transparent px-1.5 py-1 text-xs font-semibold outline-none [&>option]:text-slate-900" /></div>
            <LookMenu portal={variant} value={v} onChange={setV} themed={themed} />
          </div>
        </header>
        <main className="px-main">
          <section className="px-hero">
            {event ? (
              <div className="auth-hero" data-festival-login={event.key ?? "OWN"}>
                <FestivalArtwork art={event.look.art} colors={event.look.colors} className="fest-art big" />
                <span className="fest-chip mt-4">{event.name}</span>
                <h2 className="mt-3 text-5xl font-extrabold leading-[1.05] tracking-tight">{event.look.greeting}</h2>
                <p className="mt-4 text-lg text-white/85">{event.look.line}</p>
              </div>
            ) : <>
              {app ? <MarketArt art={v.art} /> : <ConsoleArt art={v.art} />}
              <div className="px-words"><h2>{title ?? COPY[variant].title}</h2><p>{lead ?? COPY[variant].lead}</p></div>
            </>}
          </section>
          <div className="px-side"><div className="px-panel">{children}</div></div>
        </main>
      </div>
    </MotionConfig>
  );
}
