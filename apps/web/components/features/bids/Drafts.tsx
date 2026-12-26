"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { mutate as refresh } from "swr";
import { CheckCircle2, FilePenLine, Trash2 } from "lucide-react";
import { Button, Modal } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { api, del, put } from "@/lib/api";
import { fmtDateTime, timeAgo } from "@/lib/format";
import { useAct } from "../ops/bits";
import { CompanyName } from "@/components/features/logos/Mark";

const LIST = "/bid-form/drafts";
/** crypto.randomUUID needs https; a test server in the office may not have it. */
const newId = () => { const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128; const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join(""); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; };

type Saver = { id: string; ready: boolean; lost: boolean; savedAt: Date | null; failed: boolean; pause: () => Promise<void>; resume: () => void; done: () => void };
/**
 * Keeps what is typed in the new bid form on the server, a second after every change and when the page is left.
 * Nothing is saved before the person has done something, so looking at the form leaves no draft behind.
 */
export function useBidDraft<T>({ id: opened, from, ready: filled, value, title, client, onOpen, onSaved }: { id: string | null; from: string | null; ready: boolean; value: T; title: string; client: string | null; onOpen: (v: T) => void; onSaved: (id: string) => void }): Saver {
  const [id] = useState(() => opened ?? newId()); const [loaded, setLoaded] = useState(!opened); const [lost, setLost] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null); const [failed, setFailed] = useState(false);
  const ready = loaded && filled; const json = JSON.stringify(value);
  const now = useRef({ json, title, client }); const last = useRef(json); const touched = useRef(false); const stop = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null); const running = useRef<Promise<void>>(Promise.resolve()); const first = useRef(!opened); const open = useRef(onOpen); const told = useRef(onSaved);
  useEffect(() => { now.current = { json, title, client }; open.current = onOpen; told.current = onSaved; });

  useEffect(() => {
    if (!opened) return; let gone = false;
    api<{ data: T; updatedAt: string }>(`${LIST}/${opened}`).then((d) => { if (gone) return; open.current(d.data); setSavedAt(new Date(d.updatedAt)); setLoaded(true); }).catch(() => { if (!gone) setLost(true); });
    return () => { gone = true; };
  }, [opened]);
  useEffect(() => {
    const on = () => { touched.current = true; };
    window.addEventListener("keydown", on, true); window.addEventListener("pointerdown", on, true);
    return () => { window.removeEventListener("keydown", on, true); window.removeEventListener("pointerdown", on, true); };
  }, []);

  const save = useCallback(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    running.current = running.current.then(async () => {
      const v = now.current; if (stop.current || v.json === last.current) return;
      try {
        await put(`${LIST}/${id}`, { title: v.title.trim().slice(0, 200) || null, client: v.client, data: JSON.parse(v.json) }); last.current = v.json; setSavedAt(new Date()); setFailed(false); void refresh(LIST);
        if (first.current && !stop.current) { first.current = false; told.current(id); if (location.pathname.endsWith("/bids/new")) history.replaceState(null, "", `${location.pathname}?${new URLSearchParams({ ...(from ? { from } : {}), draft: id })}`); }
      } catch { setFailed(true); if (!stop.current) timer.current = setTimeout(() => save(), 10_000); }
    });
  }, [id, from]);
  useEffect(() => {
    if (!ready || stop.current) return;
    if (!touched.current) { last.current = json; return; }
    if (json === last.current) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(save, 1000);
  }, [json, ready, save]);
  useEffect(() => {
    // The browser may end the page at once, so this request is allowed to outlive it (up to 64 KB, a limit of browsers).
    const leave = () => {
      const v = now.current; if (stop.current || !touched.current || !timer.current || v.json === last.current) return;
      const body = JSON.stringify({ title: v.title.trim().slice(0, 200) || null, client: v.client, data: JSON.parse(v.json) }); clearTimeout(timer.current); timer.current = null;
      void fetch(`/api${LIST}/${id}`, { method: "PUT", credentials: "same-origin", keepalive: new Blob([body]).size < 60_000, headers: { "content-type": "application/json", "x-sbx-csrf": "1" }, body }).then((r) => { if (r.ok) { last.current = v.json; void refresh(LIST); } }).catch(() => undefined);
    };
    const hidden = () => { if (document.visibilityState === "hidden") leave(); };
    window.addEventListener("pagehide", leave); document.addEventListener("visibilitychange", hidden);
    return () => { window.removeEventListener("pagehide", leave); document.removeEventListener("visibilitychange", hidden); leave(); };
  }, [id]);
  return {
    id, ready, lost, savedAt, failed,
    pause: async () => { stop.current = true; if (timer.current) { clearTimeout(timer.current); timer.current = null; } await running.current; },
    resume: () => { stop.current = false; if (now.current.json !== last.current) timer.current = setTimeout(save, 1000); },
    done: () => { stop.current = true; void refresh(LIST); },
  };
}

