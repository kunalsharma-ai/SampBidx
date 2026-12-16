"use client";
import { ReactNode } from "react";
import { motion } from "motion/react";
import { Logo, LogoIntro } from "@/components/brand/Logo";

/** Cinematic sign-in backdrop with floating brand tiles. */
export function AuthFrame({ children, side, variant = "workspace" }: { children: ReactNode; side?: ReactNode; variant?: "console" | "workspace" }) {
  const tiles = [
    { c: "#fbbf24", x: "8%", y: "18%", s: 90, d: 0 }, { c: "#f97316", x: "18%", y: "62%", s: 130, d: 1.2 },
    { c: "#e11d48", x: "78%", y: "12%", s: 110, d: 0.6 }, { c: "#22d3ee", x: "86%", y: "70%", s: 70, d: 1.8 }, { c: "#a78bfa", x: "50%", y: "88%", s: 60, d: 2.4 },
  ];
  return (
    <div className="ws ws-auth relative min-h-screen overflow-hidden" style={{ background: variant === "console" ? "radial-gradient(1000px 600px at 80% -10%, rgba(249,115,22,.25), transparent 60%), radial-gradient(900px 600px at 0% 100%, rgba(34,211,238,.16), transparent 60%), #070b16" : "radial-gradient(900px 600px at 10% -10%, rgba(225,29,72,.28), transparent 60%), radial-gradient(900px 600px at 100% 100%, rgba(251,191,36,.18), transparent 60%), #0b1020" }}>
      <LogoIntro dark />
      <div className="console-grid pointer-events-none absolute inset-0" />
      {tiles.map((t, i) => (
        <motion.div key={i} className="pointer-events-none absolute rounded-[28%]" style={{ left: t.x, top: t.y, width: t.s, height: t.s, background: `linear-gradient(135deg, ${t.c}, transparent)`, filter: "blur(1px)", opacity: 0.35 }}
          animate={{ y: [0, -18, 0], rotate: [0, 12, 0] }} transition={{ duration: 9 + i, repeat: Infinity, ease: "easeInOut", delay: t.d }} />
      ))}
      <div className="relative z-10 mx-auto grid min-h-screen max-w-6xl items-center gap-10 px-6 py-10 lg:grid-cols-[1.1fr_1fr]">
        <motion.div initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.6 }} className="hidden lg:block">
          <Logo dark animated height={58} />
          <div className="mt-10">{side}</div>
        </motion.div>
        <motion.div initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", stiffness: 120, damping: 18 }} className="card neon-edge mx-auto w-full max-w-md p-8">
          <div className="mb-6 lg:hidden"><Logo dark animated height={40} /></div>
          {children}
        </motion.div>
      </div>
    </div>
  );
}
