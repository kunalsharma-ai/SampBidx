"use client";
import { useState } from "react";
import { UsersRound } from "lucide-react";
import { ownerKey } from "@sampbidx/core";
import { Button, Field, Modal, Textarea, errorText } from "@/components/ui";
import { ApiError, post } from "@/lib/api";

/** The person who is in the directory under this name already, from the answer of the API */
export const sameOwner = (e: unknown) => (e instanceof ApiError && e.status === 409 ? (e.body as { existing?: { id: string; name: string; active: boolean } } | undefined)?.existing : undefined);

/** One or many new Business Relationship Owners. Names that are in the directory already stay as they are. */
export function AddOwners({ onClose, onDone }: { onClose: () => void; /** The ids of all names that can be chosen now, in the order they were typed */ onDone: (ids: string[]) => void | Promise<void> }) {
  const [t, setT] = useState(""); const [busy, setBusy] = useState(false); const [bad, setBad] = useState<string[]>([]);
  const names = [...new Map(t.split(/[\n;,]+/).map((x) => x.trim().replace(/\s+/g, " ")).filter((x) => x.length > 1).reverse().map((x) => [ownerKey(x), x])).values()].reverse();
  const save = async () => {
    setBusy(true); const no: { name: string; why: string }[] = []; const ids: string[] = [];
    for (const name of names) try { ids.push((await post<{ id: string }>("/performance/owners", { name })).id); } catch (e) { const o = sameOwner(e); if (o?.active) ids.push(o.id); else no.push({ name, why: o ? "Archived. Bring this person back in the Relationship Owner Directory." : errorText(e) }); }
    await onDone(ids); setBusy(false); if (!no.length) return onClose(); setBad(no.map((x) => `${x.name}: ${x.why}`)); setT(no.map((x) => x.name).join("\n"));
  };
  return <Modal open onClose={onClose} title="Add new BRO" text="Business Relationship Owners can be chosen in every bid and client form as soon as they are added." icon={UsersRound} tone="#1d4ed8" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!names.length} loading={busy} onClick={save}>Add {names.length || ""}</Button></>}><div className="space-y-3"><Field label="Names" hint="One or many. Put each name on its own line, or separate them with a comma."><Textarea autoFocus className="min-h-36" value={t} onChange={(e) => { setT(e.target.value); setBad([]); }} /></Field>{bad.map((x) => <p key={x} className="text-sm text-(--bad)" data-no-translate>{x}</p>)}</div></Modal>;
}
