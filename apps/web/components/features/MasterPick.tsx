"use client";
import { errorText, useToast } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { post } from "@/lib/api";
import { Picker, opts } from "./ops/bits";

export type MasterEntry = { id: string; value: string; note: string | null; active: boolean; moved: boolean; data: { sku?: string; unit?: string; price?: string; currency?: string } };
export type MasterList = { key: string; label: string; one: string; hint: string; items: MasterEntry[] };
/** The closed lists of Master Data. Every dropdown and the Master Data page read the same copy, so a new entry shows everywhere at once. */
export function useMaster() {
  const r = useApi<{ canManage: boolean; lists: MasterList[] }>("/master", { dedupingInterval: 20_000 }); const toast = useToast();
  const list = (key: string) => r.data?.lists.find((l) => l.key === key);
  const add = async (key: string, value: string, extra: object = {}): Promise<string | null> => {
    try { const e = await post<MasterEntry>(`/master/${key}`, { value, ...extra }); await r.mutate(); toast({ tone: "ok", text: "Added to Master Data" }); return e.value; }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); return null; }
  };
  return { ...r, list, add, values: (key: string) => (list(key)?.items ?? []).filter((x) => x.active).map((x) => x.value) };
}

type P = { list: string; label: string; disabled?: boolean; placeholder?: string; small?: boolean; className?: string };
/** A dropdown over one Master Data list, with "Add new" at the bottom. */
export function MasterOne({ list, value, onChange, ...p }: P & { value: string; onChange: (v: string) => void }) {
  const m = useMaster();
  return <Picker {...p} options={opts(m.values(list))} value={value ? [value] : []} onChange={(v) => onChange(v[0] ?? "")} onAdd={(t) => m.add(list, t)} />;
}
/** Several entries, kept as one comma-separated text. */
export function MasterMany({ list, value, onChange, ...p }: P & { value: string; onChange: (v: string) => void }) {
  const m = useMaster();
  return <Picker {...p} multiple options={opts(m.values(list))} value={value.split(/\s*,\s*/).filter(Boolean)} onChange={(v) => onChange(v.join(", "))} onAdd={(t) => m.add(list, t.replace(/,/g, " "))} />;
}
