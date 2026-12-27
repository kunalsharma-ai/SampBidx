"use client";
import { useState } from "react";
import { AlertTriangle, Paperclip, ShieldCheck } from "lucide-react";
import { Button, Modal, ToggleRow } from "@/components/ui";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { PdfView } from "../bids/PdfView";

export interface TermsMail { attaches: boolean; name: string; clauses: number; templates: string[]; advancePercent: string | null; problem: string | null; required: boolean; mayRemove: boolean; notice: string }
/** What goes with a mail about this bid. `purpose` is the purpose of the mail; without it, the quotation. */
export function useTermsMail(bidId: string | null | undefined, purpose?: string | null) { const { data: me } = useMe(); return useApi<TermsMail>(bidId && canUse(me, "terms") ? `/terms/bids/${bidId}/mail${purpose ? `?purpose=${purpose}` : ""}` : null).data; }
/** The terms PDF in a composer: its name, a look inside, what is missing, and leaving it out where that is allowed. */
export function TermsAttachment({ bidId, purpose, value, onChange }: { bidId: string; purpose?: string | null; value?: boolean; onChange?: (v: boolean) => void }) {
  const d = useTermsMail(bidId, purpose); const [see, setSee] = useState(0); if (!d?.attaches) return null; const on = value !== false;
  return (
    <div className="space-y-2 rounded-xl border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2"><Paperclip className="size-4 shrink-0 text-(--accent)" /><b className={on ? "min-w-0 flex-1 break-words" : "min-w-0 flex-1 break-words line-through muted"} data-no-translate>{d.name}</b><Button type="button" size="sm" variant="ghost" onClick={() => setSee(Date.now())}>Look inside</Button></div>
      <p className="text-xs muted"><span>{d.clauses}</span> <span>clauses</span>{d.templates.length > 0 && <>: <span data-no-translate>{d.templates.join(", ")}</span></>}{d.advancePercent && <> · <span>Advance payment</span> {d.advancePercent}%</>}</p>
      {d.problem && <p role="alert" className="flex items-start gap-1.5 text-(--bad)"><AlertTriangle className="mt-0.5 size-4 shrink-0" /><span>{d.problem}</span></p>}
      {onChange && d.mayRemove && <ToggleRow checked={on} onChange={onChange} label="Attach the terms and conditions" />}
      {!on && <p className="flex items-start gap-1.5 text-(--warn)"><AlertTriangle className="mt-0.5 size-4 shrink-0" /><span>This e-mail goes out without the terms. That is written down with your name.</span></p>}
      <p className="flex items-start gap-1.5 text-xs muted"><ShieldCheck className="mt-0.5 size-3.5 shrink-0" /><span>{d.notice}</span></p>
      {see > 0 && <Modal open wide onClose={() => setSee(0)} title="Terms and Conditions" text="As it goes to the client."><PdfView url={`/api/terms/bids/${bidId}/preview?v=${see}`} title="Terms and Conditions" /></Modal>}
    </div>
  );
}
