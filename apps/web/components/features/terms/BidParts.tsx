"use client";
import { AlertTriangle, Info, Lock } from "lucide-react";
import { TERMS_SCOPE_LABEL, type ResolvedClause, type TermsIssue, type TermsTrace } from "@sampbidx/core";
import { Badge } from "@/components/ui";
import { cx } from "@/lib/format";

export type BidClause = ResolvedClause; export type Issue = TermsIssue; export type TraceRow = TermsTrace;
/** What stands in the way, and what somebody should know. */
export function Issues({ list }: { list: Issue[] }) {
  if (!list.length) return null;
  return <ul className="space-y-2">{[...list].sort((a, b) => Number(b.block) - Number(a.block)).map((i, n) => <li key={n} role={i.block ? "alert" : undefined} className={cx("flex items-start gap-2 rounded-xl border px-3 py-2 text-sm", i.block ? "border-(--bad)" : "bg-(--surface-2)")}>{i.block ? <AlertTriangle className="mt-0.5 size-4 shrink-0 text-(--bad)" /> : <Info className="mt-0.5 size-4 shrink-0 text-(--accent)" />}<span className="min-w-0 break-words">{i.text}</span></li>)}</ul>;
}
const FROM: Record<string, string> = { TEMPLATE: "Template", RULE: "Rule", CLAUSE: "By its own conditions", CLIENT: "Terms of this client", EXCEPTION: "Approved for this bid" };
/** The clauses in the order of the document. `pick` shows a box in front of those that may be left out. */
export function Clauses({ list, pick, extra }: { list: BidClause[]; pick?: (c: BidClause) => void; extra?: (c: BidClause) => React.ReactNode }) {
  let n = 0;
  return (
    <ol className="divide-y rounded-xl border">{list.map((c) => { const no = c.on ? ++n : 0; return (
      <li key={c.id} className={cx("flex gap-3 px-3.5 py-3 text-sm", !c.on && "opacity-60")}>
        {pick ? <input type="checkbox" className="mt-1 shrink-0" aria-label={`Use ${c.title}`} checked={c.on} disabled={c.mandatory || c.uploaded} onChange={() => pick(c)} /> : null}<span className="w-6 shrink-0 pt-px font-bold tabular-nums text-(--accent)">{no || "–"}</span>
        <div className="min-w-0 flex-1 space-y-1"><div className="flex flex-wrap items-center gap-2"><b className="min-w-0 break-words" data-no-translate>{c.title}</b>{c.mandatory && <Badge tone="warn"><Lock className="me-1 inline size-3" />Mandatory</Badge>}{["COUNTRY", "CLIENT", "PROJECT"].includes(c.scope) && <Badge>{TERMS_SCOPE_LABEL[c.scope]}</Badge>}{c.exception && <Badge tone="info">Changed for this bid</Badge>}</div>
          <p className="whitespace-pre-wrap break-words" data-no-translate>{c.body}</p>
          <p className="text-xs muted">{c.from.length ? c.from.map((f, i) => <span key={i}>{i > 0 && ", "}<span>{FROM[f.kind] ?? f.kind}</span>{["TEMPLATE", "RULE"].includes(f.kind) && <> <span data-no-translate>{f.name}</span></>}</span>) : null}{c.ref && <> · {c.ref} v{c.version}</>}{c.exception?.by && <> · <span>Approved by</span> <span data-no-translate>{c.exception.by}</span></>}</p>
          {c.exception?.original && <details className="text-xs"><summary className="cursor-pointer select-none font-semibold">Original text</summary><p className="mt-1 whitespace-pre-wrap" data-no-translate>{c.exception.original.body}</p></details>}
          {extra?.(c)}</div>
      </li>); })}</ol>
  );
}
const KIND: Record<string, string> = { TEMPLATE: "Template used", RULE: "Rule applied", REPLACED: "Replaced by a closer clause", DUPLICATE: "Printed only once", EXCLUDED: "Left out", EXCEPTION: "Exception" };
export function Trace({ list }: { list: TraceRow[] }) {
  if (!list.length) return null;
  return <details className="rounded-xl border p-3 text-sm"><summary className="cursor-pointer select-none font-semibold">Why these terms</summary><ul className="mt-3 space-y-2">{list.map((t, i) => <li key={i} className="flex flex-wrap items-baseline gap-x-2"><Badge tone={t.kind === "RULE" || t.kind === "TEMPLATE" ? "accent" : "neutral"}>{KIND[t.kind]}</Badge><b data-no-translate>{t.name}</b><span className="muted">{t.text}</span></li>)}</ul></details>;
}
