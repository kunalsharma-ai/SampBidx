"use client";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Archive, CheckCircle2, Trash2 } from "lucide-react";
import { phraseMatches, type ImpactLine, type RecordImpact, type RecordKind } from "@sampbidx/core";
import { Button, Field, Input, Modal, Select, Skeleton, Textarea, errorText, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { cx, numLocale } from "@/lib/format";
import { useApi, useMe } from "@/lib/hooks";
import { useRefresh } from "./refresh";
import { ARCHIVE_TEXT, many, mayPurge, one } from "./rights";

interface Preview { items: { id: string; name: string; ref: string | null; detail: string | null; problem: string | null }[]; missing: number; allowed: number; impact: RecordImpact; phrase: string; password: boolean; bids: number; problem: string | null }
interface Changed { done: number; results: { id: string; name: string; ok: boolean; message?: string }[] }
type Props = { kind: RecordKind; ids: string[]; onClose: () => void; /** Called once, after the window has done something */ onDone: () => void };

const Count = ({ kind, n }: { kind: RecordKind; n: number }) => <><b className="tabular-nums">{n}</b> <span>{n === 1 ? one(kind) : many(kind)}</span></>;

/** At the top of the application, so that the theme applies, and outside the page it was opened from: glass bars and cards would cut it off, and a click inside must not reach the row behind it. */
const Above = ({ children }: { children: ReactNode }) => createPortal(<div onClick={(e) => e.stopPropagation()}>{children}</div>, document.querySelector(".ws-app") ?? document.body);

/** For records in use: the choice between the archive and permanent deletion. */
export function RemoveDialog({ kind, ids, onClose, onDone }: Props) {
  const { data: me } = useMe(); const toast = useToast(); const refresh = useRefresh(); const purge = mayPurge(me);
  const [p, setP] = useState<Preview | null>(null); const [failed, setFailed] = useState(""); const [forGood, setForGood] = useState(false); const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false); const [refused, setRefused] = useState<Changed["results"]>([]); const [next, setNext] = useState<string[] | null>(null); const [changed, setChanged] = useState(false);
  const key = ids.join();
  useEffect(() => { let on = true; post<Preview>("/records/preview", { kind, ids: key.split(","), action: "archive" }).then((x) => on && setP(x), (e) => on && setFailed(errorText(e))); return () => { on = false; }; }, [kind, key]);
  const close = () => { if (changed) onDone(); onClose(); };
  const go = async () => {
    setBusy(true);
    try {
      const r = await post<Changed>("/records/archive", { kind, ids: p!.items.filter((i) => !i.problem).map((i) => i.id), reason: reason.trim() || undefined });
      const bad = r.results.filter((x) => !x.ok), done = r.results.filter((x) => x.ok).map((x) => x.id);
      if (done.length) { setChanged(true); refresh(); }
      if (forGood && done.length) return setNext(done);
      if (done.length) toast({ tone: bad.length ? "info" : "ok", text: bad.length ? `${done.length} archived, ${bad.length} not` : "Archived. You can restore it under Archived." });
      if (bad.length) return setRefused(bad);
      onDone(); onClose();
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(false); }
  };
  if (next) return <DeleteDialog kind={kind} ids={next} reason={reason} moved onClose={() => { onDone(); onClose(); }} onDone={() => undefined} />;
  const blocked = p?.items.filter((i) => i.problem) ?? [], ok = p?.allowed ?? 0;
  const choice = (good: boolean, Icon: typeof Archive, title: string, text: ReactNode, off = false) => (
    <button type="button" role="radio" aria-checked={forGood === good} disabled={off} onClick={() => setForGood(good)} className={cx("flex w-full items-start gap-3 rounded-2xl border-2 p-4 text-start transition disabled:cursor-not-allowed disabled:opacity-55", forGood === good ? (good ? "border-(--bad)! bg-[color-mix(in_oklab,var(--bad)_7%,transparent)]" : "border-(--accent)! bg-(--surface-2)") : "hover:bg-(--surface-2)")}>
      <span className={cx("grid size-10 shrink-0 place-items-center rounded-xl text-white", good ? "bg-(--bad)" : "bg-(--accent)")}><Icon className="size-5" /></span>
      <span className="min-w-0"><b className="block">{title}</b><span className="mt-0.5 block text-sm muted">{text}</span></span>
    </button>
  );
  return (
    <Above><Modal open onClose={close} title="Archive or delete" footer={refused.length ? <Button onClick={close}>Close</Button> : <><Button variant="ghost" onClick={close}>Cancel</Button><Button variant={forGood ? "danger" : "primary"} disabled={!ok} loading={busy} icon={forGood ? <Trash2 className="size-4" /> : <Archive className="size-4" />} onClick={go}>{forGood ? "Continue to delete" : "Move to archive"}</Button></>}>
      {failed ? <p className="text-sm text-(--bad)">{failed}</p> : !p ? <Skeleton className="h-56" /> : refused.length ? <Problems title="Not archived" items={refused.map((r) => ({ id: r.id, name: r.name, problem: r.message ?? "" }))} /> : (
        <div className="space-y-4">
          <Chosen kind={kind} items={p.items.filter((i) => !i.problem)} />
          {blocked.length > 0 && <Problems title="Stays as it is" items={blocked} />}
          {p.missing > 0 && <p className="text-xs muted"><span>No longer there or not visible to you:</span> <b>{p.missing}</b></p>}
          {ok > 0 && <><div role="radiogroup" aria-label="Archive or delete" className="space-y-3">
            {choice(false, Archive, "Move to archive", <><span>{ARCHIVE_TEXT[kind] ?? "It leaves every list."}</span> <span>You can restore it at any time.</span></>)}
            {choice(true, Trash2, "Delete permanently", purge ? "It goes to the archive first. Then you see exactly what is deleted with it and confirm. This cannot be undone." : "Your account does not have the right “Permanent Delete”. A Super Admin can give it to you.", !purge)}
            </div>
            {!forGood && <Field label="Reason" hint="Optional, kept in the activity log"><Textarea className="min-h-16" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>}</>}
        </div>)}
    </Modal></Above>
  );
}

