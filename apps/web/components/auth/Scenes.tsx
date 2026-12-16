"use client";
import { CalendarDays, CheckCircle2, Layers3, Send, ShieldCheck, Sparkles, Target, Users } from "lucide-react";

export type AuthVariant = "console" | "super" | "manager" | "executive";

/** Decorative scenes. No numbers or business data: they illustrate the workspace, they do not report anything. */
export function Scene({ variant }: { variant: AuthVariant }) {
  if (variant === "console") return <ConsoleScene />;
  if (variant === "super") return <SuperScene />;
  if (variant === "manager") return <ManagerScene />;
  return <ExecScene />;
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
  if (variant === "super") {
    const towers = [{ x: 30, h: 110, d: 0 }, { x: 100, h: 170, d: -1.2 }, { x: 170, h: 140, d: -2.4 }, { x: 240, h: 200, d: -0.6 }];
    return (
      <div aria-hidden>
        <div className="hero-kpis">
          <div className="kpi"><Kpi icon={<Layers3 className="size-4" />} title="Feature distribution" /></div>
          <div className="kpi" style={{ animationDelay: "-3s" }}><Kpi icon={<Users className="size-4" />} title="Team capacity" /></div>
        </div>
        <div className="hero-bars">{towers.map((t, i) => <div key={i} className="bar3d" style={{ ["--h" as string]: `${t.h}px`, animationDelay: `${t.d}s` }} />)}</div>
      </div>
    );
  }
  if (variant === "manager") {
    const lanes = ["Received", "Pricing", "Approved"];
    return (
      <div className="hero-board" aria-hidden>
        <div className="lanes">
          {lanes.map((l, i) => (
            <div key={l} className="lane">
              <div className="lane-h"><span>{l}</span><span style={{ color: "var(--accent)" }}>●</span></div>
              {i === 0 && <div className="mover" />}
              {Array.from({ length: 3 }).map((_, k) => <div key={k} className="mcard" style={{ opacity: 1 - k * 0.2, borderLeftColor: k % 2 ? "var(--accent-3)" : "var(--accent)" }} />)}
            </div>
          ))}
        </div>
      </div>
    );
  }
  return null;
}

function SuperScene() {
  return (
    <div className="scene scene-super" aria-hidden>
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

function ManagerScene() {
  return (
    <div className="scene scene-manager" aria-hidden>
      <div className="flow" />
      <svg className="gauge" viewBox="0 0 180 180">
        <circle cx="90" cy="90" r="70" stroke="var(--border)" />
        <circle className="arc" cx="90" cy="90" r="70" transform="rotate(-90 90 90)" />
      </svg>
    </div>
  );
}

function ExecScene() {
  const tasks = ["Review today's RFQs", "Build the quotation", "Send for approval"];
  return (
    <div className="scene scene-exec" aria-hidden>
      <div className="clay c1" /><div className="clay c2" /><div className="clay c3" /><div className="cube" />
      <Send className="plane" />
      <div className="cal">
        <div className="px-3 py-2 text-xs font-extrabold uppercase tracking-wider text-white" style={{ background: "linear-gradient(135deg, var(--accent), var(--accent-2))" }}><CalendarDays className="me-1 inline size-3.5" />Today</div>
        <div className="grid grid-cols-7 gap-1 p-3">{Array.from({ length: 21 }).map((_, i) => <span key={i} className="aspect-square rounded-md" style={{ background: i === 9 ? "var(--accent)" : "var(--surface-2)" }} />)}</div>
      </div>
      <ul className="todo">
        <li style={{ fontWeight: 800 }}><Sparkles className="size-4" style={{ color: "var(--accent)" }} />My day</li>
        {tasks.map((t, i) => (
          <li key={t}><span className="box"><i style={{ animationDelay: `${i * 1.6}s` }} /></span><span className="txt" style={{ ["--d" as string]: i }}><span>{t}</span></span></li>
        ))}
      </ul>
    </div>
  );
}

export const VARIANT_COPY: Record<AuthVariant, { badge: string; title: string; lead: string; points: { icon: React.ReactNode; text: string }[] }> = {
  console: { badge: "Console Admin", title: "Platform command bridge", lead: "Clients, plans, features and security for the whole SampBidX platform.", points: [{ icon: <ShieldCheck className="size-4" />, text: "Restricted sign-in, short sessions" }, { icon: <Layers3 className="size-4" />, text: "Every client's plan and feature limits" }] },
  super: { badge: "Super Workspace", title: "Your organisation's control room", lead: "Workspaces, people, feature distribution and the full bid pipeline in one bright view.", points: [{ icon: <Users className="size-4" />, text: "Shape teams and capacity" }, { icon: <Layers3 className="size-4" />, text: "Decide who sees what" }] },
  manager: { badge: "Bid Manager", title: "Run the bid operation", lead: "Allocate RFQs, review pricing and keep every deadline in sight.", points: [{ icon: <Target className="size-4" />, text: "Clear lanes from RFQ to approval" }, { icon: <Users className="size-4" />, text: "Your team's work at a glance" }] },
  executive: { badge: "Bid Executive", title: "Make today productive", lead: "Your tasks, deadlines and quick quotation building, nothing in the way.", points: [{ icon: <CheckCircle2 className="size-4" />, text: "Today's tasks first" }, { icon: <Send className="size-4" />, text: "Quotations out faster" }] },
};
