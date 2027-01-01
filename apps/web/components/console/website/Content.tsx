"use client";
import { useEffect, useRef, useState } from "react";
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, ArrowUpRight, Copy, EyeOff, FilePlus2, Globe, GripVertical, Pencil, RotateCcw, Search, ThumbsDown, ThumbsUp, Trash2, Undo2 } from "lucide-react";
import { SITE_KINDS, siteKind, type SiteData, type SiteProblem } from "@sampbidx/core";
import { Badge, Button, Empty, Input, Modal, Select, Skeleton, errorText, useToast } from "@/components/ui";
import { ApiError, api, del, post, put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cx, fmtDateTime } from "@/lib/format";
import { SiteForm } from "./Fields";
import { SITE_API, type Entry, type EntryRow, type Options, type Overview } from "./types";

const GROUPS = [["content", "Pages"], ["support", "Help and support"], ["commercial", "Commercial"], ["config", "Menu and more"]] as const;
const SHOW = [["open", "Active"], ["PUBLISHED", "Published"], ["DRAFT", "Drafts"], ["ARCHIVED", "Archived"]] as const;

/** Opens the website with everything that is not published yet. The window opens at once, so no browser blocks it. */
export async function openPreview(page = "/") {
  const w = window.open("about:blank", "_blank");
  try { const { url } = await api<{ url: string }>(`${SITE_API}/preview`); const at = new URL(url); at.searchParams.set("to", page); if (w) w.location.href = at.href; }
  catch (e) { w?.close(); throw e; }
}

export function State({ e }: { e: Pick<EntryRow, "status" | "changed" | "hidden"> }) {
  return <span className="inline-flex flex-wrap gap-1.5">{e.status === "PUBLISHED" ? <Badge tone="ok">Published</Badge> : e.status === "ARCHIVED" ? <Badge>Archived</Badge> : <Badge tone="warn">Draft</Badge>}{e.status === "PUBLISHED" && e.changed && <Badge tone="info">Changes not published</Badge>}{e.hidden && e.status !== "ARCHIVED" && <Badge tone="warn">Hidden: feature is off</Badge>}</span>;
}

