"use client";
import Link from "next/link";
import { useState } from "react";
import { Handshake, ListChecks, Plus } from "lucide-react";
import { Button, Field } from "@/components/ui";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { One } from "../ops/bits";
import { AddOwners } from "./AddOwners";
import { APP } from "@/lib/routing";

export type OwnerChoice = { id: string; name: string; designation: string | null; photoUrl: string | null; active: boolean; me: boolean };
type Choices = { items: OwnerChoice[]; canAdd: boolean; canChange: boolean };
/** Everybody a bid can belong to. One list for every form, so a new name is there at once. */
export function useOwners(keep?: string) {
  const { data: me } = useMe(); const { data, error, isValidating, mutate } = useApi<Choices>(canUse(me, "rfqs") ? `/performance/owners${keep ? `?keep=${keep}` : ""}` : null);
  return { items: data?.items ?? [], canAdd: !!data?.canAdd, canChange: !!data?.canChange, ready: !!data, failed: !!error && !data, busy: isValidating, mutate };
}

/** The Business Relationship Owner: the person who brought the client or the project. Not who typed the bid, and not who works on it. "+" adds somebody without leaving the form. */
export function OwnerPick({ value, onChange, was, disabled, optional, label = "Business Relationship Owner", hint }: { value: string; onChange: (id: string) => void; was?: string; disabled?: boolean; optional?: boolean; label?: string; hint?: string }) {
  const { data: me } = useMe(); const [adding, setAdding] = useState(false); const o = useOwners(value); const locked = !!was && !o.canChange; const add = o.canAdd && !disabled && !locked;
  // Not even a Super Admin can help when the platform took the directory away
  const closed = /^(Switched off|Not included|Not released|Locked by the platform|Needs )/.test(me?.access?.rp_owners?.reason ?? "");
  const none = o.failed ? "The list could not be loaded." : !o.ready ? "Loading…" : o.canAdd ? "No relationship owners yet. Use + to add one." : closed ? "No relationship owners yet. The directory is switched off for your company. Please ask the SampBidx team to switch it on." : "No relationship owners yet. Please contact a Super Admin to add one.";
  const text = locked ? "Only people who manage Business Ownership can change it." : o.failed ? undefined : hint ?? (o.ready && !o.items.length ? none : "Who brought this client or project. May differ from the person who works on it.");
  return <div className="max-w-xl"><Field label={label} required={!optional} optional={optional} hint={text}><div className="flex gap-1.5"><One className="min-w-0 flex-1" label={label} look={{ icon: <Handshake className="size-4" />, tone: "#1d4ed8", title: "Relationship Owner Directory" }} disabled={disabled || locked} clearable={!!optional} placeholder="Choose a person" empty={none} options={o.items.map((x) => ({ value: x.id, label: x.name, hint: x.me ? "You" : !x.active ? "Inactive" : x.designation ?? undefined }))} value={value} onChange={onChange} />
    {add && <Button type="button" variant="soft" className="shrink-0 px-3!" aria-label="Add relationship owner" title="Add relationship owner" icon={<Plus className="size-4" />} onClick={(e) => { e.preventDefault(); setAdding(true); }} />}</div></Field>
    {o.failed && <div role="alert" className="mt-1.5 flex flex-wrap items-center gap-2 text-sm"><span className="text-(--bad)">The list could not be loaded.</span><Button type="button" size="sm" variant="outline" loading={o.busy} onClick={() => void o.mutate()}>Try again</Button></div>}
    {add && o.items.length > 0 && canUse(me, "rp_owners") && <Link href={`${APP}/performance/directory`} target="_blank" className="mt-1 inline-flex items-center gap-1.5 rounded-lg py-1 text-sm font-semibold text-(--accent) hover:underline"><ListChecks className="size-3.5" />Edit the list</Link>}
    {adding && <AddOwners onClose={() => setAdding(false)} onDone={async (ids) => { await o.mutate(); if (ids.length === 1) onChange(ids[0]); }} />}</div>;
}
