"use client";
import Link from "next/link";
import { APP } from "@/lib/routing";
import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { Braces, Code2, Copy, Eye, FileText, Pencil, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, Select, Skeleton, ToggleRow, errorText, useToast } from "@/components/ui";
import { del, post, put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cx, timeAgo } from "@/lib/format";
import { RichEditor } from "./Composer";
import { One } from "../ops/bits";
import type { MailLevel } from "./common";

interface Template { designed?: boolean;
  id: string; key?: string | null; name: string; category: string; description?: string; subject: string; html: string; active: boolean; builtIn: boolean; customised: boolean;
  scope: string; sharedWith: string[]; ownerUserId: string | null; mine?: boolean; updatedAt: string | null;
}
interface Resp { templates: Template[]; placeholders: { key: string; label: string; sample: string }[]; canCreate: boolean; level: MailLevel }

/** Groups of ready e-mails, the same names in every list. A group an organisation made itself keeps its own name. */
export const CATS: Record<string, { label: string; color: string }> = {
  CLIENT: { label: "For clients", color: "#2563eb" }, VENDOR: { label: "For vendors", color: "#0d9488" }, FOLLOW_UP: { label: "Follow-up", color: "#d97706" },
  ACCOUNT: { label: "Account", color: "#6366f1" }, RFQ: { label: "New requests", color: "#0ea5e9" }, BIDDING: { label: "Bidding", color: "#f59e0b" }, INTERNAL: { label: "Internal", color: "#10b981" }, GENERAL: { label: "General", color: "#64748b" },
};

export const catOf = (k: string) => CATS[k] ?? { label: k, color: "#64748b" };
/** The usual groups first, then those the organisation named itself. */
const catsOf = (list: Template[]) => [...Object.keys(CATS), ...new Set(list.map((t) => t.category).filter((c) => !CATS[c]))];

/** The finished e-mail with sample values, in the organisation's own design. */
const previewOf = (t: { subject: string; html: string; key?: string | null }) => post<{ subject: string; html: string }>("/mail/preview", { subject: t.subject, html: t.html, templateKey: t.key ?? null, includeSignature: false });

