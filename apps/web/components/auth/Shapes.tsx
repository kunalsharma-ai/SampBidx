import type { CSSProperties } from "react";
import { cx } from "@/lib/format";

/** A cube of six faces, drawn with CSS only. */
export function Cube({ size, className, style }: { size: number; className?: string; style?: CSSProperties }) {
  return <div className={cx("cube", className)} style={{ "--s": `${size}px`, ...style } as CSSProperties}>{["f", "k", "l", "r", "t", "b"].map((s) => <i key={s} className={s} />)}</div>;
}

/** Slow points of light. The places are fixed, so the server and the browser draw the same picture. */
export function Dots({ n }: { n: number }) {
  return <div className="dots">{Array.from({ length: n }, (_, i) => <i key={i} className="mv" style={{ left: `${(i * 37 + 11) % 100}%`, top: `${(i * 53 + 7) % 96}%`, animationDelay: `${-(i * 1.7) % 14}s`, animationDuration: `${11 + (i % 5) * 2}s`, "--z": 0.6 + ((i * 7) % 10) / 10 } as CSSProperties} />)}</div>;
}
