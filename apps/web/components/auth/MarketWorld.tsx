import type { CSSProperties, ReactNode } from "react";
import { Award, Check, ClipboardList, FileText, Handshake, Send, Stamp, TrendingUp, Users } from "lucide-react";
import { Cube, Dots } from "./Shapes";

/** The world of the organisations: a lively bidding market. The cards carry no names and no figures, so nothing here can be taken for real data. */
export function MarketBackdrop() {
  return (
    <div className="mk-back" aria-hidden>
      <div className="mk-wash" />
      <div className="mk-zone"><div className="hue a mv" /><div className="hue b mv" /><div className="hue c mv" /><div className="mk-grid" />
        <svg className="mk-waves" viewBox="0 0 1440 320" preserveAspectRatio="none"><path className="mv" d="M0 200 C 240 120 480 280 720 200 S 1200 120 1440 200 L1440 320 L0 320 Z" /><path className="mv two" d="M0 240 C 240 180 480 300 720 240 S 1200 180 1440 240 L1440 320 L0 320 Z" /></svg>
        <Dots n={14} />
      </div>
    </div>
  );
}

const Lines = ({ w }: { w: number[] }) => <div className="ln">{w.map((x, i) => <i key={i} style={{ width: `${x}%` }} />)}</div>;
function Card({ icon, title, className, depth, children }: { icon: ReactNode; title: string; className: string; depth: number; children?: ReactNode }) {
  return <div className={`mk-card par ${className}`} data-depth={depth}><div className="in mv"><div className="hd"><span>{icon}</span><em>{title}</em></div>{children}</div></div>;
}

function Board() {
  return (
    <div className="mk-board">
      <svg className="mk-links" viewBox="0 0 560 420" fill="none">
        {["M120 95 C 210 40, 260 150, 330 150", "M330 160 C 260 230, 200 210, 140 290", "M380 190 C 470 200, 470 270, 430 310"].map((d, i) => <g key={d}><path d={d} /><circle className="mv" r="5" style={{ offsetPath: `path("${d}")`, animationDelay: `${-i * 1.6}s` } as CSSProperties} /></g>)}
      </svg>
      <Card className="c1" depth={1} icon={<ClipboardList />} title="RFQ"><Lines w={[90, 70, 82]} /><div className="chips"><b /><b /><b /></div></Card>
      <Card className="c2" depth={2} icon={<FileText />} title="Bid"><div className="rows">{[78, 54, 92, 66].map((w, i) => <div key={i}><i /><u className="mv" style={{ width: `${w}%`, animationDelay: `${i * 0.25}s` }} /></div>)}</div><div className="foot"><Stamp /><Lines w={[60]} /></div></Card>
      <Card className="c3" depth={3} icon={<TrendingUp />} title="Insights"><svg viewBox="0 0 160 70" className="graph">{[18, 30, 24, 42, 36, 56].map((h, i) => <rect key={i} className="mv" x={6 + i * 26} y={68 - h} width="14" height={h} rx="3" style={{ animationDelay: `${i * 0.12}s` }} />)}<path className="mv" pathLength="1" d="M10 48 L38 34 L64 40 L90 20 L116 26 L150 6" /></svg></Card>
      <Card className="c4" depth={2} icon={<Check />} title="Quotation"><Lines w={[84, 62]} /><div className="seal"><Award /></div></Card>
      <Cube size={46} className="tone k1 mv" /><Cube size={30} className="tone k2 mv" /><div className="coin mv"><Handshake /></div>
    </div>
  );
}
function City() {
  const t: [number, number, number][] = [[0, 0, 70], [1, 0, 120], [2, 0, 90], [3, 0, 160], [0, 1, 110], [1, 1, 60], [2, 1, 190], [3, 1, 100], [0, 2, 50], [1, 2, 140], [2, 2, 80], [3, 2, 60]];
  return <div className="mk-city"><div className="iso"><div className="ground" />{t.map(([x, y, h], i) => <div key={i} className={`tower h${i % 4}`} style={{ left: 28 + x * 74, top: 28 + y * 74, "--h": `${h}px`, animationDelay: `${i * 0.07}s` } as CSSProperties}><i className="s1" /><i className="s2" /><i className="top" /></div>)}</div>
    <Card className="c5" depth={2} icon={<TrendingUp />} title="Insights" /><Card className="c6" depth={3} icon={<Users />} title="Your team" /></div>;
}
function Route() {
  const d = "M50 340 C 170 340, 120 210, 230 210 S 330 90, 500 80";
  const stops: [ReactNode, string, string][] = [[<ClipboardList key="1" />, "RFQ", "s1"], [<FileText key="2" />, "Bid", "s2"], [<Send key="3" />, "Quotation", "s3"], [<Award key="4" />, "Won", "s4"]];
  return <div className="mk-route"><svg viewBox="0 0 560 420" fill="none"><path className="road" d={d} /><path className="dash" d={d} /><circle className="mv" r="9" style={{ offsetPath: `path("${d}")` } as CSSProperties} /></svg>
    {stops.map(([icon, t, c], i) => <div key={t} className={`stop par ${c}`} data-depth={i + 1}><span>{icon}</span><em>{t}</em></div>)}<Cube size={44} className="tone k3 mv" /><Cube size={28} className="tone k4 mv" /></div>;
}

export function MarketArt({ art }: { art: string }) {
  if (art === "film") return null; // the picture of the film fills the whole side, see .mk-zone
  return <div className="mk-art" aria-hidden>{art === "city" ? <City /> : art === "route" ? <Route /> : <Board />}</div>;
}
