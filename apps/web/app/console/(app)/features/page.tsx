"use client";
import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { ArrowDown, ArrowUp, FolderPlus, Lock, Pencil, Plus, RotateCcw, Trash2, Unlock } from "lucide-react";
import { Badge, Button, Field, Input, Modal, PageHeader, Select, Skeleton, Tabs, Textarea, Toggle, errorText, useToast } from "@/components/ui";
import { FeatureRow, ModuleRow, useCatalog } from "@/components/console/FeaturePicker";
import { FeatureIcon, ICONS } from "@/lib/icons";
import { useApi } from "@/lib/hooks";
import { del, patch, post } from "@/lib/api";
import { cx } from "@/lib/format";

const LEVELS = [{ k: "super", l: "Super" }, { k: "manager", l: "Manager" }, { k: "executive", l: "Executive" }];

export default function FeaturesPage() {
  const { features, modules, mutate, loading } = useCatalog();
  const deleted = useApi<FeatureRow[]>("/console/features?deleted=true");
  const [tab, setTab] = useState<"live" | "deleted">("live");
  const [edit, setEdit] = useState<FeatureRow | "new" | null>(null);
  const [mod, setMod] = useState<ModuleRow | "new" | null>(null);
  const [del, setDel] = useState<FeatureRow | null>(null);
  const toast = useToast();
  const ordered = useMemo(() => (modules ?? []).map((m) => ({ m, items: (features ?? []).filter((f) => f.module === m.key) })), [features, modules]);

  const run = async (fn: () => Promise<unknown>, ok?: string) => { try { await fn(); mutate(); deleted.mutate(); if (ok) toast({ tone: "ok", text: ok }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const move = (f: FeatureRow, dir: -1 | 1) => {
    const all = ordered.flatMap((g) => g.items.map((i) => i.key));
    const group = ordered.find((g) => g.m.key === f.module)!.items.map((i) => i.key);
    const gi = group.indexOf(f.key);
    const swap = group[gi + dir];
    if (!swap) return;
    const a = all.indexOf(f.key), b = all.indexOf(swap);
    [all[a], all[b]] = [all[b], all[a]];
    run(() => post("/console/features/reorder", { keys: all }));
  };

  return (
    <div>
      <PageHeader title="Feature Library" subtitle="Every feature a client can be given. Changes apply to all clients immediately and are audited." actions={<>
        <Button variant="soft" icon={<FolderPlus className="size-4" />} onClick={() => setMod("new")}>New module</Button>
        <Button icon={<Plus className="size-4" />} onClick={() => setEdit("new")}>New feature</Button>
      </>} />
      <div className="mb-5"><Tabs value={tab} onChange={setTab} tabs={[{ key: "live", label: `Library (${features?.length ?? 0})` }, { key: "deleted", label: `Deleted (${deleted.data?.length ?? 0})` }]} /></div>
      {loading && !features ? <div className="space-y-4">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-40" />)}</div> : tab === "deleted" ? (
        <div className="card divide-y divide-white/5">
          {!deleted.data?.length && <p className="p-6 text-sm muted">Nothing deleted. Deleted features can be restored here with their settings.</p>}
          {deleted.data?.map((f) => <div key={f.key} className="flex items-center gap-3 px-5 py-3"><FeatureIcon name={f.icon} feature={f.key} /><div className="flex-1"><div className="font-semibold">{f.name}</div><div className="font-mono text-xs muted">{f.key}</div></div><Button size="sm" variant="outline" icon={<RotateCcw className="size-3.5" />} onClick={() => run(() => post(`/console/features/${f.key}/restore`), "Feature restored. Enable it when ready.")}>Restore</Button></div>)}
        </div>
      ) : (
        <div className="space-y-6">
          {ordered.map(({ m, items }, gi) => (
            <motion.section key={m.key} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: gi * 0.04 }} className="card overflow-hidden">
              <div className="flex flex-wrap items-center gap-3 border-b bg-white/[0.02] px-5 py-3">
                <span className="grid size-9 place-items-center rounded-xl bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-(--accent-ink)"><FeatureIcon name={m.icon} /></span>
                <div className="min-w-0 flex-1"><div className="font-bold">{m.name}</div><div className="text-xs muted">{items.length} feature{items.length === 1 ? "" : "s"}</div></div>
                <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setMod(m)}>Edit module</Button>
              </div>
              <div className="divide-y divide-white/5">
                {items.map((f, i) => (
                  <div key={f.key} className={cx("flex flex-wrap items-center gap-3 px-5 py-3", !f.enabled && "opacity-60")}>
                    <div className="flex min-w-0 grow basis-full items-center gap-3 xl:basis-96">
                      <div className="flex shrink-0 flex-col"><button aria-label="Move up" disabled={i === 0} onClick={() => move(f, -1)} className="muted hover:text-white disabled:opacity-20"><ArrowUp className="size-3.5" /></button><button aria-label="Move down" disabled={i === items.length - 1} onClick={() => move(f, 1)} className="muted hover:text-white disabled:opacity-20"><ArrowDown className="size-3.5" /></button></div>
                      <span className="grid size-9 shrink-0 place-items-center rounded-xl border bg-white/5 text-(--accent-3)"><FeatureIcon name={f.icon} feature={f.key} /></span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 font-semibold">{f.name}{!f.implemented && <Badge tone="warn">Configuration only</Badge>}{f.locked && <Badge tone="bad"><Lock className="size-3" />Locked</Badge>}{f.dependsOn.length > 0 && <Badge>Needs {f.dependsOn.map((k) => features?.find((x) => x.key === k)?.name ?? k).join(", ")}</Badge>}</div>
                        <div className="truncate text-xs muted"><span className="font-mono">{f.key}</span> · {f.clients} clients · v{f.version}{f.description ? ` · ${f.description}` : ""}</div>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1">{LEVELS.map((l) => { const on = f.levels.includes(l.k); return <button key={l.k} onClick={() => { const nl = on ? f.levels.filter((x) => x !== l.k) : [...f.levels, l.k]; if (nl.length) run(() => patch(`/console/features/${f.key}`, { levels: nl })); }} className={cx("rounded-full border px-2.5 py-1 text-[0.7rem] font-semibold transition", on ? "border-(--accent-3)/50 bg-(--accent-3)/15 text-(--accent-3)" : "muted hover:border-white/30")} aria-pressed={on} title={`Available at ${l.l} level`}>{l.l}</button>; })}</div>
                    <Select aria-label="Highest access" className="h-8! w-28 py-0! text-xs" value={f.maxLevel} onChange={(e) => run(() => patch(`/console/features/${f.key}`, { maxLevel: e.target.value }))}><option value="view">Up to view</option><option value="edit">Up to edit</option><option value="full">Full</option></Select>
                    <div className="ms-auto flex items-center gap-2">
                      <Toggle label={`Enable ${f.name}`} checked={f.enabled} onChange={(v) => run(() => patch(`/console/features/${f.key}`, { enabled: v }), v ? "Feature enabled for all allocated clients" : "Feature disabled everywhere")} />
                      <button aria-label={f.locked ? "Unlock" : "Lock"} title={f.locked ? "Unlock so clients can change it" : "Lock so clients see it but cannot change its distribution"} onClick={() => run(() => patch(`/console/features/${f.key}`, { locked: !f.locked }))} className="rounded-lg p-1.5 hover:bg-white/10">{f.locked ? <Lock className="size-4 text-rose-300" /> : <Unlock className="size-4 muted" />}</button>
                      <button aria-label="Edit" onClick={() => setEdit(f)} className="rounded-lg p-1.5 hover:bg-white/10"><Pencil className="size-4" /></button>
                      <button aria-label="Delete" onClick={() => setDel(f)} className="rounded-lg p-1.5 text-rose-300 hover:bg-rose-500/10"><Trash2 className="size-4" /></button>
                    </div>
                  </div>
                ))}
                {!items.length && <p className="px-5 py-4 text-sm muted">No features in this module yet.</p>}
              </div>
            </motion.section>
          ))}
        </div>
      )}
      {edit && <FeatureEditor feature={edit === "new" ? null : edit} modules={modules ?? []} features={features ?? []} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); mutate(); }} />}
      {mod && <ModuleEditor mod={mod === "new" ? null : mod} onClose={() => setMod(null)} onSaved={() => { setMod(null); mutate(); }} />}
      <DeleteFeature f={del} onClose={() => setDel(null)} onDone={() => { setDel(null); mutate(); deleted.mutate(); }} />
    </div>
  );
}

function IconPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <div className="flex flex-wrap gap-1.5">{Object.keys(ICONS).map((k) => <button type="button" key={k} title={k} aria-label={k} onClick={() => onChange(k)} className={cx("grid size-9 place-items-center rounded-lg border transition", value === k ? "border-(--accent-3)/50 bg-(--accent-3)/15 text-(--accent-3)" : "hover:border-white/30")}><FeatureIcon name={k} /></button>)}</div>;
}

function FeatureEditor({ feature, modules, features, onClose, onSaved }: { feature: FeatureRow | null; modules: ModuleRow[]; features: FeatureRow[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ key: feature?.key ?? "", name: feature?.name ?? "", description: feature?.description ?? "", icon: feature?.icon ?? "box", module: feature?.module ?? modules[0]?.key ?? "", levels: feature?.levels ?? ["super", "manager", "executive"], maxLevel: feature?.maxLevel ?? "full", dependsOn: feature?.dependsOn ?? [] });
  async function save() {
    setBusy(true);
    try {
      const { key, ...rest } = f;
      if (feature) await patch(`/console/features/${feature.key}`, rest); else await post("/console/features", { key, ...rest });
      toast({ tone: "ok", text: feature ? "Feature updated" : "Feature added to the library" }); onSaved();
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  }
  return (
    <Modal open onClose={onClose} wide title={feature ? `Edit ${feature.name}` : "New feature"} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={save}>Save</Button></>}>
      <div className="space-y-5">
        {!feature && <p className="rounded-xl border border-(--accent-3)/50 bg-(--accent-3)/10 p-3 text-sm">New features are added to the library so you can name, price and allocate them now. They show as “configuration only” in workspaces until the matching screen is built, so no one sees a button that does nothing.</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value, key: feature ? f.key : e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) })} /></Field>
          <Field label="Key" hint="Used in the API and audit log. Cannot change later."><Input disabled={!!feature} value={f.key} onChange={(e) => setF({ ...f, key: e.target.value })} className="font-mono" /></Field>
          <Field label="Module"><Select value={f.module} onChange={(e) => setF({ ...f, module: e.target.value })}>{modules.map((m) => <option key={m.key} value={m.key}>{m.name}</option>)}</Select></Field>
          <Field label="Highest access a client can give"><Select value={f.maxLevel} onChange={(e) => setF({ ...f, maxLevel: e.target.value })}><option value="view">View</option><option value="edit">Edit</option><option value="full">Full</option></Select></Field>
          <Field label="Description" className="sm:col-span-2"><Textarea className="min-h-16" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        </div>
        <Field label="Workspace levels"><div className="flex gap-2">{LEVELS.map((l) => <label key={l.k} className="flex items-center gap-2 rounded-xl border px-3 py-2 text-sm"><input type="checkbox" checked={f.levels.includes(l.k)} onChange={(e) => setF({ ...f, levels: e.target.checked ? [...f.levels, l.k] : f.levels.filter((x) => x !== l.k) })} />{l.l}</label>)}</div></Field>
        <Field label="Depends on" hint="A workspace can only use this feature if it can also use these."><div className="flex flex-wrap gap-1.5">{features.filter((x) => x.key !== f.key).map((x) => { const on = f.dependsOn.includes(x.key); return <button type="button" key={x.key} onClick={() => setF({ ...f, dependsOn: on ? f.dependsOn.filter((d) => d !== x.key) : [...f.dependsOn, x.key] })} className={cx("rounded-full border px-2.5 py-1 text-xs", on ? "border-(--accent-3)/50 bg-(--accent-3)/15 text-(--accent-3)" : "muted")}>{x.name}</button>; })}</div></Field>
        <Field label="Icon"><IconPicker value={f.icon} onChange={(icon) => setF({ ...f, icon })} /></Field>
      </div>
    </Modal>
  );
}

