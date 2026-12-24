"use client";
import { Layers3, ShieldCheck, Users } from "lucide-react";

export type AuthVariant = "console" | "app";

/** Decorative scenes. No numbers or business data: they illustrate the product, they do not report anything. */
export function Scene({ variant }: { variant: AuthVariant }) {
  return variant === "console" ? <ConsoleScene /> : <AppScene />;
}

function ConsoleScene() {
  const words = ["Client organisations", "Plans and pricing", "Feature library", "Capacity limits", "Integrations", "Audit trail", "Backups", "Sign-in policy", "SampGuard identity", "Support inbox"];
  return (
    <div className="scene scene-console" aria-hidden>
      <div className="grid-floor" />
      <div className="scan" />
      <div className="ticker"><div>{[...words, ...words].map((w, i) => <div key={i}>{`> ${w}`}</div>)}</div></div>
    </div>
  );
}

/** In-flow illustrations shown beside the form on large screens. */
export function HeroArt({ variant }: { variant: AuthVariant }) {
  if (variant === "console") {
    return (
      <div className="hero-globe" aria-hidden>
        <div className="globe-inner">
          {[0, 30, 60, 90, 120, 150].map((r) => <div key={r} className="ring" style={{ transform: `rotateY(${r}deg)` }} />)}
          {[18, 36, 50, 64, 82].map((p, i) => { const d = Math.sin((p / 100) * Math.PI) * 100; return <div key={i} className="lat" style={{ top: `${p}%`, width: `${d}%`, height: `${d}%`, marginTop: `-${d / 2}%` }} />; })}
        </div>
        <div className="core" />
        <div className="orbit" />
        <div className="orbit o2" />
      </div>
    );
  }
  {
    const towers = [{ x: 30, h: 110, d: 0 }, { x: 100, h: 170, d: -1.2 }, { x: 170, h: 140, d: -2.4 }, { x: 240, h: 200, d: -0.6 }];
    return (
      <div aria-hidden>
        <div className="hero-kpis">
          <div className="kpi"><Kpi icon={<Layers3 className="size-4" />} title="RFQs and quotations" /></div>
          <div className="kpi" style={{ animationDelay: "-3s" }}><Kpi icon={<Users className="size-4" />} title="Teams and people" /></div>
        </div>
        <div className="hero-bars">{towers.map((t, i) => <div key={i} className="bar3d" style={{ ["--h" as string]: `${t.h}px`, animationDelay: `${t.d}s` }} />)}</div>
      </div>
    );
  }
}

function AppScene() {
  return (
    <div className="scene scene-app" aria-hidden>
      <div className="blob b1" /><div className="blob b2" /><div className="blob b3" />
      <div className="ring3d" style={{ right: "6%", bottom: "8%", width: 160, height: 160 }} />
    </div>
  );
}

function Kpi({ icon, title }: { icon: React.ReactNode; title: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="grid size-9 place-items-center rounded-xl text-white" style={{ background: "linear-gradient(135deg, var(--accent), var(--accent-2))" }}>{icon}</span>
      <div>
        <div className="text-sm font-bold">{title}</div>
        <svg width="120" height="22" viewBox="0 0 120 22"><path d="M2 18 C 20 6, 34 16, 50 10 S 84 2, 118 6" fill="none" stroke="var(--accent-2)" strokeWidth="2.5" strokeLinecap="round" /></svg>
      </div>
    </div>
  );
}

export const VARIANT_COPY: Record<AuthVariant, { badge: string; title: string; lead: string; points: { icon: React.ReactNode; text: string }[] }> = {
  console: { badge: "Console Admin", title: "Platform command bridge", lead: "Clients, plans, features and security for the whole SampBidX platform.", points: [{ icon: <ShieldCheck className="size-4" />, text: "Restricted sign-in, short sessions" }, { icon: <Layers3 className="size-4" />, text: "Every client's plan and feature limits" }] },
  app: { badge: "SampBidX", title: "Your organisation's bidding, in one place", lead: "RFQs, quotations, vendors, approvals and your people. Everyone signs in here and sees what they work on.", points: [{ icon: <Users className="size-4" />, text: "One directory for your whole organisation" }, { icon: <Layers3 className="size-4" />, text: "Everyone gets exactly the access they need" }] },
};
