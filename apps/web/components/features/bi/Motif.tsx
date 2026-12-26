import type { CSSProperties, ReactNode } from "react";
/** The moving picture in the header. Each page has its own, drawn from what the page is about. */
const g = "var(--glow)", h = "var(--glow2)"; const late = (s: number): CSSProperties => ({ animationDelay: `${-s}s` });
const PICTURES: Record<string, ReactNode> = {
  // Orbits: everything around one centre
  overview: <><circle cx="200" cy="120" r="14" fill={g} />{[46, 78, 110].map((r, i) => <g key={r} className={i % 2 ? "bi-spin slow" : "bi-spin"} style={{ transformOrigin: "200px 120px" }}><circle cx="200" cy="120" r={r} fill="none" stroke="#fff" strokeOpacity="0.16" /><circle cx={200 + r} cy="120" r={7 - i} fill={i % 2 ? h : g} /><circle cx={200 - r * 0.6} cy={120 - r * 0.8} r={4} fill="#fff" fillOpacity="0.7" /></g>)}</>,
  // Rising columns: volume
  bids: <>{[60, 96, 74, 128, 104, 160, 138, 190].map((v, i) => <rect key={i} className="bi-rise" style={late(i * 0.6)} x={60 + i * 38} y={240 - v} width="24" height={v} rx="6" fill={i % 2 ? h : g} fillOpacity={0.25 + i * 0.08} />)}</>,
  // Two sides of one line: won and lost
  outcomes: <><path d="M40,120 H360" stroke="#fff" strokeOpacity="0.25" />{Array.from({ length: 12 }, (_, i) => { const up = i % 3 !== 1, v = 26 + ((i * 37) % 62); return <rect key={i} className="bi-pulse" style={late(i * 0.45)} x={52 + i * 26} y={up ? 118 - v : 122} width="14" height={v} rx="5" fill={up ? g : h} />; })}</>,
  // A network of partners
  vendors: <>{([[200, 120, 90, 60], [200, 120, 320, 70], [200, 120, 120, 190], [200, 120, 300, 180], [320, 70, 370, 130], [90, 60, 50, 130]] as const).map(([a, b, c, d], i) => <line key={i} x1={a} y1={b} x2={c} y2={d} stroke="#fff" strokeOpacity="0.25" strokeDasharray="4 5" />)}{([[90, 60, 13], [320, 70, 16], [120, 190, 11], [300, 180, 13], [370, 130, 8], [50, 130, 8]] as const).map(([x, y, r], i) => <circle key={i} className="bi-pulse" style={late(i * 0.7)} cx={x} cy={y} r={r} fill={i % 2 ? h : g} />)}<circle cx="200" cy="120" r="24" fill="none" stroke={g} strokeWidth="3" /><circle cx="200" cy="120" r="12" fill="#fff" /></>,
  // Layers of cost under a price
  costing: <>{[0, 1, 2, 3, 4].map((i) => <ellipse key={i} className="bi-pulse" style={late(i * 0.5)} cx="140" cy={196 - i * 24} rx="66" ry="17" fill={g} fillOpacity={0.22 + i * 0.13} stroke="#fff" strokeOpacity="0.25" />)}{[0, 1, 2, 3, 4, 5, 6].map((i) => <ellipse key={i} className="bi-pulse" style={late(i * 0.4)} cx="290" cy={196 - i * 24} rx="66" ry="17" fill={h} fillOpacity={0.18 + i * 0.1} stroke="#fff" strokeOpacity="0.25" />)}</>,
  // A stream that keeps moving
  revenue: <>{[0, 1, 2].map((i) => <path key={i} className="bi-drift" style={{ animationDuration: `${13 + i * 6}s` }} d={`M-20,${120 + i * 26} ${Array.from({ length: 8 }, (_, n) => `q50,${n % 2 ? 40 - i * 8 : -40 + i * 8} 100,0`).join(" ")} V260 H-20 Z`} fill={i % 2 ? h : g} fillOpacity={0.22 + i * 0.08} />)}</>,
  // Bars of a plan
  projects: <>{([[40, 130], [100, 170], [80, 90], [190, 150], [230, 120], [150, 210]] as const).map(([x, w], i) => <g key={i}><rect x={30} y={36 + i * 32} width="340" height="14" rx="7" fill="#fff" fillOpacity="0.07" /><rect className="bi-pulse" style={late(i * 0.6)} x={x} y={36 + i * 32} width={Math.min(w, 370 - x)} height="14" rx="7" fill={i % 2 ? h : g} /></g>)}<path d="M236,20 V232" stroke="#fff" strokeOpacity="0.5" strokeDasharray="3 5" /></>,
  // A clock face with a moving hand
  tat: <>{Array.from({ length: 48 }, (_, i) => { const a = (i / 48) * 2 * Math.PI, r = i % 4 ? 96 : 88; const p = (n: number) => Math.round(n * 100) / 100; return <line key={i} x1={p(210 + r * Math.cos(a))} y1={p(120 + r * Math.sin(a))} x2={p(210 + 106 * Math.cos(a))} y2={p(120 + 106 * Math.sin(a))} stroke={i < 30 ? g : "#fff"} strokeOpacity={i < 30 ? 1 : 0.25} strokeWidth="3" strokeLinecap="round" />; })}<g className="bi-spin" style={{ transformOrigin: "210px 120px" }}><path d="M210,120 V44" stroke="#fff" strokeWidth="4" strokeLinecap="round" /></g><path d="M210,120 L250,142" stroke={h} strokeWidth="6" strokeLinecap="round" /><circle cx="210" cy="120" r="8" fill="#fff" /></>,
  // People side by side
  people: <>{[0, 1, 2, 3, 4].map((i) => { const x = 70 + i * 66, t = 92 - (i === 2 ? 34 : i % 2 ? 16 : 0); return <g key={i} className="bi-pulse" style={late(i * 0.8)}><circle cx={x} cy={t} r="17" fill={i % 2 ? h : g} /><path d={`M${x - 28},240 V${t + 58} a28,28 0 0 1 56,0 V240 Z`} fill={i % 2 ? h : g} fillOpacity="0.45" /></g>; })}</>,
  // Circles that share ground
  clients: <>{([[140, 130, 82], [230, 96, 62], [290, 160, 52], [205, 190, 38]] as const).map(([x, y, r], i) => <circle key={i} className="bi-pulse" style={late(i)} cx={x} cy={y} r={r} fill={i % 2 ? h : g} fillOpacity="0.3" stroke="#fff" strokeOpacity="0.35" />)}</>,
  // Sheets of a report
  reports: <>{[0, 1, 2].map((i) => <g key={i} transform={`translate(${110 + i * 54} ${30 + i * 18}) rotate(${-6 + i * 6})`}><rect width="120" height="156" rx="12" fill={i === 2 ? "#fff" : g} fillOpacity={i === 2 ? 0.92 : 0.25} />{i === 2 && [0, 1, 2, 3].map((n) => <rect key={n} className="bi-rise" style={late(n * 0.7)} x={18 + n * 24} y={128 - [40, 66, 52, 88][n]} width="14" height={[40, 66, 52, 88][n]} rx="4" fill={n % 2 ? "#4f46e5" : "#64748b"} />)}</g>)}</>,
};
export const Motif = ({ page }: { page: string }) => <svg aria-hidden viewBox="0 0 400 240" preserveAspectRatio="xMaxYMid slice" className="pointer-events-none absolute inset-y-0 end-0 -z-10 h-full w-full max-w-lg opacity-30 [mask-image:linear-gradient(to_right,transparent,#000_70%)] lg:opacity-60">{PICTURES[page]}</svg>;
