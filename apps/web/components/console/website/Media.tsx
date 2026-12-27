"use client";
import { useState } from "react";
import { ImageIcon, ImageOff, Trash2, X } from "lucide-react";
import { Badge, Button, DropZone, Empty, Input, Modal, Skeleton, Tabs, errorText, useToast } from "@/components/ui";
import { del, post } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cx } from "@/lib/format";
import { fmtSize, toBase64 } from "@/lib/upload";
import { SITE_API, type Picture } from "./types";

const TYPES = "image/png,image/jpeg,image/webp,image/gif,image/svg+xml", MAX = 4 * 1024 * 1024;
const screens = ["bid-dashboard", "bid-dashboard-dark", "bid-detail", "bid-countries", "bid-pricing", "bid-pdf", "bids", "new-bid", "rfq", "approvals", "submissions", "follow-ups", "clients", "vendor-dashboard", "manager-home", "exec-home", "workload", "work-status", "leaderboard", "analytics", "analytics-dark", "people", "access", "studio", "console"].map((n) => `/site/screens/${n}.webp`);
const drawings = ["prop-bids", "prop-analytics", "prop-time", "prop-team", "prop-clients", "prop-vendors", "prop-plans", "prop-trophy", "prop-security", "prop-settings", "prop-database", "prop-studio", "prop-mail", "prop-bell", "prop-help", "prop-import", "prop-link", "prop-empty", "hero-admin", "hero-member", "hero-super", "hero-console"].map((n) => `/art/${n}.webp`);
/** Pictures that come with SampBidx. */
export const BUILT_IN = [...screens, ...drawings, "/site/hero.webp"];
const nameOf = (u: string) => u.split("/").pop()!.replace(/\.\w+$/, "").replace(/^(prop|hero)-/, "").replace(/-/g, " ");

function useUpload(done: (p: Picture) => void) {
  const toast = useToast(), [busy, setBusy] = useState(false);
  const add = async (files: File[]) => {
    setBusy(true);
    try {
      for (const f of files) {
        if (f.size > MAX) throw new Error(`${f.name} is larger than 4 MB`);
        done(await post<Picture>(`${SITE_API}/media`, { name: f.name, mime: f.type, dataBase64: await toBase64(f) }));
      }
      toast({ tone: "ok", text: files.length > 1 ? "Pictures added" : "Picture added" });
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(false); }
  };
  return { add, busy };
}

const Tile = ({ src, name, on, onClick, children }: { src: string; name: string; on?: boolean; onClick?: () => void; children?: React.ReactNode }) => {
  const pic = <><span className="grid aspect-[8/5] place-items-center overflow-hidden rounded-lg bg-(--surface-2)"><img src={src} alt="" loading="lazy" className="max-h-full max-w-full object-contain" /></span><span className="mt-1.5 block truncate text-xs" data-no-translate>{name}</span></>;
  return <div className={cx("rounded-xl border p-2 transition", on && "border-(--accent) ring-2 ring-(--accent)/40", onClick && "hover:border-(--accent)")}>{onClick ? <button type="button" className="block w-full text-left" aria-pressed={!!on} aria-label={name} onClick={onClick}>{pic}</button> : pic}{children}</div>;
};

