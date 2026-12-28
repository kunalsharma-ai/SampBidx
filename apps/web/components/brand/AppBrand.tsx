"use client";
import "./apps.css";
import { useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { cx } from "@/lib/format";
import { APP_BRANDS, sampApp, type SampApp } from "@/lib/apps";

/** Somebody switched movement off in SampBidx. A picture file cannot see that, so the still file is shown instead. */
const watch = (tell: () => void) => { const o = new MutationObserver(tell); o.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] }); return () => o.disconnect(); };
const useStill = () => useSyncExternalStore(watch, () => document.documentElement.classList.contains("anim-off"), () => false);
export const glowOf = (app: SampApp) => ({ "--g1": APP_BRANDS[app].glow[0], "--g2": APP_BRANDS[app].glow[1] }) as CSSProperties;

function Art({ moving, still, width, height, alt = "", className }: { moving: string; still: string; width: number; height: number; alt?: string; className?: string }) {
  const off = useStill();
  // Loading late also means that the logo for the other mode, which is hidden, is never fetched
  const img = <img src={off ? still : moving} alt={alt} width={width} height={height} loading="lazy" decoding="async" draggable={false} />;
  return <picture className={className}>{!off && <source media="(prefers-reduced-motion: reduce)" srcSet={still} />}{img}</picture>;
}

/** The animated icon of an application. `tile` puts it on white with the light of its colours around it. The name must stand beside it, or be given as `label`. */
export function AppMark({ app, size = 24, tile, still, label, className, children }: { app: SampApp; size?: number; tile?: boolean; /** For long lists */ still?: boolean; label?: string; className?: string; children?: ReactNode }) {
  const b = APP_BRANDS[app], inner = tile ? Math.round(size * 0.76) : size;
  return (
    <span className={cx("app-mark", tile && "app-tile", !still && "app-in", className)} style={{ width: size, height: size, ...glowOf(app) }} data-app-logo={app}>
      {tile && <span className="app-ring" aria-hidden />}
      <Art moving={still ? b.iconStill : b.icon} still={b.iconStill} width={inner} height={inner} alt={label} />
      {children}
    </span>
  );
}

/** The full logo with name and line, made for the light or the dark background it stands on. */
export function AppWordmark({ app, height = 56, className }: { app: SampApp; height?: number; className?: string }) {
  const b = APP_BRANDS[app];
  if (!b.aspect) return <span className={cx("app-word gap-3 px-1", className)} data-app-logo={app}><AppMark app={app} size={Math.round(height * 0.72)} tile /><span className="font-extrabold tracking-tight" style={{ fontSize: `min(${height * 0.36}px, 8vw)` }} data-no-translate>{b.name}</span></span>;
  const file = (mode: string, type: string) => `/apps/${app}/logo-${mode}.${type}`, width = Math.round(height * b.aspect);
  return <span className={cx("app-word app-in", className)} data-app-logo={app}>{(["light", "dark"] as const).map((m) => <Art key={m} className={`for-${m}`} moving={file(m, "svg")} still={file(m, "png")} width={width} height={height} alt={b.name} />)}</span>;
}

/** A name with its icon in front, wherever an application is mentioned. Other names are shown as they are. */
export function AppName({ name, size = 20, still, className }: { name: string; size?: number; still?: boolean; className?: string }) {
  const app = sampApp(name);
  return app ? <span className={cx("app-name", className)}><AppMark app={app} size={size} still={still} /><span>{name}</span></span> : <span className={className}>{name}</span>;
}
