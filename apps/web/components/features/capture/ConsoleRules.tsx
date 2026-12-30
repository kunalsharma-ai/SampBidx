"use client";
import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import type { CaptureRules } from "@sampbidx/core";
import { captureRules } from "@sampbidx/core";
import { put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Button, Field, FormSection, Input, Skeleton, ToggleRow } from "@/components/ui";
import { fileSize } from "./parts";
import { problem, tell } from "./store";

const NUMBERS: [keyof CaptureRules, string, string, number, number][] = [["maxMinutes", "Longest recording", "Minutes", 1, 180], ["maxVideoMb", "Largest recording that can be stored", "MB. Larger ones can still be downloaded", 10, 1000], ["personGb", "Space for each person", "GB for screenshots and recordings", 0.1, 100], ["linkDays", "Usual life of a link", "Days", 1, 365], ["linkMaxDays", "Longest life of a link", "Days", 1, 365]];
/** What holds for everybody. Who may use it at all is set in the Control Center. */
export function ConsoleRules() {
  const { data: got, mutate } = useApi<{ rules: CaptureRules; stored: { kind: "IMAGE" | "VIDEO"; n: number; bytes: number }[]; links: number }>("/console/captures/rules"), data = got?.rules; const [d, setD] = useState<Record<string, string | boolean> | null>(null), [busy, setBusy] = useState(false); useEffect(() => { if (data && !d) setD(Object.fromEntries(Object.entries(data).map(([k, v]) => [k, typeof v === "boolean" ? v : String(v)]))); }, [data, d]);
  const n = (k: string) => got?.stored.find((x) => x.kind === k)?.n ?? 0; if (!d) return <Skeleton className="h-60" />; const save = async () => { setBusy(true); try { await put("/console/captures/rules", captureRules(Object.fromEntries(Object.entries(d).map(([k, v]) => [k, typeof v === "boolean" ? v : Number(v)])))); await mutate(); setD(null); tell("The rules apply to everybody now"); } catch (e) { problem(e); } finally { setBusy(false); } };
  return <section><FormSection title="Rules for Capture & Record" text="They apply to all companies at once. Links that are not allowed any more stop working." icon={ShieldCheck}><div className="grid gap-4 sm:col-span-full sm:grid-cols-2 xl:grid-cols-3">{NUMBERS.map(([k, n, h, lo, hi]) => <Field key={k} label={n} hint={h}><Input type="number" min={lo} max={hi} step={k === "personGb" ? 0.1 : 1} value={String(d[k])} onChange={(e) => setD({ ...d, [k]: e.target.value })} /></Field>)}</div><div className="grid gap-3 sm:col-span-full sm:grid-cols-2"><ToggleRow label="Links for people outside the company" checked={d.publicLinks === true} onChange={(v) => setD({ ...d, publicLinks: v })} /><ToggleRow label="Those links need a password" checked={d.needPassword === true} onChange={(v) => setD({ ...d, needPassword: v })} /></div>{got && <p className="text-xs muted sm:col-span-full">{`Stored now: ${n("IMAGE")} screenshots, ${n("VIDEO")} recordings, ${fileSize(got.stored.reduce((a, x) => a + x.bytes, 0))}. Open links: ${got.links}`}</p>}</FormSection><div className="mt-5 flex justify-end"><Button loading={busy} onClick={() => void save()}>Save rules</Button></div></section>;
}
