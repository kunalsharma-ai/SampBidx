"use client";
import { useId, type CSSProperties, type ReactNode } from "react";
import { PROFILE_THEMES } from "@sampbidx/core";
import { cx } from "@/lib/format";
import { pictureUrl } from "@/lib/presence";

export const themeOf = (key: string) => PROFILE_THEMES.find((t) => t.key === key) ?? PROFILE_THEMES[0];
/** The colours of a profile, for everything inside. `--pt` is the readable one for text on a card. */
export const themeVars = (key: string) => { const t = themeOf(key); return { "--pa": t.a, "--pb": t.b, "--pt": "color-mix(in oklab, var(--pa) 62%, var(--text))" } as CSSProperties; };

function Pattern({ kind }: { kind: string }) {
  const id = useId();
  const svg = (body: ReactNode, box = "0 0 800 200") => <svg aria-hidden viewBox={box} preserveAspectRatio="xMidYMid slice" className="absolute inset-0 size-full">{body}</svg>;
  if (kind === "waves") return svg(<g fill="#fff">{[[0, 0.1, 110], [1, 0.12, 135], [2, 0.16, 160]].map(([i, o, y]) => <path key={i} className="banner-wave" style={{ animationDelay: `${-i * 4}s` }} opacity={o} d={`M-100 ${y} C 50 ${y - 50}, 150 ${y + 40}, 300 ${y} S 550 ${y - 45}, 700 ${y} S 900 ${y + 30}, 1000 ${y - 10} V 220 H -100 Z`} />)}</g>);
  if (kind === "peaks") return svg(<g fill="#fff"><path opacity=".12" d="M0 200 140 70 230 150 360 30 520 170 640 80 800 200Z" /><path opacity=".16" d="M0 200 90 130 200 190 330 100 470 200 600 120 720 190 800 150V200Z" /><circle cx="660" cy="45" r="22" opacity=".3" /></g>);
  if (kind === "orbits") return svg(<g fill="none" stroke="#fff" strokeOpacity=".28"><g className="banner-turn" style={{ transformOrigin: "620px 90px" }}>{[40, 75, 115, 160].map((r, i) => <g key={r}><circle cx="620" cy="90" r={r} strokeWidth={1.4} /><circle cx={620 + r * Math.cos(i * 1.7)} cy={90 + r * Math.sin(i * 1.7)} r={4 + i} fill="#fff" fillOpacity=".6" stroke="none" /></g>)}</g></g>);
  if (kind === "grid") return svg(<><defs><pattern id={id} width="28" height="28" patternUnits="userSpaceOnUse"><path d="M28 0H0V28" fill="none" stroke="#fff" strokeOpacity=".22" /></pattern></defs><rect width="800" height="200" fill={`url(#${id})`} /><g fill="#fff" fillOpacity=".18">{[[3, 2], [9, 4], [15, 1], [21, 3], [25, 5], [12, 5]].map(([x, y]) => <rect key={`${x}${y}`} x={x * 28} y={y * 28} width="28" height="28" />)}</g></>);
  if (kind === "confetti") return svg(<g fill="#fff">{Array.from({ length: 46 }, (_, i) => { const x = (i * 173) % 800, y = (i * 67) % 200, o = 0.14 + ((i * 7) % 5) * 0.07; return i % 3 ? <rect key={i} x={x} y={y} width="9" height="4" rx="2" opacity={o} transform={`rotate(${(i * 47) % 180} ${x} ${y})`} /> : <circle key={i} cx={x} cy={y} r="3.5" opacity={o} />; })}</g>);
  if (kind === "mesh") return <span aria-hidden className="absolute inset-0" style={{ background: "radial-gradient(60% 90% at 15% 20%, rgb(255 255 255 / .38), transparent 60%), radial-gradient(50% 80% at 85% 90%, rgb(0 0 0 / .3), transparent 60%), radial-gradient(40% 70% at 65% 10%, rgb(255 255 255 / .22), transparent 60%)" }} />;
  if (kind === "aurora") return <span aria-hidden className="absolute inset-0 overflow-hidden"><i className="banner-glow absolute -start-[10%] top-[-60%] h-[180%] w-1/2 rounded-full bg-white/25 blur-3xl" /><i className="banner-glow absolute -end-[5%] top-[10%] h-[160%] w-2/5 rounded-full bg-black/20 blur-3xl" style={{ animationDelay: "-7s" }} /></span>;
  return null;
}

/** The banner of a profile: the person's own picture, otherwise the chosen background in their colours. */
export function Banner({ look, photo, className, children }: { look: { theme: string; banner: string }; photo: string | null; className?: string; children?: ReactNode }) {
  const t = themeOf(look.theme);
  return (
    <div className={cx("relative overflow-hidden", className)} style={{ background: `linear-gradient(100deg, ${t.a}, color-mix(in oklab, ${t.a} 55%, ${t.b}))` }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {photo ? <img src={pictureUrl(photo)} alt="" loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover" /> : <Pattern kind={look.banner} />}
      {children}
    </div>
  );
}
