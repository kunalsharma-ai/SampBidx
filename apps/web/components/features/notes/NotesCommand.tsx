"use client";
import { NotebookPen } from "lucide-react";
import { openQuickNotes } from "./QuickNotes";
import { useNotesText } from "./text";

/** Quick Notes in the command palette. */
export function NotesCommand({ q, onPick }: { q: string; onPick: () => void }) {
  const t = useNotesText();
  if (!`quick notes notepad ${t("title")}`.toLowerCase().includes(q.trim().toLowerCase())) return null;
  return (
    <div className="border-b p-2" data-no-translate>
      <button type="button" onClick={() => { onPick(); openQuickNotes(); }} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-start text-sm hover:bg-(--surface-2)">
        <span className="qn-launch !size-7"><NotebookPen className="size-4" /></span><span className="flex-1 font-semibold">{t("title")}</span><kbd className="rounded border px-1.5 text-[0.65rem]">Alt+N</kbd>
      </button>
    </div>
  );
}
