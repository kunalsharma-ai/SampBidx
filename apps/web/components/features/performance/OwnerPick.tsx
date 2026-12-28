"use client";
import Link from "next/link";
import { useState } from "react";
import { Handshake, ListChecks, UserRoundPlus } from "lucide-react";
import { Button, Field, errorText, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { One } from "../ops/bits";
import { AddOwners, sameOwner } from "./AddOwners";
import { APP } from "@/lib/routing";

export type OwnerChoice = { id: string; name: string; designation: string | null; photoUrl: string | null; active: boolean; me: boolean };
type Choices = { items: OwnerChoice[]; canAdd: boolean; canChange: boolean };
/** Everybody a bid can belong to. One list for every form, so a new name is there at once. */
export function useOwners(keep?: string) {
  const { data: me } = useMe(); const { data, mutate } = useApi<Choices>(canUse(me, "rfqs") ? `/performance/owners${keep ? `?keep=${keep}` : ""}` : null);
  return { items: data?.items ?? [], canAdd: !!data?.canAdd, canChange: !!data?.canChange, ready: !!data, mutate };
}

/** The Business Relationship Owner: the person who brought the client or the project. Not who typed the bid, and not who works on it. */
export function OwnerPick({ value, onChange, was, disabled, optional, label = "Business Relationship Owner", hint }: { value: string; onChange: (id: string) => void; was?: string; disabled?: boolean; optional?: boolean; label?: string; hint?: string }) {
  const { data: me } = useMe(); const [adding, setAdding] = useState(false); const o = useOwners(value); const toast = useToast(); const locked = !!was && !o.canChange;
  const add = async (name: string) => { try { const r = await post<{ id: string }>("/performance/owners", { name }); await o.mutate(); toast({ tone: "ok", text: `${name.trim()} is in the directory now` }); return r.id; } catch (e) { const known = sameOwner(e); if (known?.active) { await o.mutate(); return known.id; } toast({ tone: "bad", text: errorText(e) }); return null; } };
  const text = locked ? "Only people who manage Business Ownership can change it." : hint ?? (o.ready && !o.items.length ? (o.canAdd ? "No names yet. Press \"Add new BRO\" and enter one or many names." : "The directory is empty. Ask a Super Admin to add people.") : "Who brought this client or project. May differ from the person who works on it.");
  return <div className="max-w-xl"><Field label={label} required={!optional} optional={optional} hint={text}><One label={label} look={{ icon: <Handshake className="size-4" />, tone: "#1d4ed8", title: "Relationship Owner Directory" }} disabled={disabled || locked} clearable={!!optional} placeholder="Choose a person" options={o.items.map((x) => ({ value: x.id, label: x.name, hint: x.me ? "You" : !x.active ? "Inactive" : x.designation ?? undefined }))} value={value} onChange={onChange} onAdd={o.canAdd ? add : undefined} addText="Add new BRO" /></Field>
    {!disabled && !locked && o.canAdd && <div className="mt-2 flex flex-wrap items-center gap-2"><Button type="button" size="sm" variant={o.items.length ? "soft" : "primary"} icon={<UserRoundPlus className="size-3.5" />} onClick={() => setAdding(true)}>Add new BRO</Button>{canUse(me, "rp_owners") && <Link href={`${APP}/performance/directory`} target="_blank" className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-semibold text-(--accent) hover:underline"><ListChecks className="size-3.5" />Edit the list</Link>}</div>}
    {adding && <AddOwners onClose={() => setAdding(false)} onDone={async (ids) => { await o.mutate(); if (ids.length === 1) onChange(ids[0]); }} />}</div>;
}