export function DraftState({ s }: { s: Saver }) {
  if (s.failed) return <span role="status" className="text-(--warn)">The draft could not be saved. Trying again.</span>;
  return s.savedAt ? <span role="status" className="inline-flex items-center gap-1 muted"><CheckCircle2 className="size-3.5 text-(--ok)" /><span>Draft saved</span> <span>{fmtDateTime(s.savedAt.toISOString())}</span></span> : null;
}

type Row = { id: string; title: string | null; client: string | null; createdAt: string; updatedAt: string };
/** Bids that were begun and not created yet. Only their author sees them. */
export function BidDrafts({ base, compact }: { base: string; compact?: boolean }) {
  const { data, mutate } = useApi<Row[]>(LIST); const [ask, setAsk] = useState<Row | null>(null); const [all, setAll] = useState(false); const { act, busy } = useAct();
  if (!data?.length) return null;
  const n = compact ? 2 : 3; const shown = all ? data : data.slice(0, n);
  return (
    <section aria-label="Drafts" className="card mb-4 overflow-hidden">
      <div className="flex items-center gap-2 border-b px-4 py-3 text-sm"><FilePenLine className="size-4 text-(--accent)" /><b>Drafts</b><span className="rounded-full bg-(--surface-2) px-2 text-xs font-semibold">{data.length}</span><span className="text-xs muted">Unfinished bids are saved here by themselves. Only you see them.</span></div>
      <ul className="divide-y">{shown.map((d) => <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 text-sm">
        <div className="min-w-0 flex-1 basis-52"><Link href={`${base}/bids/new?draft=${d.id}`} className="font-semibold hover:text-(--accent)">{d.title ? <span data-no-translate>{d.title}</span> : <span>Bid without a title</span>}</Link><div className="text-xs muted">{d.client && <><CompanyName name={d.client} mark="size-5 text-[0.55rem]" /> · </>}<span>Saved</span> <span>{timeAgo(d.updatedAt)}</span></div></div>
        <Link href={`${base}/bids/new?draft=${d.id}`} className="inline-flex h-8 items-center rounded-(--radius-sm) border bg-(--surface-2) px-3 text-xs font-semibold hover:brightness-95">Continue</Link>
        <Button size="sm" variant="ghost" aria-label="Delete draft" title="Delete draft" icon={<Trash2 className="size-4" />} onClick={() => setAsk(d)} /></li>)}</ul>
      {data.length > n && <button type="button" className="w-full border-t px-4 py-2 text-start text-xs font-semibold text-(--accent)" onClick={() => setAll(!all)}>{all ? "Show fewer" : "Show all drafts"}</button>}
      <Modal open={!!ask} onClose={() => setAsk(null)} title="Delete this draft?" footer={<><Button variant="ghost" onClick={() => setAsk(null)}>Cancel</Button><Button variant="danger" loading={!!busy} onClick={() => act("d", async () => { await del(`${LIST}/${ask!.id}`); setAsk(null); await mutate(); }, "Draft deleted")}>Delete draft</Button></>}><p className="text-sm"><b data-no-translate>{ask?.title}</b> <span>What you entered in it is gone afterwards.</span></p></Modal>
    </section>
  );
}

/**
 * Unsaved changes on a saved bid: they survive another tab of the page, a reload and going back, until they are saved or discarded.
 * They stay in this browser tab only. `base` is what they were made on; when somebody saved something newer they are not brought back.
 */
export function useKept<T>(key: string, base: string) {
  const k = `sbx-unsaved:${key}`;
  const [start] = useState<T | null>(() => { try { const x = JSON.parse(sessionStorage.getItem(k) ?? "null"); return x && x.base === base ? (x.value as T) : null; } catch { return null; } });
  const [restored, setRestored] = useState(start !== null);
  const keep = useCallback((v: T | null) => { try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, JSON.stringify({ base, value: v })); } catch { /* private window: nothing is kept */ } if (v === null) setRestored(false); }, [k, base]);
  return { start, restored, keep };
}
export function Restored({ show, onDiscard }: { show: boolean; onDiscard: () => void }) {
  return show ? <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-(--accent) bg-(--surface-2) px-4 py-2.5 text-sm"><span>Your unsaved changes were brought back. Save them, or discard them.</span><Button size="sm" variant="ghost" onClick={onDiscard}>Discard changes</Button></div> : null;
}
