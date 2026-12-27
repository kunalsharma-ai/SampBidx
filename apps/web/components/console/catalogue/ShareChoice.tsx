"use client";
import type { CatalogueKind } from "@sampbidx/core";
import { Picker } from "../../features/ops/bits";
import type { ClientRow, Share } from "./types";
/** Who gets an entry. Nobody is the start, so that nothing reaches a client by accident. */
export function ShareChoice({ kind, value, onChange, clients }: { kind: CatalogueKind; value: Share; onChange: (s: Share) => void; clients: ClientRow[] }) {
  const modes: [Share["mode"], string, string][] = [["none", "Nobody yet", "Only you see it. Share it later."], ...(kind === "INDUSTRY" ? [] : [["industry", "Clients with its industry", "Every client that already has one of its industries."] as [Share["mode"], string, string]]), ["all", "Every client", "All clients that are here now."], ["clients", "Chosen clients", "Only the ones you name."]];
  return <fieldset className="space-y-3"><legend className="mb-2 text-sm font-semibold">Share with</legend><div className="grid gap-2 sm:grid-cols-2">{modes.map(([m, t, x]) => <label key={m} className="cat-row cursor-pointer" aria-checked={undefined} style={value.mode === m ? { borderColor: "var(--accent)" } : undefined}><input type="radio" name="share" className="mt-1" checked={value.mode === m} onChange={() => onChange({ ...value, mode: m })} /><span className="min-w-0"><b className="block text-sm">{t}</b><span className="text-xs muted">{x}</span></span></label>)}</div>
    {value.mode === "clients" && <Picker multiple label="Clients" placeholder="Choose the clients" options={clients.map((c) => ({ value: c.id, label: c.name }))} value={value.clients} onChange={(c) => onChange({ ...value, clients: c })} />}</fieldset>;
}
