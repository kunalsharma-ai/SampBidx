"use client";
import type { ReactNode } from "react";
import { Activity, BarChart3, Boxes, Building2, CalendarClock, Check, ClipboardList, DatabaseBackup, FileText, HardDrive, Handshake, Inbox, Layers, ReceiptText, Send, ShieldCheck, Stamp, Truck, UserRound, Users, type LucideIcon } from "lucide-react";
import { Prop } from "@/components/roles";
import type { PropName } from "@/lib/sections";

/* The steps of the story, drawn with the shapes of the application. They hold no names, no figures and no records:
   grey lines stand for text, so nothing here can be mistaken for somebody's data. */

const Line = ({ w, at, tone }: { w: number; at?: number; tone?: 1 | 2 | 3 }) => <i className="wx-line wx-grow" data-tone={tone} style={{ width: `${w}%`, animationDelay: at === undefined ? undefined : `${at}s` }} />;
const late = (s: number) => ({ animationDelay: `${s}s` });

function Request() {
  return (
    <div className="wx-req">
      <div className="wx-letter wx-drop"><span className="wx-dot" /><Line w={62} at={0.16} tone={1} /><Line w={88} at={0.22} /><Line w={74} at={0.28} /><Line w={48} at={0.34} /></div>
      <div className="wx-tray"><Inbox /><span className="wx-ping" /></div>
    </div>
  );
}
function Board() {
  return (
    <div className="wx-board">
      {[[70, 52], [58], [66, 44]].map((cards, c) => (
        <div key={c} className="wx-lane"><b data-tone={c + 1} />
          {cards.map((w, i) => <div key={i} className="wx-card wx-pop" style={late(0.04 * (c * 2 + i))}><Line w={w} /><Line w={w - 24} /></div>)}
          {c === 0 && <div className="wx-card wx-mover"><Line w={78} tone={1} /><Line w={50} /></div>}
        </div>
      ))}
    </div>
  );
}
function Partners() {
  const at: [number, number, LucideIcon, number][] = [[14, 22, Building2, 1], [86, 22, Truck, 2], [14, 78, Users, 3], [86, 78, Handshake, 1]];
  return (
    <div className="wx-net">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>{at.map(([x, y], i) => <path key={i} pathLength={1} className="wx-draw" style={late(0.05 + i * 0.06)} d={`M50 50C${50 + (x - 50) * 0.35} ${50}, ${50 + (x - 50) * 0.6} ${y}, ${x} ${y}`} />)}</svg>
      <span className="wx-node wx-core" style={{ left: "50%", top: "50%" }}><FileText /></span>
      {at.map(([x, y, Icon, t], i) => <span key={i} className="wx-node wx-pop" data-tone={t} style={{ left: `${x}%`, top: `${y}%`, ...late(0.14 + i * 0.07) }}><Icon /></span>)}
    </div>
  );
}
function Quotation() {
  return (
    <div className="wx-sheet">
      <div className="wx-sheet-head"><span className="wx-dot" /><Line w={44} tone={1} /></div>
      {[64, 50, 72, 40].map((w, i) => <div key={i} className="wx-row"><Line w={w} at={0.05 + i * 0.07} /><i className="wx-line wx-grow" data-tone={2} style={{ width: "16%", ...late(0.12 + i * 0.07) }} /></div>)}
      <div className="wx-total wx-grow" style={late(0.38)} />
    </div>
  );
}
function Approval() {
  return (
    <div className="wx-appr">
      <div className="wx-steps"><i className="wx-link wx-grow" style={late(0.08)} />{[0, 1, 2].map((i) => <span key={i} className="wx-person"><UserRound /><em className="wx-pop" style={late(0.12 + i * 0.12)}><Check strokeWidth={3.4} /></em></span>)}</div>
      <div className="wx-paper"><Line w={82} at={0.05} /><Line w={64} at={0.1} /><Line w={72} at={0.15} /><span className="wx-stamp"><Stamp /></span></div>
    </div>
  );
}
function FollowUp() {
  return (
    <div className="wx-follow">
      <div className="wx-flight"><svg viewBox="0 0 200 70" aria-hidden><path className="wx-draw" pathLength={1} d="M8 60C50 58 70 10 112 14S168 34 192 8" /></svg><span className="wx-plane"><Send /></span></div>
      <div className="wx-days">{[0, 1, 2, 3, 4].map((i) => <span key={i} className="wx-pop" data-on={i % 2 === 0 || undefined} style={late(0.12 + i * 0.06)}>{i % 2 === 0 ? <Check strokeWidth={3.2} /> : null}</span>)}<CalendarClock /></div>
    </div>
  );
}
function Analytics() {
  return (
    <div className="wx-ana">
      <div className="wx-bars">{[38, 56, 47, 70, 62, 88].map((h, i) => <i key={i} className="wx-rise" data-tone={(i % 3) + 1} style={{ height: `${h}%`, ...late(0.04 + i * 0.05) }} />)}</div>
      <div className="wx-side"><svg viewBox="0 0 60 60" aria-hidden><circle cx="30" cy="30" r="23" /><circle className="wx-draw" pathLength={1} cx="30" cy="30" r="23" style={late(0.1)} /></svg><Line w={80} at={0.2} tone={1} /><Line w={56} at={0.26} /></div>
    </div>
  );
}
function Organisations() { return <div className="wx-orgs">{Array.from({ length: 8 }, (_, i) => <span key={i} className="wx-pop" data-tone={(i % 3) + 1} style={late(0.03 + i * 0.045)}><Building2 /></span>)}</div>; }
function Plans() { return <div className="wx-plans">{[72, 54, 66, 48].map((w, i) => <div key={i} className="wx-row"><Line w={w} at={0.04 + i * 0.05} /><span className="wx-switch" style={late(0.14 + i * 0.08)}><i style={late(0.14 + i * 0.08)} /></span></div>)}</div>; }
function Security() { return <div className="wx-sec"><span className="wx-shield wx-pop"><ShieldCheck strokeWidth={1.6} /></span><div>{[70, 86, 58].map((w, i) => <div key={i} className="wx-row"><em className="wx-pop" style={late(0.12 + i * 0.09)}><Check strokeWidth={3.4} /></em><Line w={w} at={0.1 + i * 0.09} /></div>)}</div></div>; }
function Platform() { return <div className="wx-plat"><svg viewBox="0 0 200 60" preserveAspectRatio="none" aria-hidden><path className="wx-draw" pathLength={1} d="M0 34H42L52 14L66 50L78 26L86 34H118L128 8L142 54L152 34H200" /></svg><div>{[HardDrive, DatabaseBackup, Activity].map((I, i) => <span key={i} className="wx-pop" data-tone={i + 1} style={late(0.14 + i * 0.08)}><I /></span>)}</div></div>; }

