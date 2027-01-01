"use client";
import { motion } from "motion/react";

export function Logo({ dark, animated, className, height = 34 }: { dark?: boolean; animated?: boolean; className?: string; height?: number }) {
  const src = `/brand/sampbidx-logo-${dark ? "dark" : "light"}${animated ? "-animated" : ""}.svg`;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="SampBidx" width={Math.round((height * 308.5) / 78)} height={height} style={{ height, width: "auto" }} className={className} />;
}

export function Mark({ size = 32, animated, className }: { size?: number; animated?: boolean; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/brand/sampbidx-icon${animated ? "-animated" : ""}.svg`} alt="" aria-hidden width={size} height={size} className={className} />;
}

/** Branded loader used only while data is actually loading. */
export function BrandLoader({ label = "Loading" }: { label?: string }) {
  return (
    <div className="grid min-h-[50vh] place-items-center" role="status" aria-live="polite">
      <div className="flex flex-col items-center gap-3">
        <motion.div animate={{ rotate: [0, 8, -8, 0], scale: [1, 1.06, 1] }} transition={{ repeat: Infinity, duration: 1.6 }}>
          <Mark size={56} animated />
        </motion.div>
        <span className="text-xs font-semibold tracking-widest uppercase muted">{label}</span>
      </div>
    </div>
  );
}
