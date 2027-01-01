import type { ReactNode } from "react";
import { SiteLink } from "./parts";

/** Turns the simple marks of the Console's texts into elements: ### headings, lists, **bold**, *names* and [links](/address). Never HTML. */
function inline(s: string): ReactNode[] {
  return s.split(/(\[[^\]]+\]\([^)\s]+\)|\*\*[^*]+\*\*|\*[^*\n]+\*)/g).map((p, i) => {
    const l = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(p);
    if (l) return /^(\/(?!\/)|#|https?:\/\/|mailto:|tel:)/i.test(l[2]) ? <SiteLink key={i} href={l[2]}>{l[1]}</SiteLink> : l[1];
    if (p.startsWith("**") && p.length > 4) return <strong key={i}>{p.slice(2, -2)}</strong>;
    if (p.startsWith("*") && p.length > 2 && p.endsWith("*")) return <b key={i} className="s-term">{p.slice(1, -1)}</b>;
    return p;
  });
}
export function Rich({ text, className, as: H = "h3" }: { text: string; className?: string; /** Headings follow the one above the text, without a gap */ as?: "h2" | "h3" }) {
  const out: ReactNode[] = [];
  for (const [n, block] of text.split(/\n{2,}/).entries()) {
    const lines = block.split("\n"); let run: string[] = [], kind = "";
    const flush = () => {
      if (!run.length) return; const k = `${n}-${out.length}`;
      if (kind === "ul") out.push(<ul key={k}>{run.map((l, i) => <li key={i}>{inline(l.replace(/^[-•]\s+/, ""))}</li>)}</ul>);
      else if (kind === "ol") out.push(<ol key={k}>{run.map((l, i) => <li key={i}>{inline(l.replace(/^\d+[.)]\s+/, ""))}</li>)}</ol>);
      else out.push(<p key={k}>{run.flatMap((l, i) => (i ? [<br key={`b${i}`} />, ...inline(l)] : inline(l)))}</p>);
      run = [];
    };
    for (const l of lines) {
      const h = /^#{2,4}\s+(.+)$/.exec(l);
      if (h) { flush(); out.push(<H key={`${n}-${out.length}`}>{inline(h[1])}</H>); continue; }
      const k = /^[-•]\s+/.test(l) ? "ul" : /^\d+[.)]\s+/.test(l) ? "ol" : "p"; if (k !== kind) { flush(); kind = k; }
      if (l.trim()) run.push(l);
    }
    flush();
  }
  return <div className={`s-rich ${className ?? ""}`}>{out}</div>;
}
/** The same text without marks, for search engines and short previews. */
export const plain = (s: string) => s.replace(/^#+\s+/gm, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\*{1,2}([^*\n]+)\*{1,2}/g, "$1").replace(/\s+/g, " ").trim();