export function Content({ kind, onKind, overview, refresh, first }: { first?: string | null; kind: string; onKind: (k: string) => void; overview?: Overview; refresh: () => void }) {
  const k = siteKind(kind) ?? SITE_KINDS[0], toast = useToast();
  const { data, mutate, isLoading } = useApi<EntryRow[]>(`${SITE_API}/entries?kind=${k.key}`, { keepPreviousData: false }), { data: options, mutate: again } = useApi<Options>(`${SITE_API}/options`);
  const [q, setQ] = useState(""), [show, setShow] = useState<(typeof SHOW)[number][0]>("open"), [edit, setEdit] = useState<string | null>(first ?? null), [held, setHeld] = useState<string | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => { setQ(""); setShow("open"); }, [k.key]);
  const find = q.trim().toLowerCase(), all = data ?? [], rows = all.filter((e) => (show === "open" ? e.status !== "ARCHIVED" : e.status === show) && (!find || e.title.toLowerCase().includes(find)));
  const sortable = !find && show === "open", done = () => { void mutate(); void again(); refresh(); };
  const order = async (ids: string[]) => {
    if (busy) return; setBusy(true);
    const next = [...ids.map((i) => all.find((e) => e.id === i)!), ...all.filter((e) => !ids.includes(e.id))];
    try { await mutate(next, false); await put(`${SITE_API}/order`, { kind: k.key, ids: next.map((e) => e.id) }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); void mutate(); } finally { setBusy(false); }
  };
  const move = (i: number, to: number) => { if (to < 0 || to >= rows.length || i === to) return; const ids = rows.map((r) => r.id); ids.splice(to, 0, ...ids.splice(i, 1)); void order(ids); };
  const inName = (key: string) => options?.refs.find((r) => r.key === key)?.title ?? k.fields.flatMap((f) => f.choices ?? []).find(([c]) => c === key)?.[1] ?? "";
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <div className="lg:hidden"><Select aria-label="Kind of content" value={k.key} onChange={(e) => onKind(e.target.value)}>{SITE_KINDS.map((x) => <option key={x.key} value={x.key}>{x.many}</option>)}</Select></div>
      <nav aria-label="Kinds of content" className="card sticky top-20 hidden p-3 lg:block">
        {GROUPS.map(([g, name]) => { const of = SITE_KINDS.filter((x) => x.group === g); return of.length > 0 && <div key={g} className="mb-3 last:mb-0"><div className="px-2.5 pb-1 text-xs font-bold muted">{name}</div>{of.map((x) => { const c = overview?.kinds.find((o) => o.key === x.key); return <button key={x.key} type="button" aria-current={x.key === k.key ? "page" : undefined} onClick={() => onKind(x.key)} className={cx("flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition hover:bg-(--surface-2)", x.key === k.key && "bg-(--accent)/14 font-bold")}><span className="min-w-0 flex-1">{x.many}</span>{c && (c.drafts > 0 || c.changed > 0) && <i className="size-2 rounded-full bg-(--warn)" title="Something is not published" />}<span className="text-xs tabular-nums muted">{c?.published ?? ""}</span></button>; })}</div>; })}
      </nav>
      <section className="min-w-0 space-y-4">
        <div className="card flex flex-wrap items-center gap-3 p-5"><div className="min-w-0 flex-1 basis-64"><h2 className="text-lg font-extrabold">{k.many}</h2><p className="text-sm muted">{k.text}</p></div><Button variant="outline" icon={<ArrowUpRight className="size-4" />} onClick={() => openPreview(k.page).catch((e) => toast({ tone: "bad", text: errorText(e) }))}>Preview page</Button><Button icon={<FilePlus2 className="size-4" />} onClick={() => setEdit("new")}>Add</Button></div>
        <div className="flex flex-wrap items-center gap-3"><div className="relative min-w-0 flex-1 basis-56"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 muted" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by title" aria-label="Search by title" className="pl-9!" /></div><div className="w-40"><Select aria-label="Which entries" value={show} onChange={(e) => setShow(e.target.value as typeof show)}>{SHOW.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</Select></div></div>
        {isLoading && !data ? <Skeleton className="h-72" /> : !rows.length ? <div className="card"><Empty icon={<Globe className="size-7" />} title={find ? "Nothing found" : "Nothing here"} text={find ? "Try another word." : "Entries you add stay invisible until you publish them."} /></div> : (
          <ul className="card divide-y overflow-hidden">
            {rows.map((e, i) => (
              <li key={e.id} draggable={sortable && !busy} onDragStart={(ev) => { setHeld(e.id); ev.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => setHeld(null)} onDragOver={(ev) => held && ev.preventDefault()} onDrop={(ev) => { ev.preventDefault(); const from = rows.findIndex((r) => r.id === held); setHeld(null); if (from >= 0) move(from, i); }} className={cx("flex items-center gap-3 px-3 py-2.5 transition hover:bg-(--surface-2)/60 sm:px-4", held === e.id && "opacity-40")}>
                {sortable && <><GripVertical className="hidden size-4 shrink-0 cursor-grab muted sm:block" aria-hidden /><span className="flex shrink-0 flex-col"><button type="button" disabled={!i || busy} aria-label={`Move ${e.title} up`} onClick={() => move(i, i - 1)} className="rounded p-0.5 hover:bg-(--surface-2) disabled:opacity-25"><ArrowUp className="size-3.5" /></button><button type="button" disabled={i === rows.length - 1 || busy} aria-label={`Move ${e.title} down`} onClick={() => move(i, i + 1)} className="rounded p-0.5 hover:bg-(--surface-2) disabled:opacity-25"><ArrowDown className="size-3.5" /></button></span></>}
                {e.image && <img src={e.image} alt="" loading="lazy" className="hidden h-11 w-17 shrink-0 rounded-md object-contain sm:block" />}
                <button type="button" onClick={() => setEdit(e.id)} className="min-w-0 flex-1 text-left"><span className="block truncate font-semibold">{e.title || "Without a title"}</span><span className="flex flex-wrap items-center gap-x-3 text-xs muted">{e.in && inName(e.in) && <span>{inName(e.in)}</span>}{e.by && <span>{e.by}, {fmtDateTime(e.updatedAt)}</span>}{e.yes !== undefined && (e.yes > 0 || !!e.no) && <span className="inline-flex items-center gap-1"><ThumbsUp className="size-3" />{e.yes}<ThumbsDown className="ml-1 size-3" />{e.no}</span>}</span></button>
                <State e={e} /><Button size="sm" variant="ghost" aria-label={`Edit ${e.title}`} onClick={() => setEdit(e.id)}><Pencil className="size-4" /></Button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {edit && <Editor key={edit} id={edit === "new" ? null : edit} kind={k.key} options={options} onClose={() => setEdit(null)} onSaved={done} onOpen={setEdit} />}
    </div>
  );
}

function Editor({ id, kind, options, onClose, onSaved, onOpen }: { id: string | null; kind: string; options?: Options; onClose: () => void; onSaved: () => void; onOpen: (id: string) => void }) {
  const k = siteKind(kind)!, toast = useToast(), { data: e, mutate, error } = useApi<Entry>(id ? `${SITE_API}/entries/${id}` : null, { keepPreviousData: false, revalidateIfStale: true, dedupingInterval: 0 });
  const [d, setD] = useState<SiteData | null>(id ? null : Object.fromEntries(k.fields.filter((f) => f.type === "date").map((f) => [f.key, new Date().toISOString().slice(0, 10)]))), [bad, setBad] = useState<SiteProblem[]>([]), [busy, setBusy] = useState(""), [sure, setSure] = useState<"" | "close" | "delete" | "reset">("");
  const from = useRef(""), [form, setForm] = useState(0);
  const take = (x: Entry) => { setD(x.data); from.current = JSON.stringify(x.data); setBad([]); setForm((n) => n + 1); };
  // The form follows the server until somebody types; after that only a deliberate action replaces it.
  useEffect(() => { if (e && !d) take(e); }, [e]); // eslint-disable-line react-hooks/exhaustive-deps
  const typed = !!d && (id ? JSON.stringify(d) !== from.current : Object.keys(d).some((x) => k.fields.find((f) => f.key === x)?.type !== "date"));
  const run = async (name: string, f: () => Promise<void>) => { setBusy(name); setBad([]); try { await f(); } catch (x) { const p = x instanceof ApiError ? x.fields : []; setBad(p); toast({ tone: "bad", text: p.length > 0 ? "Some fields need your attention. They are marked in red." : errorText(x) }); } finally { setBusy(""); setSure(""); } };
  const save = (publish: boolean) => run(publish ? "publish" : "save", async () => {
    const r = id ? await put<Entry>(`${SITE_API}/entries/${id}`, { data: d, publish, updatedAt: e?.updatedAt }) : await post<Entry>(`${SITE_API}/entries`, { kind, data: d, publish });
    toast({ tone: "ok", text: publish ? "Published. The website shows it now." : "Draft saved. The website has not changed." }); onSaved();
    if (id) { await mutate(r, false); take(r); } else onOpen(r.id);
    if (publish) onClose();
  });
  const act = (a: string, text: string, close = false) => run(a, async () => { const r = await post<Entry>(`${SITE_API}/entries/${id}/${a}`); toast({ tone: "ok", text }); onSaved(); if (a === "duplicate") { onOpen(r.id); return; } await mutate(r, false); take(r); if (close) onClose(); });
  const drop = () => run("delete", async () => { await del(`${SITE_API}/entries/${id}`); toast({ tone: "ok", text: "Deleted" }); onSaved(); onClose(); });
  const gone = e?.status === "ARCHIVED", leave = () => (typed ? setSure("close") : onClose());
  return (
    <>
      <Modal open onClose={leave} wide icon={Pencil} title={id ? (e ? e.title || k.one : k.one) : `Add: ${k.one}`} text={id ? k.one : "It stays invisible until you publish it."}
        footer={!d ? undefined : gone ? <><Button variant="danger" className="mr-auto" disabled={e.builtin} title={e.builtin ? "Content that came with SampBidx stays in the archive" : undefined} icon={<Trash2 className="size-4" />} onClick={() => setSure("delete")}>Delete for good</Button><Button loading={busy === "restore"} icon={<ArchiveRestore className="size-4" />} onClick={() => act("restore", "Restored as a draft")}>Restore</Button></> : <>
          {id && <div className="mr-auto flex flex-wrap gap-1">{e?.status === "PUBLISHED" && <Button variant="ghost" size="sm" loading={busy === "unpublish"} icon={<EyeOff className="size-4" />} onClick={() => act("unpublish", "Taken off the website")}>Unpublish</Button>}<Button variant="ghost" size="sm" loading={busy === "archive"} icon={<Archive className="size-4" />} onClick={() => act("archive", "Archived", true)}>Archive</Button><Button variant="ghost" size="sm" loading={busy === "duplicate"} icon={<Copy className="size-4" />} onClick={() => act("duplicate", "Copied as a draft")}>Copy</Button>{e?.changed && e.status === "PUBLISHED" && <Button variant="ghost" size="sm" loading={busy === "discard"} icon={<Undo2 className="size-4" />} onClick={() => act("discard", "Back to the published version")}>Drop changes</Button>}{e?.builtin && e.edited && <Button variant="ghost" size="sm" icon={<RotateCcw className="size-4" />} onClick={() => setSure("reset")}>Original</Button>}</div>}
          <Button variant="outline" disabled={!!busy} loading={busy === "save"} onClick={() => save(false)}>Save draft</Button><Button disabled={!!busy} loading={busy === "publish"} icon={<Globe className="size-4" />} onClick={() => save(true)}>Publish</Button></>}>
        {error ? <p className="text-(--bad)">{errorText(error)}</p> : !d ? <Skeleton className="h-72" /> : <>
          {e && <div className="mb-4 flex flex-wrap items-center gap-3 text-xs muted"><State e={e} />{e.by && <span>Changed by {e.by}, {fmtDateTime(e.updatedAt)}</span>}</div>}
          <fieldset disabled={gone} className={cx(gone && "opacity-60")}><SiteForm key={form} fields={k.fields} data={d} onChange={setD} problems={bad} options={options} /></fieldset>
          {!!e?.comments.length && <div className="mt-6 border-t pt-4"><h3 className="mb-2 font-bold">What readers wrote</h3><ul className="space-y-2 text-sm">{e.comments.map((c, i) => <li key={i} className="flex gap-2">{c.helpful ? <ThumbsUp className="mt-0.5 size-4 shrink-0 text-(--ok)" /> : <ThumbsDown className="mt-0.5 size-4 shrink-0 text-(--warn)" />}<span><span data-no-translate>{c.comment}</span> <span className="muted">{fmtDateTime(c.createdAt)}</span></span></li>)}</ul></div>}
        </>}
      </Modal>
      <Modal open={!!sure} onClose={() => setSure("")} title={sure === "close" ? "Close without saving?" : sure === "delete" ? "Delete this entry for good?" : "Go back to the original text?"} footer={<><Button variant="outline" onClick={() => setSure("")}>{sure === "close" ? "Keep editing" : "Cancel"}</Button><Button variant="danger" loading={!!busy} onClick={() => (sure === "close" ? onClose() : sure === "delete" ? drop() : act("reset", "The original text is back"))}>{sure === "close" ? "Close" : sure === "delete" ? "Delete" : "Use original"}</Button></>}>
        <p>{sure === "close" ? "What you typed since the last save will be lost." : sure === "delete" ? "This cannot be undone." : e?.status === "PUBLISHED" ? "Your text is replaced by the one that came with SampBidx, also on the website." : "Your text is replaced by the one that came with SampBidx."}</p>
      </Modal>
    </>
  );
}