/** For records in the archive: what would go, what stays, and the typed confirmation. */
export function DeleteDialog({ kind, ids, reason: given = "", moved, onClose, onDone }: Props & { reason?: string; /** They were archived a moment ago, in the step before */ moved?: boolean }) {
  const toast = useToast(); const refresh = useRefresh(); const { data: me } = useMe();
  const [p, setP] = useState<Preview | null>(null); const [failed, setFailed] = useState(""); const [heir, setHeir] = useState(""); const [bids, setBids] = useState(false);
  const [reason, setReason] = useState(given); const [typed, setTyped] = useState(""); const [password, setPassword] = useState(""); const [busy, setBusy] = useState(false); const [wrong, setWrong] = useState<Record<string, string>>({});
  const { data: people } = useApi<{ items: { id: string; name: string; email: string }[] }>(kind === "user" ? "/org/users?view=active&pageSize=100" : null);
  const key = ids.join();
  const look = useCallback(async () => { try { setP(await post<Preview>("/records/preview", { kind, ids: key.split(","), action: "delete", handOverTo: heir || null })); setFailed(""); } catch (e) { setFailed(errorText(e)); } }, [kind, key, heir]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void look(); }, [look]);
  const go = async () => {
    setBusy(true); setWrong({});
    try {
      const r = await post<{ deleted: number }>("/records/delete", { kind, ids: p!.items.filter((i) => !i.problem).map((i) => i.id), confirm: typed, reason: reason.trim(), ...(p!.password ? { password } : {}), withBids: bids, handOverTo: heir || null });
      toast({ tone: "ok", text: r.deleted === 1 ? "Deleted permanently" : `${r.deleted} deleted permanently` }); refresh(); onDone(); onClose();
    } catch (e) { const f = (e as { fields?: { path: string; message: string }[] }).fields ?? []; setWrong(Object.fromEntries(f.map((x) => [x.path, x.message]))); toast({ tone: "bad", text: e instanceof Error ? e.message : errorText(e) }); setBusy(false); }
  };
  const blocked = p?.items.filter((i) => i.problem) ?? [], ok = !!p?.allowed && !p.problem;
  const ready = ok && phraseMatches(typed, p.phrase) && reason.trim().length >= 3 && (!p.password || !!password) && (!p.bids || bids);
  return (
    <Above><Modal open wide onClose={onClose} title="Delete permanently" footer={<><Button variant="ghost" onClick={onClose}>{moved ? "Keep in the archive" : "Cancel"}</Button><Button variant="danger" icon={<Trash2 className="size-4" />} disabled={!ready} loading={busy} onClick={go}>Delete permanently</Button></>}>
      {failed ? <p className="text-sm text-(--bad)">{failed}</p> : !p ? <Skeleton className="h-72" /> : (
        <div className="space-y-5">
          {moved && <p className="flex items-center gap-2 rounded-xl bg-(--surface-2) px-4 py-2.5 text-sm"><CheckCircle2 className="size-4 shrink-0 text-(--ok)" /><span>Moved to the archive. Nothing is deleted yet.</span></p>}
          {!!p.allowed && <Chosen kind={kind} items={p.items.filter((i) => !i.problem)} />}
          {blocked.length > 0 && <Problems title="Cannot be deleted" items={blocked} />}
          {p.problem && <p role="alert" className="rounded-xl border border-(--bad)! p-3 text-sm">{p.problem}</p>}
          {ok && <>
            {kind === "user" && <Field label="Who takes over the open work?" hint="Open bids, follow-ups and tasks go to this person"><Select value={heir} onChange={(e) => setHeir(e.target.value)}><option value="">Nobody in particular</option>{(people?.items ?? []).filter((x) => !ids.includes(x.id)).map((x) => <option key={x.id} value={x.id} data-no-translate>{x.name} ({x.email})</option>)}</Select></Field>}
            <div className="grid gap-4 sm:grid-cols-2">
              <Lines title="Deleted with it" tone="var(--bad)" lines={p.impact.removed} empty="Nothing else is deleted." />
              <Lines title="Stays, without the link" tone="var(--ok)" lines={p.impact.kept} empty="No other record refers to it." />
            </div>
            {p.impact.notes.length > 0 && <ul className="list-disc space-y-1 ps-5 text-sm muted">{p.impact.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
            {p.bids > 0 && <label className="flex items-start gap-3 rounded-2xl border-2 border-(--bad)! p-4 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-(--bad)" checked={bids} onChange={(e) => setBids(e.target.checked)} /><span><b>Delete the bids too</b> <b className="tabular-nums">({p.bids})</b><span className="mt-0.5 block muted">Bids cannot exist without their client. If you want to keep them, leave the client in the archive.</span></span></label>}
            <div className="space-y-4 rounded-2xl border bg-(--surface-2) p-4">
              <p className="flex items-center gap-2 text-sm font-bold text-(--bad)"><AlertTriangle className="size-4 shrink-0" />This cannot be undone.</p>
              <Field label="Reason" hint="Kept in the activity log" error={wrong.reason}><Input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} /></Field>
              <Field label="Type this to confirm" error={wrong.confirm}><><code className="mb-2 block w-fit max-w-full break-words rounded-lg border bg-(--surface-solid) px-2.5 py-1 text-sm font-bold" data-no-translate>{p.phrase}</code><Input aria-label="Type this to confirm" autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} /></></Field>
              {p.password && <Field label="Your password" error={wrong.password}><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>}
            </div>
            <p className="text-xs muted"><span>The activity log keeps who deleted what, when and why.</span>{me && <> <span>Your name is recorded:</span> <span data-no-translate>{me.name}</span></>}</p>
          </>}
        </div>)}
    </Modal></Above>
  );
}

