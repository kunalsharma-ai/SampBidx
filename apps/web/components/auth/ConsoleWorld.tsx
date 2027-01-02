import type { CSSProperties, ReactNode } from "react";
import { Building2, Gauge, Layers3, ScrollText, ShieldCheck } from "lucide-react";
import { Cube, Dots } from "./Shapes";

/** The Console's own world: a digital command center. Illustration only; it never shows figures or states of the platform. */
const NODES: [number, number][] = [[60, 90], [210, 40], [330, 150], [150, 210], [470, 70], [600, 190], [420, 270], [260, 330], [90, 380], [560, 380], [740, 90], [860, 220], [720, 320], [980, 60], [1120, 170], [1010, 310], [1260, 80], [1360, 240], [1210, 350], [880, 420], [1400, 400], [390, 440]];
const LINKS: [number, number][] = [[0, 1], [1, 2], [0, 3], [3, 2], [2, 4], [4, 5], [2, 6], [6, 7], [7, 3], [7, 8], [6, 9], [5, 9], [5, 10], [10, 11], [11, 12], [12, 9], [10, 13], [13, 14], [14, 15], [15, 11], [14, 16], [16, 17], [17, 18], [18, 15], [19, 12], [19, 15], [17, 20], [21, 7], [21, 9]];
const TRIPS = [[0, 1, 2, 4, 5], [16, 14, 15, 11, 10], [8, 7, 6, 9, 12], [20, 17, 18, 15, 19]];

export function ConsoleBackdrop() {
  return (
    <div className="cc-back" aria-hidden>
      <div className="cc-flow mv" /><div className="cc-flow two mv" />
      <div className="cc-floor" />
      <svg className="cc-net" viewBox="0 0 1440 480" preserveAspectRatio="xMidYMid slice">
        {LINKS.map(([a, b], i) => <line key={i} x1={NODES[a][0]} y1={NODES[a][1]} x2={NODES[b][0]} y2={NODES[b][1]} />)}
        {NODES.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={i % 4 ? 2.4 : 4} />)}
        {TRIPS.map((t, i) => <circle key={`t${i}`} className="trip mv" r="3.4" style={{ offsetPath: `path("M${t.map((n) => NODES[n].join(" ")).join(" L")}")`, animationDelay: `${-i * 2.6}s`, animationDuration: `${9 + i * 1.5}s` } as CSSProperties} />)}
      </svg>
      <Dots n={18} />
    </div>
  );
}

const TAGS: [ReactNode, string][] = [[<Building2 key="b" />, "Organisations"], [<Layers3 key="l" />, "Plans and trials"], [<ShieldCheck key="s" />, "Access"], [<ScrollText key="a" />, "Audit trail"]];

/** Rings around the middle. The satellites run along the drawn ellipse, so they stay round from every side. */
const RINGS: [number, number, number, number][] = [[188, 58, -14, 13], [168, 74, 34, 17], [196, 40, 62, 21]];
function Orbits() {
  return <svg className="cc-orbits" viewBox="0 0 400 400">{RINGS.map(([rx, ry, turn, s], i) => <g key={i} transform={`translate(200 190) rotate(${turn})`}><ellipse rx={rx} ry={ry} /><circle className="mv" r="6.5" style={{ offsetPath: `path("M${-rx} 0 A${rx} ${ry} 0 1 1 ${rx} 0 A${rx} ${ry} 0 1 1 ${-rx} 0")`, animationDuration: `${s}s`, animationDelay: `${-i * 5}s` } as CSSProperties} /></g>)}</svg>;
}

function Core() {
  return (
    <div className="cc-core">
      <div className="disc d1" /><div className="disc d2" /><div className="disc d3 mv" />
      <div className="beam mv" />
      <div className="stage"><div className="turn mv"><Cube size={132} className="glass" /><Cube size={62} className="solid" /></div></div>
      <Orbits />
    </div>
  );
}
function Globe() {
  return (
    <div className="cc-globe">
      <div className="stage"><div className="turn mv">{[0, 30, 60, 90, 120, 150].map((r) => <div key={r} className="mer" style={{ transform: `rotateY(${r}deg)` }} />)}
        {[16, 33, 50, 67, 84].map((p) => { const d = Math.sin((p / 100) * Math.PI) * 100; return <div key={p} className="lat" style={{ top: `${p}%`, width: `${d}%`, height: `${d}%`, marginTop: `-${d / 2}%`, marginLeft: `-${d / 2}%` }} />; })}</div></div>
      <div className="heart" />
      <svg viewBox="0 0 300 300"><path d="M52 190 C 90 70, 200 60, 246 130" /><path d="M80 90 C 150 30, 230 90, 230 210" /><path d="M60 150 C 120 210, 190 230, 250 180" />{[[52, 190], [246, 130], [80, 90], [230, 210], [60, 150], [250, 180]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="4.5" />)}</svg>
      <Orbits />
    </div>
  );
}
function Layers() {
  const icons = [<Building2 key="0" />, <Layers3 key="1" />, <ShieldCheck key="2" />, <Gauge key="3" />];
  return <div className="cc-layers"><div className="iso">{icons.map((ic, i) => <div key={i} className="plate mv" style={{ "--i": i, animationDelay: `${-i * 0.9}s` } as CSSProperties}><span>{ic}</span><b /><b /><b /></div>)}</div></div>;
}

export function ConsoleArt({ art }: { art: string }) {
  if (art === "tiles") return <ul className="cc-list">{TAGS.map(([icon, t]) => <li key={t}><span>{icon}</span>{t}</li>)}</ul>;
  return (
    <div className="cc-art" aria-hidden>
      <div className="cc-stage par" data-depth="1">{art === "globe" ? <Globe /> : art === "layers" ? <Layers /> : <Core />}</div>
      {TAGS.map(([icon, t], i) => <div key={t} className={`cc-tag par t${i}`} data-depth="2"><span>{icon}</span><em>{t}</em></div>)}
    </div>
  );
}
