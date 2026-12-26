"use client";
import { PhoneInput } from "../PhoneInput";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useSWRConfig } from "swr";
import { ArrowDown, ArrowUp, Copy as CopyIcon, Download, Eye, FileText, Inbox, Paperclip, Plus, Search, SlidersHorizontal } from "lucide-react";
import { HUB_CATEGORIES, HUB_PICKABLE, HUB_SOURCES, HUB_STATUSES, hubCategoryLabel, hubFields, hubStatusLabel } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, Select, Skeleton, Textarea, errorText } from "@/components/ui";
import { patch, post } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { fmtSize } from "@/lib/upload";
import { cx, fmtDate, timeAgo } from "@/lib/format";
import { STATUS_COLOR } from "./Dashboard";
import { HubStatusBadge, Pager, PriorityBadge, PrioritySelect, RecordLink, fileHref, kindOf, overdue, place, sideUrl, useAction, type Options, type PageProps, type Paged, type Row } from "./shared";
import { WithArchive } from "../records";

function useDebounced<T>(v: T, ms = 300) {
  const [out, setOut] = useState(v);
  useEffect(() => { const t = setTimeout(() => setOut(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return out;
}

/** Someone sent details another way, such as by e-mail. */
function AddByHand({ p }: { p: PageProps }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState<Record<string, string>>({});
  const { busy, run } = useAction();
  if (p.access.level === "view") return null;
  const fields = hubFields(kindOf(p.side)).filter((f) => ["companyName", "website", "contactName", "email", "phone", "country", "servicesRequired", "servicesOffered", "instructions"].includes(f.key));
  const save = () => run("add", async () => {
    const r = await post<{ id: string }>(`/onboarding/${p.side}/submissions`, { profile: v });
    router.push(sideUrl(p, r.id));
  }, "Added");
  return (
    <>
      <Link href={`${p.base}/onboarding/${p.side === "clients" ? "new-client" : "new-vendor"}`}><Button variant="soft" icon={<FileText className="size-4" />}>Fill in the full form</Button></Link>
      <Button icon={<Plus className="size-4" />} onClick={() => { setV({}); setOpen(true); }}>Add by hand</Button>
      <Modal open={open} onClose={() => setOpen(false)} title={p.side === "clients" ? "Add a client by hand" : "Add a vendor by hand"} footer={<><Button variant="soft" onClick={() => setOpen(false)}>Cancel</Button><Button loading={busy === "add"} disabled={!v.companyName?.trim()} onClick={save}>Add</Button></>}>
        <p className="mb-4 text-sm muted">For details that arrived by e-mail or phone. You can add the rest and the documents afterwards.</p>
        <div className="grid gap-3 sm:grid-cols-2">{fields.map((f) => <Field key={f.key} label={f.label} hint={f.rule === "list" ? "Separate with commas" : undefined} className={f.type === "long" || f.key === "companyName" ? "sm:col-span-2" : undefined}>{f.type === "long" ? <Textarea rows={3} value={v[f.key] ?? ""} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} /> : f.key === "phone" ? <PhoneInput country={v.country} value={v[f.key] ?? ""} onChange={(x) => setV({ ...v, [f.key]: x })} /> : <Input type={f.type === "email" ? "email" : "text"} value={v[f.key] ?? ""} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />}</Field>)}</div>
      </Modal>
    </>
  );
}

function Table({ p, rows, sort, dir, onSort }: { p: PageProps; rows: Row[]; sort?: string; dir?: string; onSort?: (k: string) => void }) {
  const head: [string, string | null][] = [["Number", null], ["Name", "name"], ["Country", null], ["Services", null], ["Status", "status"], ["Priority", "priority"], ["Assignee", null], ["Follow-up", "followUp"], ["Files", null], ["Received", "received"]];
  return (
    <div className="overflow-x-auto"><table className="tbl text-sm [&_td]:px-2.5! [&_th]:px-2.5!">
      <thead><tr>{head.map(([h, k]) => <th key={h} aria-sort={k && k === sort ? (dir === "asc" ? "ascending" : "descending") : undefined}>{k && onSort ? <button className="inline-flex items-center gap-1 uppercase" onClick={() => onSort(k)}><span>{h}</span>{k === sort && (dir === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}</button> : h}</th>)}</tr></thead>
      <tbody>{rows.map((r) => (
        <tr key={r.id} className={cx(r.unread && "font-semibold")}>
          <td className="whitespace-nowrap" data-no-translate>{r.unread && <span className="me-2 inline-block size-2 rounded-full bg-(--bad)" />}{r.ref}{r.formRef && <div className="text-xs font-normal muted">{r.formRef}</div>}</td>
          <td className="min-w-40"><RecordLink p={p} r={r} />{r.unread && <span className="sr-only">Not opened yet</span>}<div className="text-xs font-normal muted" data-no-translate>{[r.contactName, r.email].filter(Boolean).join(" · ")}</div>{r.duplicates > 0 && <Badge tone="warn" className="mt-1"><CopyIcon className="size-3" /><span>Possible duplicate</span></Badge>}</td>
          <td>{place(r.country)}</td>
          <td className="max-w-48" data-no-translate><span className="line-clamp-2 text-xs font-normal">{r.services.join(", ") || "—"}</span></td>
          <td><HubStatusBadge status={r.status} side={p.side} /></td>
          <td><PriorityBadge p={r.priority} /></td>
          <td data-no-translate>{r.assignee ?? "—"}</td>
          <td className={cx("whitespace-nowrap", overdue(r.followUpAt, r.status) && "font-bold text-(--bad)")}>{r.followUpAt ? fmtDate(r.followUpAt) : "—"}</td>
          <td className="tabular-nums">{r.documents ? <span className="inline-flex items-center gap-1"><Paperclip className="size-3.5" />{r.documents}</span> : "—"}</td>
          <td className="whitespace-nowrap text-xs font-normal"><div>{fmtDate(r.receivedAt)}</div><div className="muted">{HUB_SOURCES[r.source] ?? r.source}</div></td>
        </tr>))}</tbody>
    </table></div>
  );
}

export function NewSubmissions(p: PageProps) {
  const [page, setPage] = useState(1);
  const { data, error } = useApi<Paged<Row>>(`/onboarding/${p.side}/submissions?status=NEW&page=${page}`, { refreshInterval: 60_000 });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm muted">Submissions nobody has opened come first. Opening one marks it as read.</p><div className="flex flex-wrap gap-2"><AddByHand p={p} /></div></div>
      {error ? <Empty title="The list could not be loaded" text={errorText(error)} /> : !data ? <Skeleton className="h-64" /> : !data.items.length ? <div className="card"><Empty icon={<Inbox className="size-6" />} title="No new submissions" text="New ones appear here as soon as a connected form or your own form is submitted." /></div> : <div className="card overflow-hidden"><Table p={p} rows={data.items} /><Pager {...data} onPage={setPage} /></div>}
    </div>
  );
}

const FILTERS = ["q", "status", "priority", "country", "service", "assignee", "docs", "from", "to", "followUpBy", "merged", "sort", "dir", "page"];
export function AllRecords(p: PageProps) {
  // The filters live in the address, so a filtered list can be bookmarked and Back returns to it
  const params = useSearchParams();
  const f = Object.fromEntries(FILTERS.map((k) => [k, params.get(k) ?? ""]).filter(([, v]) => v)) as Record<string, string>;
  const query = new URLSearchParams(f).toString();
  const [more, setMore] = useState(() => ["country", "service", "docs", "from", "to", "followUpBy", "merged"].some((k) => f[k]));
  const [q, setQ] = useState(f.q ?? "");
  const typed = useDebounced(q);
  const { data, error, mutate } = useApi<Paged<Row>>(`/onboarding/${p.side}/submissions${query ? `?${query}` : ""}`);
  const { data: o } = useApi<Options>(`/onboarding/${p.side}/options`);
  const set = (change: Record<string, string>) => {
    const n: Record<string, string> = { ...f, page: "", ...change, tab: params.get("tab") ?? "" };
    window.history.replaceState(null, "", `?${new URLSearchParams(Object.entries(n).filter(([, v]) => v))}`);
  };
  useEffect(() => { if (typed !== (f.q ?? "")) set({ q: typed }); }, [typed]); // eslint-disable-line react-hooks/exhaustive-deps
  const sort = f.sort || "received", dir = f.dir || "desc";
  const file = (format: string) => `/api/onboarding/${p.side}/export?${new URLSearchParams({ ...Object.fromEntries(Object.entries(f).filter(([k]) => k !== "page")), format })}`;
  const kind = kindOf(p.side);
  return (
    <WithArchive kind={p.side === "clients" ? "client_onboarding" : "vendor_onboarding"} onChanged={() => mutate()} href={(r) => sideUrl(p, r.id)}>
    <div className="space-y-4">
      <div className="card space-y-3 p-4">
        <div className="flex flex-wrap gap-3">
          <div className="relative min-w-56 flex-1"><Search className="absolute start-3 top-3 size-4 muted" /><Input className="ps-9" aria-label="Search" placeholder="Name, number, reference, contact or email" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <Select aria-label="Status" className="w-auto! min-w-44" value={f.status ?? ""} onChange={(e) => set({ status: e.target.value })}><option value="">Any status</option><option value="DRAFT">Draft</option>{HUB_STATUSES.map((s) => <option key={s.key} value={s.key}>{hubStatusLabel(s.key, kind)}</option>)}</Select>
          <PrioritySelect any className="w-auto! min-w-36" value={f.priority ?? ""} onChange={(v) => set({ priority: v })} />
          <Select aria-label="Assignee" className="w-auto! min-w-40" value={f.assignee ?? ""} onChange={(e) => set({ assignee: e.target.value })}><option value="">Anyone</option><option value="none">Not assigned</option>{o?.assignees.map((a) => <option key={a.id} value={a.id} data-no-translate>{a.name}</option>)}</Select>
          <Button variant="soft" aria-expanded={more} icon={<SlidersHorizontal className="size-4" />} onClick={() => setMore(!more)}>More filters</Button>
        </div>
        {more && <div className="grid gap-3 border-t pt-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Country"><Select value={f.country ?? ""} onChange={(e) => set({ country: e.target.value })}><option value="">Any country</option>{o?.countries.map((c) => <option key={c} value={c}>{place(c)}</option>)}</Select></Field>
          <Field label="Service"><Select value={f.service ?? ""} onChange={(e) => set({ service: e.target.value })}><option value="">Any service</option>{o?.services.map((c) => <option key={c} data-no-translate>{c}</option>)}</Select></Field>
          <Field label="Documents"><Select value={f.docs ?? ""} onChange={(e) => set({ docs: e.target.value })}><option value="">With or without</option><option value="with">With documents</option><option value="without">Without documents</option></Select></Field>
          <Field label="Follow-up by"><Input type="date" value={f.followUpBy ?? ""} onChange={(e) => set({ followUpBy: e.target.value })} /></Field>
          <Field label="Received from"><Input type="date" value={f.from ?? ""} onChange={(e) => set({ from: e.target.value })} /></Field>
          <Field label="Received to"><Input type="date" value={f.to ?? ""} onChange={(e) => set({ to: e.target.value })} /></Field>
          <Field label="Show"><Select value={f.merged ?? ""} onChange={(e) => set({ merged: e.target.value })}><option value="">Current records</option><option value="1">Records merged into others</option></Select></Field>
          <div className="flex items-end"><Button variant="ghost" onClick={() => { setQ(""); window.history.replaceState(null, "", "?"); }}>Clear filters</Button></div>
        </div>}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
          <a href={file("xlsx")} download><Button size="sm" variant="soft" icon={<Download className="size-3.5" />}>Excel</Button></a><a href={file("csv")} download><Button size="sm" variant="soft" icon={<Download className="size-3.5" />}>CSV</Button></a><span className="flex-1" /><AddByHand p={p} />
        </div>
      </div>
      {error ? <Empty title="The list could not be loaded" text={errorText(error)} /> : !data ? <Skeleton className="h-64" /> : !data.items.length ? <div className="card"><Empty icon={<Search className="size-6" />} title="Nothing found" text={query ? "Change or clear the filters." : "Nothing received yet."} /></div>
        : <div className="card overflow-hidden"><Table p={p} rows={data.items} sort={sort} dir={dir} onSort={(k) => set({ sort: k, dir: k === sort && dir === "desc" ? "asc" : k === sort ? "desc" : k === "name" || k === "followUp" ? "asc" : "desc" })} /><Pager {...data} onPage={(n) => set({ page: String(n) })} /></div>}
    </div>
    </WithArchive>
  );
}

interface Doc { id: string; name: string; category: string; mime: string | null; size: number | null; version: number; missing: boolean; missingWhy: string | null; available: boolean; createdAt: string; submission: { id: string; ref: string; name: string } }
export const viewable = (mime: string | null) => !!mime && /^(application\/pdf|image\/(jpeg|png|webp|gif))$/.test(mime);
export function DocumentsPage(p: PageProps) {
  const [cat, setCat] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const typed = useDebounced(q);
  const { data, error } = useApi<Paged<Doc> & { counts: Record<string, number> }>(`/onboarding/${p.side}/documents?${new URLSearchParams({ page: String(page), ...(cat ? { category: cat } : {}), ...(typed ? { q: typed } : {}) })}`);
  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap gap-3 p-4">
        <div className="relative min-w-56 flex-1"><Search className="absolute start-3 top-3 size-4 muted" /><Input className="ps-9" aria-label="Search" placeholder="File, company or number" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} /></div>
        <Select aria-label="Category" className="w-auto! min-w-56" value={cat} onChange={(e) => { setCat(e.target.value); setPage(1); }}><option value="">All categories</option>{HUB_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</Select>
      </div>
      {data && <div className="flex flex-wrap gap-2">{HUB_CATEGORIES.filter((c) => data.counts[c.key]).map((c) => <button key={c.key} aria-pressed={cat === c.key} onClick={() => { setCat(cat === c.key ? "" : c.key); setPage(1); }}><Badge tone={cat === c.key ? "accent" : "neutral"}><span>{c.label}</span> <b>{data.counts[c.key]}</b></Badge></button>)}</div>}
      {error ? <Empty title="The list could not be loaded" text={errorText(error)} /> : !data ? <Skeleton className="h-64" /> : !data.items.length ? <div className="card"><Empty icon={<FileText className="size-6" />} title="No documents" text="Files sent with a form, or added to a record, appear here." /></div> : (
        <div className="card overflow-hidden"><div className="overflow-x-auto"><table className="tbl text-sm"><thead><tr>{["File", "Category", p.side === "clients" ? "Client" : "Vendor", "Version", "Size", "Received", ""].map((h) => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{data.items.map((d) => <tr key={d.id}><td className="max-w-72"><div className="truncate font-semibold" title={d.name} data-no-translate>{d.name}</div>{d.missing && <div className="text-xs text-(--warn)">{d.missingWhy ?? "Not received"}</div>}</td><td>{hubCategoryLabel(d.category)}</td><td><RecordLink p={p} r={d.submission} /><div className="text-xs muted" data-no-translate>{d.submission.ref}</div></td><td className="tabular-nums">{d.version}</td><td className="whitespace-nowrap">{d.size === null ? "—" : fmtSize(d.size)}</td><td className="whitespace-nowrap">{fmtDate(d.createdAt)}</td><td className="whitespace-nowrap text-end">{d.available && <DocActions p={p} d={d} />}</td></tr>)}</tbody></table></div><Pager {...data} onPage={setPage} /></div>
      )}
    </div>
  );
}
export function DocActions({ p, d }: { p: PageProps; d: { id: string; mime: string | null; name: string } }) {
  const cls = "inline-grid size-8 place-items-center rounded-lg hover:bg-(--surface-2)";
  return <>{viewable(d.mime) && <a className={cls} href={fileHref(p.side, d.id, true)} target="_blank" rel="noreferrer" title="View" aria-label="View"><Eye className="size-4" /></a>}<a className={cls} href={fileHref(p.side, d.id)} download={d.name} title="Download" aria-label="Download"><Download className="size-4" /></a></>;
}

/** One column per status. A card can be dragged to another column, or moved with its menu. */
export function StatusBoard(p: PageProps) {
  const { mutate } = useSWRConfig();
  const { busy, run } = useAction();
  const [over, setOver] = useState<string | null>(null);
  const kind = kindOf(p.side), full = p.access.level === "full", work = p.access.level !== "view";
  const canGo = (from: string, to: string) => work && from !== to && from !== "ADDED" && to !== "ADDED" && (full || ![from, to].some((s) => ["APPROVED", "REJECTED"].includes(s)));
  const move = async (id: string, from: string, to: string) => {
    if (!canGo(from, to)) return;
    await run(id, () => patch(`/onboarding/${p.side}/submissions/${id}`, { status: to }), "Status changed");
    void mutate((k) => typeof k === "string" && (k.startsWith(`/onboarding/${p.side}/`) || k === "/onboarding/access"));
  };
  return (
    <div>
      <p className="mb-3 text-sm muted">{work ? "Drag a card to another column, or use the menu on the card." : "You can look at this board. Changing a status needs edit access."}</p>
      <div className="scroll-thin flex gap-3 overflow-x-auto pb-3">
        {HUB_STATUSES.map((s) => (
          <section key={s.key} data-column={s.key} aria-label={hubStatusLabel(s.key, kind)} className={cx("card flex w-72 shrink-0 flex-col p-3 transition-shadow", over === s.key && "ring-2 ring-(--accent)")}
            onDragOver={(e) => { if (s.key !== "ADDED" && work) { e.preventDefault(); setOver(s.key); } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
            onDrop={(e) => { e.preventDefault(); setOver(null); const [id, from] = e.dataTransfer.getData("text/plain").split("|"); if (id && from) void move(id, from, s.key); }}>
            <Column p={p} status={s.key} busy={busy} targets={(from) => HUB_PICKABLE.filter((t) => canGo(from, t))} move={move} />
          </section>
        ))}
      </div>
    </div>
  );
}
function Column({ p, status, busy, targets, move }: { p: PageProps; status: string; busy: string | null; targets: (from: string) => string[]; move: (id: string, from: string, to: string) => void }) {
  const { data } = useApi<Paged<Row>>(`/onboarding/${p.side}/submissions?status=${status}&sort=priority`, { refreshInterval: 60_000 });
  const kind = kindOf(p.side), to = targets(status);
  return (
    <>
      <h2 className="mb-3 flex items-center gap-2 px-1 text-sm font-bold"><span className="size-2.5 rounded-full" style={{ background: STATUS_COLOR[status] }} /><span className="flex-1">{hubStatusLabel(status, kind)}</span><span className="rounded-full bg-(--surface-2) px-2 text-xs tabular-nums">{data?.total ?? ""}</span></h2>
      <div className="scroll-thin max-h-[62vh] space-y-2 overflow-y-auto">
        {!data && <Skeleton className="h-20" />}
        {data?.items.map((r) => (
          <article key={r.id} draggable={to.length > 0} onDragStart={(e) => { e.dataTransfer.setData("text/plain", `${r.id}|${r.status}`); e.dataTransfer.effectAllowed = "move"; }} className={cx("rounded-(--radius-sm) border bg-(--surface-solid) p-3 text-sm", to.length > 0 && "cursor-grab active:cursor-grabbing", busy === r.id && "opacity-50")}>
            <div className="flex items-start gap-2">{r.unread && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-(--bad)" title="Not opened yet" />}<div className="min-w-0 flex-1"><RecordLink p={p} r={r} className="line-clamp-2 font-semibold hover:underline" /></div>{r.priority !== "NORMAL" && <PriorityBadge p={r.priority} />}</div>
            <div className="mt-1 text-xs muted" data-no-translate>{r.ref} · {timeAgo(r.receivedAt)}{r.assignee ? ` · ${r.assignee}` : ""}</div>
            {r.followUpAt && <div className={cx("mt-1 text-xs", overdue(r.followUpAt, r.status) && "font-bold text-(--bad)")}><span>Follow-up</span> {fmtDate(r.followUpAt)}</div>}
            {to.length > 0 && <Select aria-label="Move to" className="mt-2 h-8 py-0! text-xs" value="" disabled={busy !== null} onChange={(e) => move(r.id, r.status, e.target.value)}><option value="">Move to…</option>{to.map((t) => <option key={t} value={t}>{hubStatusLabel(t, kind)}</option>)}</Select>}
          </article>
        ))}
        {data && !data.items.length && <p className="px-1 py-6 text-center text-xs muted">Nothing here.</p>}
        {data && data.total > data.items.length && <Link className="block py-2 text-center text-xs font-semibold text-(--accent) hover:underline" href={`${sideUrl(p, "all")}?status=${status}`}>See all</Link>}
      </div>
    </>
  );
}
