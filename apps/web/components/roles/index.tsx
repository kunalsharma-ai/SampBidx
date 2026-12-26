"use client";
import { useRef, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import Link from "next/link";
import { useReducedMotion } from "motion/react";
import type { PropName } from "@/lib/sections";
import type { Level } from "@/lib/types";
import { cx } from "@/lib/format";

export const ROLE_NAME: Record<Level, string> = { console: "Console Admin", super: "Super Admin", admin: "Bid Manager", member: "Bid Executive" };

/* The pictures are ready-made files with a fixed size: no 3D library is loaded and the page does not jump when they arrive. */
/* eslint-disable @next/next/no-img-element */

/** A small 3D picture of a section. Decoration only, so screen readers skip it. */
export function Prop({ name, size = 72, className, fluid }: { name: PropName; size?: number; className?: string; /** The class sets the size, for pictures that shrink on a phone */ fluid?: boolean }) {
  return <img src={`/art/prop-${name}.webp`} alt="" aria-hidden width={size} height={size} loading="lazy" decoding="async" draggable={false} className={cx("pointer-events-none shrink-0 select-none object-contain", className)} style={fluid ? undefined : { width: size, height: size }} />;
}

/** The large 3D scene of a role. It floats slowly and leans towards the pointer. */
export function RoleScene({ role, className, still }: { role: Level; className?: string; still?: boolean }) {
  const box = useRef<HTMLDivElement>(null); const calm = useReducedMotion() || still;
  const lean = (e: PointerEvent) => {
    if (calm || e.pointerType !== "mouse" || !box.current) return; const r = box.current.getBoundingClientRect();
    box.current.style.transform = `perspective(900px) rotateY(${((e.clientX - r.left) / r.width - 0.5) * 9}deg) rotateX(${(0.5 - (e.clientY - r.top) / r.height) * 7}deg)`;
  };
  return (
    <div className={className} aria-hidden onPointerMove={lean} onPointerLeave={() => { if (box.current) box.current.style.transform = ""; }}>
      <div ref={box} className="scene-tilt"><img src={`/art/hero-${role}.webp`} alt="" width={1120} height={900} decoding="async" fetchPriority="high" draggable={false} className="scene-pic select-none" /></div>
    </div>
  );
}

export const tone = (c1: string, c2: string) => ({ ["--s1" as string]: c1, ["--s2" as string]: c2 }) as CSSProperties;

/** The coloured head of a dashboard. A theme of the organisation or a running event takes it over (stage-wear). */
export function Stage({ role, children, className, ...rest }: { role: Level; children: ReactNode; className?: string } & Record<`data-${string}`, string | undefined>) {
  return <section className={cx("role-stage", `stage-${role}`, role !== "console" && "stage-wear", className)} {...rest}>{children}</section>;
}
export function StageLink({ href, main, icon, children }: { href: string; main?: boolean; icon?: ReactNode; children: ReactNode }) {
  return <Link href={href} className={cx("stage-btn", main ? "main" : "line")}>{icon}{children}</Link>;
}