/** Ready-made and custom templates. A Super Admin edits built-ins and shares templates with Admins and Members; others keep their own when allowed. */
export function TemplatesPanel() {
  const toast = useToast();
  const { data, mutate } = useApi<Resp>("/mail/templates");
  const [cat, setCat] = useState("");
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<Template | "new" | null>(null);
  const [view, setView] = useState<Template | null>(null);
  const [shown, setShown] = useState<{ subject: string; html: string } | null>(null);
  const isSuper = data?.level === "super";
  const list = useMemo(() => (data?.templates ?? []).filter((t) => (!cat || t.category === cat) && (!q || `${t.name} ${t.subject}`.toLowerCase().includes(q.toLowerCase()))), [data, cat, q]);
  if (!data) return <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-40" />)}</div>;
  const open = async (t: Template) => {
    setView(t); setShown(null);
    try { setShown(await previewOf(t)); } catch (e) { setView(null); toast({ tone: "bad", text: errorText(e) }); }
  };
  const canChange = (t: Template) => (isSuper ? t.scope === "ORG" || t.mine : !!t.mine);
  const toggle = async (t: Template, active: boolean) => {
    try {
      if (t.builtIn && !t.customised) await post("/mail/templates", { key: t.key, name: t.name, category: t.category, subject: t.subject, html: t.html, sharedWith: t.sharedWith, active });
      else await put(`/mail/templates/${t.id}`, { name: t.name, category: t.category, subject: t.subject, html: t.html, sharedWith: t.sharedWith, active });
      mutate(); toast({ tone: "ok", text: active ? "Template switched on" : "Template switched off" });
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
  };
  const remove = async (t: Template) => {
    try { const r = await del<{ restoredDefault: boolean }>(`/mail/templates/${t.id}`); mutate(); toast({ tone: "ok", text: r.restoredDefault ? "The original template is back" : "Template deleted" }); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); }
  };
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1"><Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><Input className="ps-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search templates" /></div>
        <div className="scroll-thin flex gap-1.5 overflow-x-auto">
          <button onClick={() => setCat("")} className={cx("rounded-full border px-3 py-1.5 text-xs font-semibold", !cat && "border-(--accent) bg-(--accent) text-(--accent-ink)")}>All</button>
          {catsOf(data.templates).filter((k) => data.templates.some((t) => t.category === k)).map((k) => [k, catOf(k)] as const).map(([k, v]) => <button key={k} onClick={() => setCat(k)} className={cx("rounded-full border px-3 py-1.5 text-xs font-semibold", cat === k && "text-white")} style={cat === k ? { background: v.color, borderColor: v.color } : undefined}>{v.label}</button>)}
        </div>
        {data.canCreate && <Button icon={<Plus className="size-4" />} onClick={() => setEdit("new")}>New template</Button>}
      </div>
      {!list.length ? <Empty icon={<FileText className="size-6" />} title="No templates here" text={data.canCreate ? "Create one, or change the filter." : "A Super Admin has not shared templates with you yet."} /> : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.map((t, i) => {
            const c = catOf(t.category);
            return (
              <motion.div key={t.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 9) * 0.03 }} className={cx("card group relative flex flex-col overflow-hidden p-4", !t.active && "opacity-60")}>
                <span className="absolute inset-x-0 top-0 h-1" style={{ background: c.color }} />
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-bold" data-no-translate={!t.builtIn || undefined}>{t.name}</div>
                    <div className="mt-0.5 truncate text-xs muted" data-no-translate>{t.subject}</div>
                  </div>
                  {canChange(t) && <ToggleRow checked={t.active} onChange={(v) => toggle(t, v)} label="Active" />}
                </div>
                {t.description && <p className="mt-2 line-clamp-2 text-xs muted">{t.description}</p>}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <Badge><span className="size-1.5 rounded-full" style={{ background: c.color }} />{c.label}</Badge>
                  {t.builtIn ? <Badge tone="accent">{t.customised ? "Built-in, customised" : "Built-in"}</Badge> : t.mine ? <Badge tone="info">Mine</Badge> : <Badge tone="info">Organisation</Badge>}
                  {isSuper && t.scope === "ORG" && t.category !== "ACCOUNT" && <Badge>{t.sharedWith.length ? `Shared: ${t.sharedWith.map((s) => (s === "admin" ? "Admins" : "Members")).join(", ")}` : "Not shared"}</Badge>}
                </div>
                <div className="mt-auto flex gap-1 pt-4">
                  <Button size="sm" variant="ghost" icon={<Eye className="size-4" />} onClick={() => open(t)}>Preview</Button>
                  {canChange(t) && (t.designed ? <Link href={`${APP}/studio/editor/${t.id}`}><Button size="sm" variant="ghost" icon={<Pencil className="size-4" />}>Edit design</Button></Link> : <Button size="sm" variant="ghost" icon={<Pencil className="size-4" />} onClick={() => setEdit(t)}>Edit</Button>)}
                  {!t.designed && data.canCreate && t.category !== "ACCOUNT" && t.category !== "FOLLOW_UP" && <Button size="sm" variant="ghost" icon={<Copy className="size-4" />} onClick={() => setEdit({ ...t, id: "", builtIn: false, customised: false, key: null, name: `${t.name} (copy)`, mine: true })}>Duplicate</Button>}
                  {canChange(t) && (t.customised || !t.builtIn) && <Button size="sm" variant="ghost" className="ms-auto" icon={t.builtIn ? <RotateCcw className="size-4" /> : <Trash2 className="size-4" />} onClick={() => remove(t)}>{t.builtIn ? "Restore" : "Delete"}</Button>}
                </div>
                {t.updatedAt && <div className="mt-1 text-[0.65rem] muted">Changed {timeAgo(t.updatedAt)}</div>}
              </motion.div>
            );
          })}
        </div>
      )}
      {edit && <TemplateEditor cats={catsOf(data.templates)} t={edit === "new" ? null : edit} isSuper={isSuper} placeholders={data.placeholders} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); mutate(); }} />}
      <Modal wide open={!!view} onClose={() => setView(null)} title={view?.name ?? ""}>
        {view && <><div className="mb-3 font-semibold" data-no-translate>{shown?.subject ?? view.subject}</div>{shown ? <iframe title="Template preview" sandbox="allow-same-origin" className="h-[68vh] w-full rounded-(--radius-sm) border bg-white" srcDoc={shown.html} /> : <Skeleton className="h-[68vh]" />}</>}
      </Modal>
    </div>
  );
}

