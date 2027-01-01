import { pdfDesign, underWhite, type DocSection, type DocSpec } from "@sampbidx/core";
import { cx } from "@/lib/format";

/** A business document on the screen, in the design its PDF gets. `pick` makes the sections selectable. */
export function Paper({ spec, company, logo, picked, onPick }: { spec: DocSpec; company: string; logo?: string | null; picked?: number | null; onPick?: (i: number) => void }) {
  const d = pdfDesign(spec.design); const clean = d.shape === "clean"; const from = spec.accent && !clean ? underWhite(spec.accent, 4.6) : d.from; const to = spec.accent && !clean ? `color-mix(in srgb, ${from}, #000 25%)` : d.to; const accent = spec.accent ?? d.accent; const ink = clean ? "#111827" : from; const on = clean ? "#111827" : "#fff";
  const shape = { wave: "ellipse(75% 100% at 40% 0)", arc: "ellipse(85% 100% at 50% 0)", diagonal: "polygon(0 0,100% 0,100% 78%,0 100%)" }[d.shape as string];
  const mark = spec.logo !== "none" && <div className={logo ? "shrink-0" : "min-w-0"}>{logo ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={logo} alt="" className="max-h-12 max-w-40 rounded-md bg-white object-contain p-1" style={{ background: "#fff" }} /> : <b className="text-lg">{company}</b>}</div>;
  return (
    <div className="mx-auto w-full max-w-[794px] overflow-hidden hyphens-auto text-start shadow-xl" style={{ background: "#fff", color: "#1f2937", fontSize: spec.size * 1.33, fontFamily: spec.font === "dejavu" ? "'DejaVu Sans',Verdana,sans-serif" : "'Source Sans 3 Variable',var(--font)", lineHeight: 1.55 }} data-paper data-no-translate>
      <header className="relative isolate px-[7%] pb-10 pt-8" style={{ color: on }}>
        <div className="absolute inset-0 -z-10" style={clean ? { borderBottom: `2px solid ${accent}` } : { background: `linear-gradient(100deg, ${from}, ${to})`, clipPath: shape }} />
        {(d.shape === "circles" || d.shape === "mosaic") && <div className="absolute end-0 top-0 -z-10 h-full w-1/3 opacity-25" style={{ background: d.shape === "circles" ? `radial-gradient(circle at 80% 20%, ${accent} 0 26%, transparent 27%), radial-gradient(circle at 30% 80%, #fff 0 14%, transparent 15%)` : `conic-gradient(${accent} 25%, #fff 0 50%, transparent 0 75%, ${accent} 0) 0 0/64px 64px` }} />}
        <div className={cx("flex items-start justify-between gap-6", spec.logo === "right" && "flex-row-reverse")}>{mark || <span />}{spec.number && <span className="shrink-0 text-sm font-semibold">{spec.number}</span>}</div>
        <h1 className="mt-4 text-[1.9em] font-bold leading-tight" style={{ color: on }}>{spec.title}</h1>{spec.subtitle && <p className="opacity-90">{spec.subtitle}</p>}
      </header>
      <div className="min-h-96 space-y-3 px-[7%] py-5">{spec.sections.map((s, i) => { const body = <Section s={s} ink={ink} accent={accent} tint={clean ? "#f3f4f6" : d.tint} />; return onPick ? <div key={i} role="button" tabIndex={0} aria-label={`Section ${i + 1}`} aria-pressed={picked === i} onClick={() => onPick(i)} onKeyDown={(e) => { if (e.key === "Enter") onPick(i); }} className={cx("-mx-2 cursor-pointer rounded-md px-2 py-1 outline-offset-2", picked === i ? "outline-2 outline-[#2563eb]" : "hover:outline-1 hover:outline-dashed hover:outline-[#93c5fd]")}>{body}</div> : <div key={i}>{body}</div>; })}</div>
      <footer className="flex justify-between gap-6 px-[7%] py-4 text-[0.8em]" style={clean ? { borderTop: "1px solid #d7dce3" } : { background: from, color: "#fff" }}><span>{spec.footer}</span>{spec.pages && <span>Page 1</span>}</footer>
    </div>
  );
}
function Section({ s, ink, accent, tint }: { s: DocSection; ink: string; accent: string; tint: string }) {
  switch (s.kind) {
    case "heading": return <h2 className="border-s-4 ps-2.5 pt-0.5 text-[1.25em] font-semibold" style={{ color: ink, borderColor: accent }}>{s.text || "Heading"}</h2>;
    case "text": return <p className="whitespace-pre-wrap">{s.text || " "}</p>;
    case "note": return <p className="whitespace-pre-wrap rounded-lg border-s-4 px-4 py-3" style={{ background: tint, borderColor: accent }}>{s.text || " "}</p>;
    case "facts": return <dl>{s.rows.map(([a, b], i) => <div key={i} className="grid grid-cols-[32%_1fr] gap-3 border-b border-[#e5e7eb] py-1.5"><dt className="hyphens-auto font-semibold">{a}</dt><dd className="min-w-0 wrap-anywhere">{b}</dd></div>)}</dl>;
    case "table": return <div className="overflow-x-auto"><table className="w-full border-collapse text-[0.9em]"><thead><tr>{s.head.map((h, i) => <th key={i} className="px-2.5 py-2 text-start font-semibold" style={{ background: ink, color: "#fff" }}>{h}</th>)}</tr></thead><tbody>{s.rows.map((r, i) => <tr key={i} style={{ background: i % 2 ? tint : undefined }}>{r.map((c, k) => <td key={k} className="border-b border-[#e5e7eb] px-2.5 py-2">{c || " "}</td>)}</tr>)}</tbody></table></div>;
    case "list": case "terms": return <div>{s.kind === "terms" && s.title && <h3 className="mb-1.5 text-[1.1em] font-semibold" style={{ color: ink }}>{s.title}</h3>}<ol className="space-y-1.5">{s.items.map((t, i) => <li key={i} className="flex gap-2.5"><b style={{ color: ink }}>{i + 1}.</b><span className="whitespace-pre-wrap">{t}</span></li>)}</ol></div>;
    case "form": return <div>{s.title && <h3 className="mb-1.5 text-[1.1em] font-semibold" style={{ color: ink }}>{s.title}</h3>}{s.fields.map((f, i) => <div key={i} className="mb-2 border-b border-[#9ca3af] pb-5 text-[0.85em] text-[#6b7280]">{f}</div>)}</div>;
    case "signatures": return <div className="grid grid-cols-2 gap-10 pt-12">{[s.left, s.right].map((t, i) => t ? <div key={i} className="border-t border-[#6b7280] pt-1.5 text-[0.85em] text-[#6b7280]">{t}</div> : <span key={i} />)}</div>;
    case "break": return <div className="border-t-2 border-dashed border-[#cbd5e1] pt-1 text-center text-[0.75em] text-[#64748b]">New page</div>;
  }
}
