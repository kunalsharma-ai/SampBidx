"use client";
import { Plus, Sparkles } from "lucide-react";
import { MAIL_SNIPPETS, type MailTextUse } from "@sampbidx/core";

const GROUPS = [...new Set(MAIL_SNIPPETS.map((s) => s.group))];
/** Ready-made professional sentences. One click adds the sentence to the message, where it can still be changed. */
export function ReadyTexts({ use, onAdd, open }: { use: MailTextUse; onAdd: (text: string, group: string) => void; open?: boolean }) {
  return (
    <details open={open} className="rounded-xl border bg-(--accent)/4 p-2.5 text-sm">
      <summary className="flex cursor-pointer items-center gap-1.5 font-semibold"><Sparkles className="size-4 text-(--accent)" />Add a ready-made sentence</summary>
      <div className="mt-2 space-y-2">
        {GROUPS.map((g) => { const items = MAIL_SNIPPETS.filter((s) => s.group === g && s.uses.includes(use)); return !!items.length && (
          <div key={g}><div className="mb-1 text-[11px] font-semibold uppercase muted">{g}</div>
            <div className="flex flex-wrap gap-1.5">{items.map((s) => <button key={s.key} type="button" title={s.text} onClick={() => onAdd(s.text, s.group)} className="inline-flex items-center gap-1 rounded-full border bg-(--surface) px-2.5 py-1 text-xs hover:border-(--accent) hover:text-(--accent)"><Plus className="size-3" />{s.label}</button>)}</div></div>
        ); })}
      </div>
    </details>
  );
}