/** Picture, icon for the progress line and 3D object of every step. */
export const SCENES: Record<string, { icon: LucideIcon; prop: PropName; draw: () => ReactNode }> = {
  rfq: { icon: Inbox, prop: "mail", draw: Request }, bids: { icon: ClipboardList, prop: "bids", draw: Board }, partners: { icon: Handshake, prop: "clients", draw: Partners },
  quotation: { icon: ReceiptText, prop: "plans", draw: Quotation }, approval: { icon: Stamp, prop: "security", draw: Approval }, followup: { icon: Send, prop: "time", draw: FollowUp }, analytics: { icon: BarChart3, prop: "analytics", draw: Analytics },
  c_clients: { icon: Building2, prop: "clients", draw: Organisations }, c_plans: { icon: Layers, prop: "settings", draw: Plans }, c_access: { icon: ShieldCheck, prop: "security", draw: Security }, c_health: { icon: Boxes, prop: "database", draw: Platform },
};

export function Panel({ step, state, objects }: { step: string; state: "next" | "on" | "done"; objects: boolean }) {
  const s = SCENES[step]; if (!s) return null; const Draw = s.draw, Icon = s.icon;
  return (
    <div className="wx-panel-in" data-s={state}>
      <div className="wx-bar"><Icon /><i /><i /><i /></div>
      <div className="wx-body" data-objects={objects || undefined}><div className="wx-draw-area"><Draw /></div>{objects && <Prop name={s.prop} fluid className="wx-object" />}</div>
    </div>
  );
}