function TemplateEditor({ t, cats, isSuper, placeholders, onClose, onSaved }: { t: Template | null; cats: string[]; isSuper: boolean; placeholders: Resp["placeholders"]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ name: t?.name ?? "", category: t?.category ?? "GENERAL", subject: t?.subject ?? "", html: t?.html ?? "", sharedWith: t?.sharedWith ?? ["admin", "member"], active: t?.active ?? true });
  const [mode, setMode] = useState<"visual" | "html">("visual");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [shown, setShown] = useState<string | null>(null);
  const look = async () => {
    try { setShown((await previewOf({ ...f, key: t?.key })).html); } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
  };
  const used = new Set((`${f.subject} ${f.html}`.match(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi) ?? []).map((m) => m.replace(/[{}\s]/g, "")));
  const known = new Set(placeholders.map((p) => p.key));
  const unknown = [...used].filter((k) => !known.has(k));
  const insert = (k: string) => setF((x) => ({ ...x, html: `${x.html}${x.html.endsWith(">") || !x.html ? "" : " "}{{${k}}}` }));
  const save = async () => {
    setBusy(true); setErrors({});
    const body = { name: f.name, category: f.category, subject: f.subject, html: f.html, sharedWith: isSuper ? f.sharedWith : [], active: f.active };
    try {
      if (t?.builtIn && !t.customised) await post("/mail/templates", { ...body, key: t.key });
      else if (t?.id && !t.id.startsWith("default:")) await put(`/mail/templates/${t.id}`, body);
      else await post("/mail/templates", body);
      toast({ tone: "ok", text: "Template saved" }); onSaved();
    } catch (e) {
      const fields = (e as { fields?: { path: string; message: string }[] }).fields ?? [];
      setErrors(Object.fromEntries(fields.map((x) => [x.path, x.message])));
      toast({ tone: "bad", text: errorText(e) });
    } finally { setBusy(false); }
  };
  return (
    <Modal wide open onClose={onClose} title={t?.id ? `Edit ${t.name}` : "New template"} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="soft" icon={<Eye className="size-4" />} onClick={shown ? () => setShown(null) : look}>{shown ? "Back to editing" : "Preview"}</Button><Button loading={busy} disabled={unknown.length > 0} onClick={save}>Save template</Button></>}>
      {shown && <iframe title="Template preview" sandbox="allow-same-origin" className="h-[64vh] w-full rounded-(--radius-sm) border bg-white" srcDoc={shown} />}
      <div className={cx("grid gap-5 lg:grid-cols-[minmax(0,1fr)_240px]", shown && "hidden")}>
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" error={errors.name}><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="Category" error={errors.category}><One label="Category" clearable={false} disabled={!!t?.builtIn} options={[...new Set([...cats, f.category])].filter((k) => k !== "FOLLOW_UP" && (isSuper || k !== "ACCOUNT")).map((k) => ({ value: k, label: catOf(k).label }))} value={f.category} onChange={(category) => setF({ ...f, category })} onAdd={async (x) => x.trim()} /></Field>
          </div>
          <Field label="Subject" error={errors.subject}><Input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>
          <div>
            <div className="mb-2 flex items-center gap-2">
              <span className="text-sm font-semibold">Body</span>
              <div className="ms-auto flex rounded-full bg-(--surface-2) p-0.5 text-xs">
                <button onClick={() => setMode("visual")} className={cx("rounded-full px-3 py-1 font-semibold", mode === "visual" && "bg-(--surface-solid) shadow-sm")}>Visual</button>
                <button onClick={() => setMode("html")} className={cx("flex items-center gap-1 rounded-full px-3 py-1 font-semibold", mode === "html" && "bg-(--surface-solid) shadow-sm")}><Code2 className="size-3" />HTML</button>
              </div>
            </div>
            {mode === "visual" ? <RichEditor html={f.html} onChange={(h) => setF((x) => ({ ...x, html: h }))} onImage={async () => null} />
              : <textarea value={f.html} onChange={(e) => setF({ ...f, html: e.target.value })} className="min-h-72 w-full rounded-(--radius-sm) border bg-(--surface-solid) p-3 font-mono text-xs outline-none focus:ring-2 focus:ring-(--ring)" data-no-translate />}
            {(errors.html || unknown.length > 0) && <p className="mt-1 text-xs text-(--bad)">{errors.html ?? `Unknown placeholders: ${unknown.map((k) => `{{${k}}}`).join(", ")}`}</p>}
          </div>
          {isSuper && f.category !== "ACCOUNT" && (
            <div className="flex flex-wrap items-center gap-4 rounded-(--radius-sm) bg-(--surface-2) p-3 text-sm">
              <span className="font-semibold">Share with</span>
              {(["admin", "member"] as const).map((s) => (
                <label key={s} className="flex items-center gap-2"><input type="checkbox" checked={f.sharedWith.includes(s)} onChange={(e) => setF({ ...f, sharedWith: e.target.checked ? [...f.sharedWith, s] : f.sharedWith.filter((x) => x !== s) })} />{s === "admin" ? "Admins" : "Members"}</label>
              ))}
            </div>
          )}
        </div>
        <aside>
          <div className="mb-2 flex items-center gap-1.5 text-sm font-bold"><Braces className="size-4 text-(--accent)" />Placeholders</div>
          <p className="mb-2 text-xs muted">Click to add. They are checked before every send.</p>
          <div className="scroll-thin max-h-96 space-y-1 overflow-y-auto">
            {placeholders.map((p) => (
              <button key={p.key} onClick={() => insert(p.key)} className={cx("block w-full rounded-md border px-2 py-1.5 text-start transition hover:border-(--accent)", used.has(p.key) && "border-(--accent) bg-(--surface-2)")}>
                <code className="text-xs font-semibold text-(--accent)" data-no-translate>{`{{${p.key}}}`}</code>
                <div className="text-[0.7rem] muted">{p.label}</div>
              </button>
            ))}
          </div>
        </aside>
      </div>
    </Modal>
  );
}