function ModuleEditor({ mod, onClose, onSaved }: { mod: ModuleRow | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ key: mod?.key ?? "", name: mod?.name ?? "", icon: mod?.icon ?? "layers" });
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} title={mod ? `Edit ${mod.name}` : "New module"} footer={<>
      {mod && !mod.isSystem && <Button variant="danger" className="mr-auto" onClick={async () => { try { await del(`/console/modules/${mod.key}`); onSaved(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Delete</Button>}
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button loading={busy} onClick={async () => { setBusy(true); try { if (mod) await patch(`/console/modules/${mod.key}`, { name: f.name, icon: f.icon }); else await post("/console/modules", f); onSaved(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); }}>Save</Button></>}>
      <div className="space-y-4">
        <Field label="Module name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value, key: mod ? f.key : e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") })} /></Field>
        {!mod && <Field label="Key"><Input value={f.key} onChange={(e) => setF({ ...f, key: e.target.value })} className="font-mono" /></Field>}
        <Field label="Icon"><IconPicker value={f.icon} onChange={(icon) => setF({ ...f, icon })} /></Field>
      </div>
    </Modal>
  );
}

function DeleteFeature({ f, onClose, onDone }: { f: FeatureRow | null; onClose: () => void; onDone: () => void }) {
  const [txt, setTxt] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  return (
    <Modal open={!!f} onClose={() => { setTxt(""); onClose(); }} title={`Delete ${f?.name}?`} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="danger" disabled={txt !== f?.key} loading={busy} onClick={async () => { setBusy(true); try { await post(`/console/features/${f!.key}/delete`, { confirmKey: txt }); setTxt(""); toast({ tone: "ok", text: "Feature deleted. You can restore it from the Deleted tab." }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); }}>Delete feature</Button></>}>
      <p className="mb-3 text-sm muted">It disappears from every plan, client and workspace ({f?.clients} clients use it now). Business records are kept, and you can restore the feature later.</p>
      <Field label={`Type ${f?.key} to confirm`}><Input value={txt} onChange={(e) => setTxt(e.target.value)} className="font-mono" /></Field>
    </Modal>
  );
}
