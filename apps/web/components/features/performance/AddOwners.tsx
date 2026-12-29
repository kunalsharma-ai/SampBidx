"use client";
import { useState } from "react";
import { ArchiveRestore, Link2, UserRoundPlus } from "lucide-react";
import { ownerKey } from "@sampbidx/core";
import { Button, Field, Modal, Skeleton, Textarea, errorText, useToast } from "@/components/ui";
import { ApiError, patch, post } from "@/lib/api";
import { cx } from "@/lib/format";
import { canDo, useApi, useMe } from "@/lib/hooks";
import { One } from "../ops/bits";

type Listed = { id: string; name: string; active: boolean; user: { id: string } | null };
type People = { items: Listed[]; users: { id: string; name: string; email: string; linked: boolean }[] };
type Known = { id: string; name: string; active: boolean };
/** The person who is in the directory under this name already, from the answer of the API */
const sameOwner = (e: unknown) => (e instanceof ApiError && e.status === 409 ? (e.body as { existing?: Known } | undefined)?.existing : undefined);

/** New Business Relationship Owners: a user of the company, whose account is linked, or one or many names. Nobody gets into the directory twice. */
export function AddOwners({ onClose, onDone }: { onClose: () => void; /** The ids of all people that can be chosen now, in the order they were entered */ onDone: (ids: string[]) => void | Promise<void> }) {
  const { data: me } = useMe(); const toast = useToast(); const { data: d, error, mutate } = useApi<People>("/performance/directory");
  const [way, setWay] = useState<"user" | "new">("user"); const [who, setWho] = useState(""); const [t, setT] = useState(""); const [link, setLink] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false); const [bad, setBad] = useState<string[]>([]); const [gone, setGone] = useState<(Known & { userId?: string })[]>([]);
  const names = [...new Map(t.split(/[\n;,]+/).map((x) => x.trim().replace(/\s+/g, " ")).filter((x) => x.length > 1).reverse().map((x) => [ownerKey(x), x])).values()].reverse();
  const clear = () => { setBad([]); setGone([]); };
  // A name alone never links an account, because the link shows that person their figures. It is offered.
  const offers = names.flatMap((name) => { const l = (d?.users ?? []).filter((u) => !u.linked && ownerKey(u.name) === ownerKey(name)); return l.length === 1 ? [{ key: ownerKey(name), user: l[0] }] : []; });

  /** The id of this person in the directory, new or known. Null when somebody has to decide first. */
  const put = async (name: string, userId?: string): Promise<{ id: string } | { gone: Known & { userId?: string } }> => {
    const mine = userId && d?.items.find((o) => o.user?.id === userId); let twin: Known | undefined = mine || undefined;
    if (!twin) try { return { id: (await post<{ id: string }>("/performance/owners", { name, ...(userId ? { userId } : {}) })).id }; } catch (e) { twin = sameOwner(e); if (!twin) throw e; }
    if (!mine && userId && d?.items.find((o) => o.id === twin.id)?.user) throw new Error("Another person with this name is in the directory, linked to a different account. Add this one there under a name that tells them apart.");
    if (!twin.active) return { gone: { id: twin.id, name: twin.name, active: false, userId: mine ? undefined : userId } };
    if (!mine && userId) await patch(`/performance/owners/${twin.id}`, { userId });
    return { id: twin.id };
  };
  const run = async (list: { name: string; userId?: string }[]) => {
    setBusy(true); clear(); const ids: string[] = [], no: string[] = [], left: string[] = [], old: typeof gone = [];
    for (const x of list) try { const r = await put(x.name, x.userId); if ("id" in r) ids.push(r.id); else { old.push(r.gone); left.push(x.name); } } catch (e) { no.push(`${x.name}: ${e instanceof ApiError || !(e instanceof Error) ? errorText(e) : e.message}`); left.push(x.name); }
    if (ids.length) { toast({ tone: "ok", text: ids.length === 1 ? "Relationship owner ready to choose" : `${ids.length} relationship owners ready to choose` }); await onDone(ids); }
    setBusy(false); if (!left.length) return onClose(); void mutate(); setBad(no); setGone(old); if (way === "new") setT(left.join("\n"));
  };
  const back = async (o: (typeof gone)[number]) => {
    setBusy(true); setBad([]);
    try { await post(`/performance/owners/${o.id}/status`, { active: true }); if (o.userId) await patch(`/performance/owners/${o.id}`, { userId: o.userId }); await onDone([o.id]); const rest = gone.filter((x) => x.id !== o.id); setGone(rest); setT(names.filter((n) => ownerKey(n) !== ownerKey(o.name)).join("\n")); if (!rest.length && (way === "user" || names.length < 2)) return onClose(); void mutate(); } catch (e) { setBad([`${o.name}: ${errorText(e)}`]); }
    setBusy(false);
  };
  const user = d?.users.find((u) => u.id === who); const list = way === "user" ? (user ? [{ name: user.name, userId: user.id }] : []) : names.map((name) => ({ name, userId: offers.some((o) => o.key === ownerKey(name)) ? link[ownerKey(name)] : undefined }));
  return <Modal open onClose={onClose} title="Add relationship owner" text="Can be chosen in every bid and client form as soon as the person is added." icon={UserRoundPlus} tone="#1d4ed8" footer={<><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="button" disabled={!list.length} loading={busy} onClick={() => void run(list)}>{list.length > 1 ? `Add ${list.length}` : "Add"}</Button></>}>
    <div className="space-y-4">
      <div role="radiogroup" aria-label="Who is it?" className="grid grid-cols-2 gap-1 rounded-xl border bg-(--surface-2) p-1 text-sm font-semibold">{([["user", "Existing user"], ["new", "New person"]] as const).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={way === k} disabled={busy} onClick={() => { setWay(k); clear(); }} className={cx("rounded-lg px-3 py-2", way === k ? "bg-(--accent) text-(--accent-ink)" : "muted hover:text-(--text)")}>{l}</button>)}</div>
      {way === "user" ? (error && !d ? <div role="alert" className="flex flex-wrap items-center gap-3 text-sm"><span className="min-w-0 flex-1 text-(--bad)">{errorText(error)}</span><Button type="button" size="sm" variant="outline" onClick={() => void mutate()}>Try again</Button></div> : !d ? <Skeleton className="h-20" /> :
        <Field label="User account" hint="The account is linked, so this person sees their own business figures. Role and rights stay as they are."><One label="User account" placeholder="Choose a user" empty="No active users" disabled={busy} options={d.users.map((u) => ({ value: u.id, label: u.name, hint: u.linked ? "In the directory" : u.email }))} value={who} onChange={(v) => { setWho(v); clear(); }} /></Field>) :
        <Field label="Names" hint="For people without a user account. One or many: each name on its own line, or separated by commas."><Textarea autoFocus className="min-h-28" disabled={busy} value={t} onChange={(e) => { setT(e.target.value); clear(); }} /></Field>}
      {way === "new" && offers.map(({ key, user: u }) => <div key={key} className="flex flex-wrap items-center gap-3 rounded-xl border p-3 text-sm"><span className="min-w-0 flex-1"><b data-no-translate>{u.name}</b> <span>has a user account</span><span className="block break-all text-xs muted" data-no-translate>{u.email}</span></span><Button type="button" size="sm" variant={link[key] ? "primary" : "outline"} aria-pressed={!!link[key]} icon={<Link2 className="size-3.5" />} onClick={() => setLink({ ...link, [key]: link[key] ? "" : u.id })}>{link[key] ? "Account linked" : "Link this account"}</Button></div>)}
      {gone.map((o) => <div key={o.id} role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border p-3 text-sm"><span className="min-w-0 flex-1"><b data-no-translate>{o.name}</b> <span>is in the directory already, but archived.</span></span>{canDo(me, "rp_owners", "manage") ? <Button type="button" size="sm" variant="outline" loading={busy} icon={<ArchiveRestore className="size-3.5" />} onClick={() => void back(o)}>Bring back</Button> : <span className="text-xs muted">Ask a Super Admin to bring this person back.</span>}</div>)}
      {bad.map((x) => <p key={x} role="alert" className="text-sm text-(--bad)">{x}</p>)}
    </div></Modal>;
}
