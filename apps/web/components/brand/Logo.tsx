"use client";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";

export function Logo({ dark, animated, className, height = 34 }: { dark?: boolean; animated?: boolean; className?: string; height?: number }) {
  const src = `/brand/sampbidx-logo-${dark ? "dark" : "light"}${animated ? "-animated" : ""}.svg`;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="SampBidx" height={height} style={{ height, width: "auto" }} className={className} />;
}

export function Mark({ size = 32, animated, className }: { size?: number; animated?: boolean; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/brand/sampbidx-icon${animated ? "-animated" : ""}.svg`} alt="" aria-hidden width={size} height={size} className={className} />;
}

/** Short animated logo introduction, once per browser session, skipped with reduced motion. */
export function LogoIntro({ dark = true }: { dark?: boolean }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (sessionStorage.getItem("sbx-intro") || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setShow(true);
    // Remembered only once it has ended, so an effect that starts twice can never leave it standing over the page.
    const t = setTimeout(() => { sessionStorage.setItem("sbx-intro", "1"); setShow(false); }, 1500);
    return () => clearTimeout(t);
  }, []);
  return (
    <AnimatePresence>
      {show && (
        <motion.div className="fixed inset-0 z-[100] grid place-items-center" style={{ background: dark ? "#070b16" : "#fff" }} exit={{ opacity: 0, transition: { duration: 0.45 } }} onClick={() => setShow(false)}>
          <motion.div initial={{ scale: 0.7, opacity: 0, filter: "blur(10px)" }} animate={{ scale: 1, opacity: 1, filter: "blur(0px)" }} transition={{ type: "spring", stiffness: 120, damping: 16 }} className="flex flex-col items-center gap-6">
            <div className="relative">
              <motion.div className="absolute -inset-16 rounded-full" style={{ background: "radial-gradient(circle, rgba(249,115,22,0.35), transparent 65%)" }} animate={{ scale: [0.8, 1.1, 1], opacity: [0, 1, 0.7] }} transition={{ duration: 1.2 }} />
              <Logo dark={dark} animated height={72} className="relative" />
            </div>
            <motion.div className="h-1 w-48 overflow-hidden rounded-full" style={{ background: dark ? "rgba(255,255,255,0.1)" : "rgba(15,23,42,0.08)" }}>
              <motion.div className="h-full rounded-full" style={{ background: "linear-gradient(90deg,#fbbf24,#f97316,#e11d48)" }} initial={{ width: "0%" }} animate={{ width: "100%" }} transition={{ duration: 1.2, ease: "easeInOut" }} />
            </motion.div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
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
