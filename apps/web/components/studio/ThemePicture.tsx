import type { CSSProperties } from "react";
import { festivalVars, themeLook, type FestivalLook, type ThemeSpec } from "@sampbidx/core";

/** The colours SampBidX had before themes existed. */
const ORIGINAL: Record<string, string> = { "--bg": "#f7f7fc", "--surface-solid": "#ffffff", "--surface": "#ffffff", "--surface-2": "#f3f4fb", "--text": "#13132b", "--muted": "#5d6185", "--border": "#e3e4f2", "--accent": "#6d4aff", "--accent-2": "#ff5c8a", "--accent-3": "#12b5cb", "--theme-1": "#6d4aff", "--theme-2": "#ff5c8a", "--theme-3": "#12b5cb", "--sidebar-bg": "linear-gradient(180deg,#11162b,#0a0e1c)", "--sidebar-ink": "#eef1fb", "--menu-active": "#8b7bff", "--button-bg": "linear-gradient(135deg,#6d4aff,#ff5c8a)", "--button-ink": "#fff", "--header-bg": "#ffffffcc", "--hero-1": "#6d4aff", "--hero-2": "#ff5c8a", "--radius": "26px", "--button-radius": "16px", "--head-font": "inherit", "--v1": "#6d4aff", "--v2": "#12b5cb", "--v3": "#ff5c8a", "--v4": "#f59e0b" };

/** A small working picture of the dashboard in a theme: menu, header, cards, buttons and charts in its real colours and shapes. */
export function ThemePicture({ spec, event, mode = "light", tall }: { spec: ThemeSpec | null; event?: FestivalLook | null; mode?: "light" | "dark"; tall?: boolean }) {
  const t = spec ? themeLook(spec, mode) : null; const v = { ...(t?.vars ?? ORIGINAL), ...(event ? festivalVars(event, t?.mode === "dark") : {}) } as Record<string, string>;
  const r = Math.min(12, parseInt(v["--radius"]) * 0.42), br = Math.min(99, parseInt(v["--button-radius"]) * 0.5); const card = t?.attrs["data-card"] ?? "solid", btn = t?.attrs["data-btn"] ?? "gradient", nav = t?.attrs["data-nav"] ?? "tile", pat = t?.attrs["data-pattern"] ?? "mesh";
  const box: CSSProperties = { borderRadius: r, background: card === "flat" ? v["--surface-2"] : card === "gradient" ? `linear-gradient(${v["--surface-solid"]}, ${v["--surface-solid"]}) padding-box, linear-gradient(135deg, ${v["--theme-1"]}, ${v["--theme-3"]}) border-box` : v["--surface"], border: card === "gradient" ? "1.2px solid transparent" : `1px solid ${card === "flat" ? "transparent" : v["--border"]}`, boxShadow: card === "outline" || card === "flat" ? "none" : "0 6px 14px -9px rgba(0,0,0,.45)" };
  const b: CSSProperties = btn === "outline" ? { border: `1.4px solid ${v["--accent"]}`, color: v["--accent"] } : btn === "soft" ? { background: `color-mix(in srgb, ${v["--accent"]} 18%, ${v["--surface-solid"]})`, color: v["--accent"] } : { background: v["--button-bg"], color: v["--button-ink"], boxShadow: btn === "glow" ? `0 0 12px ${v["--glow"]}` : undefined };
  const bar = (w: string, c: string, h = 4) => <span className="block rounded-full" style={{ width: w, height: h, background: c }} />;
  return (
    <div className={`relative isolate flex overflow-hidden text-start ${tall ? "h-72" : "h-44"}`} style={{ ...v, background: v["--bg"], color: v["--text"], fontFamily: v["--font"] } as CSSProperties} aria-hidden>
      <div className={`pt pt-${pat} -z-10`} style={{ animation: "none" }} />
      <div className="flex w-[25%] shrink-0 flex-col gap-1.5 p-2.5" style={{ background: v["--sidebar-bg"], color: v["--sidebar-ink"] }}>
        <span className="mb-1.5 text-[9px] font-extrabold" style={{ fontFamily: v["--head-font"] }}>SampBidX</span>
        {[52, 70, 60, 74, 48, ...(tall ? [66, 58, 70] : [])].map((w, i) => <span key={i} className="flex items-center gap-1.5 px-1 py-[3px]" style={{ borderRadius: 4, ...(i === 1 ? nav === "fill" ? { background: v["--menu-active"] } : nav === "bar" ? { boxShadow: `inset 2px 0 0 ${v["--menu-active"]}` } : nav === "line" ? { borderBottom: `1.4px solid ${v["--menu-active"]}` } : { background: `color-mix(in srgb, ${v["--menu-active"]} 30%, transparent)` } : {}) }}><span className="size-1.5 shrink-0 rounded-[2px]" style={{ background: i === 1 ? v["--menu-active"] : "currentColor", opacity: i === 1 ? 1 : 0.5 }} />{bar(`${w}%`, "currentColor", 3)}</span>)}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-6 items-center justify-end gap-1.5 border-b px-2.5" style={{ background: v["--header-bg"], borderColor: v["--border"] }}>{bar("26%", v["--border"], 5)}<span className="ms-auto size-3 rounded-full" style={{ background: v["--accent-2"] }} /></div>
        <div className="flex min-h-0 flex-1 flex-col gap-2 p-2.5">
          <div className="flex items-center justify-between px-2.5 py-2" style={{ borderRadius: r, background: `linear-gradient(118deg, ${v["--hero-1"]}, ${v["--hero-2"]})`, color: "#fff" }}><span className="text-[10px] font-bold" style={{ fontFamily: v["--head-font"] }}>{event ? event.greeting.replace(/\s*\{\{year\}\}/, "") : "Good morning"}</span>{bar("22%", "rgba(255,255,255,.5)")}</div>
          <div className="grid min-h-0 flex-1 grid-cols-[1.25fr_1fr] gap-2">
            <div className="flex flex-col p-2" style={box}>{bar("46%", v["--muted"], 3)}<svg viewBox="0 0 100 40" preserveAspectRatio="none" className="mt-1.5 min-h-0 w-full flex-1">{[16, 26, 20, 32, 24, 37].map((h, i) => <rect key={i} x={3 + i * 16.4} y={40 - h} width="10.5" height={h} rx={r > 5 ? 2.4 : 0.5} fill={[v["--v1"], v["--v2"], v["--v3"]][i % 3]} />)}</svg></div>
            <div className="flex flex-col gap-2"><div className="flex flex-1 flex-col justify-center gap-1.5 p-2" style={box}><span className="text-[12px] font-extrabold leading-none" style={{ fontFamily: v["--head-font"] }}>128</span>{bar("70%", v["--muted"], 3)}</div><span className="grid h-6 place-items-center text-[8px] font-bold" style={{ ...b, borderRadius: br }}>New bid</span></div>
          </div>
        </div>
      </div>
    </div>
  );
}
