"use client";
import { useState } from "react";
import { mutate } from "swr";
import { Keyboard, Settings2 } from "lucide-react";
import { CAPTURE_KEYS, CAPTURE_SETTINGS, captureKeyProblem, captureName, type CaptureKey, type CaptureSettings } from "@sampbidx/core";
import { put } from "@/lib/api";
import { Button, Field, Input, Modal, Select } from "@/components/ui";
import { problem, setHub, tell } from "./store";
import type { Overview } from "./types";

const NAMES: Record<CaptureKey, string> = { menu: "Open the capture menu", area: "Select an area", visible: "Capture this page", fullpage: "Full page", record: "Start or stop recording", history: "Capture History" };
/** The person's own choices: what happens after a picture, names of files, shortcuts. */
export function SettingsDialog({ o, onClose }: { o: Overview; onClose: () => void }) {
  const [s, setS] = useState<CaptureSettings>(o.settings), [busy, setBusy] = useState(false); const set = (x: Partial<CaptureSettings>) => setS({ ...s, ...x }); const wrong = Object.fromEntries((Object.keys(NAMES) as CaptureKey[]).map((k) => [k, captureKeyProblem(s.keys[k], (Object.keys(NAMES) as CaptureKey[]).filter((x) => x !== k).map((x) => s.keys[x]))])) as Record<CaptureKey, string | null>;
  const save = async () => { setBusy(true); try { const next = await put<CaptureSettings>("/captures/settings", s); setHub({ settings: next }); await mutate("/captures/overview"); tell("Settings saved"); onClose(); } catch (e) { problem(e); setBusy(false); } };
  const press = (k: CaptureKey) => (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === "Tab" || e.key === "Escape") return; e.preventDefault(); if (e.key === "Backspace" || e.key === "Delete") return set({ keys: { ...s.keys, [k]: "" } }); const c = /^(?:Key|Digit)(.)$/.exec(e.code)?.[1] ?? (/^F\d+$/.test(e.code) ? e.code : null); if (c) set({ keys: { ...s.keys, [k]: `${e.ctrlKey ? "Ctrl+" : ""}${e.altKey ? "Alt+" : ""}${e.shiftKey ? "Shift+" : ""}${c}` } }); };
  return <Modal open onClose={onClose} title="Capture settings" text="They apply to you only, on every device." icon={Settings2} tone="#475569" wide footer={<><Button variant="ghost" onClick={() => setS(CAPTURE_SETTINGS)}>Standard settings</Button><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={Object.values(wrong).some(Boolean)} onClick={() => void save()}>Save</Button></>}>
    <div className="space-y-6"><div className="grid gap-4 sm:grid-cols-2"><Field label="After a screenshot"><Select value={s.after} onChange={(e) => set({ after: e.target.value as CaptureSettings["after"] })}><option value="editor">Open the editor</option><option value="copy">Copy it</option><option value="download">Download it</option></Select></Field><Field label="File type of screenshots"><Select value={s.format} onChange={(e) => set({ format: e.target.value as CaptureSettings["format"] })}><option value="png">PNG, best quality</option><option value="jpeg">JPEG, smaller</option><option value="webp">WebP, smallest</option></Select></Field>
      <Field label="Name of new captures" hint={`${"{type} {date} {time} {page}"} · ${captureName(s.fileName, "IMAGE", new Date(), "Bids")}`} className="sm:col-span-2"><Input value={s.fileName} maxLength={120} onChange={(e) => set({ fileName: e.target.value })} /></Field><Field label="Watermark on every new screenshot" optional className="sm:col-span-2"><Input value={s.watermark} maxLength={80} onChange={(e) => set({ watermark: e.target.value })} placeholder="Company name or Confidential" /></Field></div>
      <section><h3 className="mb-1 flex items-center gap-2 font-bold"><Keyboard aria-hidden className="size-4" />Keyboard shortcuts</h3><p className="mb-3 text-sm muted">Click into a field and press the keys. Delete switches a shortcut off.</p><div className="grid gap-4 sm:grid-cols-2">{(Object.keys(NAMES) as CaptureKey[]).map((k) => <Field key={k} label={NAMES[k]} error={wrong[k] ?? undefined}><Input value={s.keys[k]} onKeyDown={press(k)} onChange={() => undefined} placeholder={`Off (${CAPTURE_KEYS[k]})`} data-no-translate /></Field>)}</div></section></div>
  </Modal>;
}