/** A field with a picture: shows it, and opens the library to choose another or add one. */
export function PictureField({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex items-center gap-3">
      <button type="button" onClick={() => setOpen(true)} aria-label={`${label}: choose a picture`} className="grid h-20 w-32 shrink-0 place-items-center overflow-hidden rounded-xl border border-dashed bg-(--surface-2) hover:border-(--accent)">{value ? <img src={value} alt="" className="max-h-full max-w-full object-contain" /> : <ImageIcon className="size-6 muted" />}</button>
      <div className="flex min-w-0 flex-col items-start gap-1.5"><Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>{value ? "Change picture" : "Choose picture"}</Button>{value && <button type="button" className="flex items-center gap-1 text-xs muted hover:text-(--text)" onClick={() => onChange("")}><X className="size-3.5" />Remove</button>}</div>
      <Modal open={open} onClose={() => setOpen(false)} title="Choose a picture" icon={ImageIcon} wide><Chooser value={value} onPick={(v) => { onChange(v); setOpen(false); }} /></Modal>
    </div>
  );
}
function Chooser({ value, onPick }: { value: string; onPick: (v: string) => void }) {
  const { data, mutate } = useApi<Picture[]>(`${SITE_API}/media`), up = useUpload((p) => { void mutate(); onPick(p.url); });
  const [tab, setTab] = useState<"screens" | "drawings" | "own">(value.startsWith("/art") ? "drawings" : value.startsWith("/api") ? "own" : "screens");
  const list = tab === "own" ? (data ?? []).map((p) => ({ src: p.url, name: p.name })) : (tab === "screens" ? screens : [...drawings, "/site/hero.webp"]).map((src) => ({ src, name: nameOf(src) }));
  return (
    <div className="space-y-4">
      <Tabs value={tab} onChange={setTab} tabs={[{ key: "screens", label: "Screens of SampBidx" }, { key: "drawings", label: "3D pictures" }, { key: "own", label: "Own pictures" }]} />
      {tab === "own" && <DropZone small accept={TYPES} busy={up.busy} onFiles={(f) => up.add(f.slice(0, 1))} label="Add a picture" title="Add a picture" text="PNG, JPEG, WebP, GIF or SVG, up to 4 MB" />}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">{list.map((p) => <Tile key={p.src} {...p} on={p.src === value} onClick={() => onPick(p.src)} />)}</div>
      {tab === "own" && data && !data.length && <p className="text-sm muted">No own pictures yet.</p>}
    </div>
  );
}

export function MediaLibrary() {
  const { data, mutate, isLoading } = useApi<Picture[]>(`${SITE_API}/media`), toast = useToast(), up = useUpload(() => void mutate()), [q, setQ] = useState(""), [gone, setGone] = useState<Picture | null>(null), [busy, setBusy] = useState(false);
  const drop = async () => { setBusy(true); try { await del(`${SITE_API}/media/${gone!.id}`); await mutate(); toast({ tone: "ok", text: "Picture deleted" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(false); setGone(null); } };
  const list = (data ?? []).filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-5">
      <DropZone accept={TYPES} multiple busy={up.busy} onFiles={up.add} label="Add pictures" title="Add pictures" text="Drop PNG, JPEG, WebP, GIF or SVG files here, up to 4 MB each. Everybody on the internet can see them." />
      {(data?.length ?? 0) > 8 && <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search pictures" aria-label="Search pictures" className="max-w-sm" />}
      {isLoading && !data ? <Skeleton className="h-48" /> : list.length ? <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">{list.map((p) => <Tile key={p.id} src={p.url} name={p.name}><div className="mt-1 flex items-center justify-between text-xs muted"><span>{fmtSize(p.size)}</span><button type="button" aria-label={`Delete ${p.name}`} className="rounded p-1.5 hover:text-(--bad)" onClick={() => setGone(p)}><Trash2 className="size-4" /></button></div></Tile>)}</div>
        : <div className="card"><Empty icon={<ImageOff className="size-7" />} title={q ? "No picture found" : "No own pictures yet"} text="Pictures you add here can be chosen in every section, article and setting of the website." /></div>}
      <details className="card p-5"><summary className="cursor-pointer font-bold">Pictures that come with SampBidx <Badge>{BUILT_IN.length}</Badge></summary><div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">{BUILT_IN.map((s) => <Tile key={s} src={s} name={nameOf(s)} />)}</div></details>
      <Modal open={!!gone} onClose={() => setGone(null)} title="Delete this picture?" footer={<><Button variant="outline" onClick={() => setGone(null)}>Cancel</Button><Button variant="danger" loading={busy} onClick={drop}>Delete</Button></>}><p>A picture that is still used on the website cannot be deleted.</p></Modal>
    </div>
  );
}