function Chosen({ kind, items }: { kind: RecordKind; items: Preview["items"] }) {
  if (!items.length) return null;
  if (items.length === 1) return <div className="rounded-2xl border p-4"><b className="break-words" data-no-translate>{items[0].name}</b><div className="text-xs muted" data-no-translate>{[items[0].ref, items[0].detail].filter(Boolean).join(" · ")}</div></div>;
  return <div className="rounded-2xl border p-4 text-sm"><Count kind={kind} n={items.length} /><ul className="scroll-thin mt-2 max-h-36 space-y-1 overflow-y-auto">{items.map((i) => <li key={i.id} className="flex gap-2" data-no-translate>{i.ref && kind !== "user" && <span className="shrink-0 font-mono text-xs leading-5 muted">{i.ref}</span>}<span className="min-w-0 break-words">{i.name}</span></li>)}</ul></div>;
}
function Problems({ title, items }: { title: string; items: { id: string; name: string; problem: string | null }[] }) {
  return <div role="alert" className="rounded-2xl border border-(--warn)! p-4 text-sm"><b>{title}</b><ul className="scroll-thin mt-1.5 max-h-36 space-y-1.5 overflow-y-auto">{items.map((i) => <li key={i.id}><span className="font-semibold" data-no-translate>{i.name}</span><span className="block muted">{i.problem}</span></li>)}</ul></div>;
}
function Lines({ title, tone, lines, empty }: { title: string; tone: string; lines: ImpactLine[]; empty: string }) {
  return <section className="rounded-2xl border p-4"><h3 className="mb-2 flex items-center gap-2 text-sm font-bold"><span aria-hidden className="size-2.5 rounded-full" style={{ background: tone }} /><span>{title}</span></h3>{!lines.length ? <p className="text-sm muted">{empty}</p> : <ul className="space-y-1 text-sm">{lines.map((l) => <li key={l.what} className="flex justify-between gap-3"><span>{l.what}</span><b className="tabular-nums">{l.count.toLocaleString(numLocale())}</b></li>)}</ul>}</section>;
}
