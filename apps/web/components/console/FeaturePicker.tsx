"use client";
import { useMemo } from "react";
import { FeatureIcon } from "@/lib/icons";
import { useApi } from "@/lib/hooks";
import { Badge } from "@/components/ui";

export type FeatureRow = { key: string; module: string; name: string; description: string; icon: string; levels: string[]; maxLevel: string; dependsOn: string[]; sortOrder: number; enabled: boolean; locked: boolean; implemented: boolean; isSystem: boolean; version: number; clients: number; deletedAt: string | null };
export type ModuleRow = { key: string; name: string; icon: string; sortOrder: number; isSystem: boolean };

export function useCatalog() {
  const f = useApi<FeatureRow[]>("/console/features");
  const m = useApi<ModuleRow[]>("/console/modules");
  return { features: f.data, modules: m.data, mutate: () => { f.mutate(); m.mutate(); }, loading: f.isLoading || m.isLoading };
}

/** Grouped feature checklist. `marks` lets the client page tag features as added or removed versus the plan. */
export function FeaturePicker({ value, onChange, marks, disabled }: { value: string[]; onChange: (v: string[]) => void; marks?: Record<string, "added" | "removed">; disabled?: boolean }) {
  const { features, modules } = useCatalog();
  const groups = useMemo(() => (modules ?? []).map((m) => ({ m, items: (features ?? []).filter((f) => f.module === m.key) })).filter((g) => g.items.length), [features, modules]);
  const set = new Set(value);
  const toggle = (k: string) => { const n = new Set(set); if (n.has(k)) n.delete(k); else n.add(k); onChange([...n]); };
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {groups.map(({ m, items }) => {
        const all = items.every((i) => set.has(i.key));
        return (
          <div key={m.key} className="rounded-2xl border bg-(--surface-2) p-3">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold"><FeatureIcon name={m.icon} />{m.name}</div>
              <button type="button" disabled={disabled} className="text-xs font-semibold text-(--accent) disabled:opacity-40" onClick={() => { const n = new Set(set); items.forEach((i) => (all ? n.delete(i.key) : n.add(i.key))); onChange([...n]); }}>{all ? "Clear" : "Select all"}</button>
            </div>
            <div className="space-y-1">
              {items.map((f) => (
                <label key={f.key} className="flex cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 hover:bg-(--surface)">
                  <input type="checkbox" className="mt-0.5 accent-(--accent)" disabled={disabled} checked={set.has(f.key)} onChange={() => toggle(f.key)} />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">{f.name}
                      {!f.enabled && <Badge tone="bad">Disabled globally</Badge>}
                      {!f.implemented && <Badge tone="warn">Not built yet</Badge>}
                      {marks?.[f.key] === "added" && <Badge tone="ok">Added for this client</Badge>}
                      {marks?.[f.key] === "removed" && <Badge tone="bad">Removed for this client</Badge>}
                    </span>
                    {f.dependsOn.length > 0 && <span className="block text-[0.7rem] muted">Needs {f.dependsOn.map((k) => features?.find((x) => x.key === k)?.name ?? k).join(", ")}</span>}
                  </span>
                </label>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
