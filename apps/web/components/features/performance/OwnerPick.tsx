"use client";
import { Handshake } from "lucide-react";
import { Field, errorText, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { One } from "../ops/bits";

export type OwnerChoice = { id: string; name: string; designation: string | null; photoUrl: string | null; active: boolean; me: boolean };
type Choices = { items: OwnerChoice[]; canAdd: boolean; canChange: boolean };
/** Everybody a bid can belong to. One list for every form, so a new name is there at once. */
export function useOwners(keep?: string) {
  const { data: me } = useMe(); const { data, mutate } = useApi<Choices>(canUse(me, "rfqs") ? `/performance/owners${keep ? `?keep=${keep}` : ""}` : null);
  return { items: data?.items ?? [], canAdd: !!data?.canAdd, canChange: !!data?.canChange, ready: !!data, mutate };
}

/** The Business Relationship Owner: the person who brought the client or the project. Not who typed the bid, and not who works on it. */
export function OwnerPick({ value, onChange, was, disabled, optional, label = "Business Relationship Owner", hint }: { value: string; onChange: (id: string) => void; was?: string; disabled?: boolean; optional?: boolean; label?: string; hint?: string }) {
  const o = useOwners(value); const toast = useToast(); const locked = !!was && !o.canChange;
  const add = async (name: string) => { try { const r = await post<{ id: string }>("/performance/owners", { name }); await o.mutate(); toast({ tone: "ok", text: `${name.trim()} is in the directory now` }); return r.id; } catch (e) { toast({ tone: "bad", text: errorText(e) }); return null; } };
  const text = locked ? "Only people who manage Business Ownership can change it." : hint ?? (o.ready && !o.items.length ? (o.canAdd ? "The directory is empty. Type a name to add the first person." : "The directory is empty. Ask a Super Admin to add people.") : "Who brought this client or project. May differ from the person who works on it.");
  return <Field label={label} required={!optional} optional={optional} hint={text} className="max-w-xl"><One label={label} look={{ icon: <Handshake className="size-4" />, tone: "#1d4ed8", title: "Relationship Owner Directory" }} disabled={disabled || locked} clearable={!!optional} placeholder="Choose a person" options={o.items.map((x) => ({ value: x.id, label: x.name, hint: x.me ? "You" : !x.active ? "Inactive" : x.designation ?? undefined }))} value={value} onChange={onChange} onAdd={o.canAdd ? add : undefined} addText="Add to the directory" /></Field>;
}
