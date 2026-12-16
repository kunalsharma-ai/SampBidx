"use client";
import { Fragment, useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import { Archive, ArchiveRestore, Crown, Eye, EyeOff, Lock, Plus, Save, UserRound } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, Tabs, errorText, useToast } from "@/components/ui";
import { Ring } from "@/components/charts";
import { FeatureIcon } from "@/lib/icons";
import { useApi } from "@/lib/hooks";
import { patch, post } from "@/lib/api";
import { cx } from "@/lib/format";

type Grant = { level: "none" | "view" | "edit" | "full"; visibility: "visible" | "hidden" | "locked" };
type Ws = { id: string; name: string; type: "MANAGER" | "EXECUTIVE"; parent: { id: string; name: string } | null; archived: boolean; users: number; rfqs: number; bids: number; grants: Record<string, Grant> };
type Feat = { key: string; module: string; name: string; description: string; icon: string; levels: string[]; maxLevel: string; dependsOn: string[]; state: string; implemented: boolean };
type Capacity = { limits: Record<string, number>; usage: Record<string, number>; remaining: Record<string, number>; plan: { name: string } | null };
const LV = ["none", "view", "edit", "full"] as const;
const VIS_NEXT: Record<Grant["visibility"], Grant["visibility"]> = { visible: "locked", locked: "hidden", hidden: "visible" };

export default function WorkspacesPage() {
  const { data: ws, mutate } = useApi<Ws[]>("/workspace/workspaces");
  const { data: cap, mutate: mCap } = useApi<Capacity>("/workspace/capacity");
  const { data: feats } = useApi<{ modules: { key: string; name: string; icon: string }[]; features: Feat[] }>("/workspace/features");
  const [tab, setTab] = useState<"cards" | "matrix">("cards");
  const [creating, setCreating] = useState<"MANAGER" | "EXECUTIVE" | null>(null);
  const toast = useToast();
  const refresh = () => { mutate(); mCap(); };
  const live = (ws ?? []).filter((w) => !w.archived);
  return (
    <div>
      <PageHeader title="Workspaces" subtitle="Create Bid Manager and Bid Executive workspaces within your plan, and decide exactly which features each one gets." actions={<>
        <Button variant="soft" icon={<Plus className="size-4" />} disabled={!cap?.remaining.executiveWorkspaces} onClick={() => setCreating("EXECUTIVE")}>Bid Executive workspace</Button>
        <Button icon={<Plus className="size-4" />} disabled={!cap?.remaining.managerWorkspaces} onClick={() => setCreating("MANAGER")}>Bid Manager workspace</Button>
      </>} />
      <div className="mb-6 grid gap-4 md:grid-cols-3">
        {cap ? ([["managerWorkspaces", "Bid Manager workspaces", "#6d4aff"], ["executiveWorkspaces", "Bid Executive workspaces", "#ff5c8a"], ["users", "Users", "#22c1ee"]] as const).map(([k, l, c]) => (
          <div key={k} className="card flex items-center gap-4 p-5">
            <Ring value={cap.usage[k]} max={cap.limits[k]} size={84} thickness={9} color={c} label={<b>{cap.usage[k]}<span className="text-xs muted">/{cap.limits[k]}</span></b>} />
            <div><div className="font-bold">{l}</div><div className={cx("text-sm", cap.remaining[k] ? "muted" : "font-semibold text-(--bad)")}>{cap.remaining[k] ? `${cap.remaining[k]} more available` : "All in use"}</div><div className="text-xs muted">Set by your {cap.plan?.name ?? ""} plan</div></div>
          </div>
        )) : [1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}
      </div>
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ key: "cards", label: "Workspaces" }, { key: "matrix", label: "Feature distribution" }]} /></div>
      {!ws || !feats ? <Skeleton className="h-80" /> : tab === "cards" ? (
        !ws.length ? <div className="card"><Empty icon={<Crown className="size-7" />} title="No workspaces yet" text="Start with a Bid Manager workspace for your team lead, then add Bid Executive workspaces that report to it." action={<Button onClick={() => setCreating("MANAGER")}>Create Bid Manager workspace</Button>} /></div> : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {ws.map((w, i) => {
              const granted = Object.entries(w.grants ?? {}).filter(([, g]) => g.level !== "none" && g.visibility !== "hidden").length;
              return (
                <motion.div key={w.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }} className={cx("card relative overflow-hidden p-5", w.archived && "opacity-60")}>
                  <div className={cx("absolute inset-x-0 top-0 h-1.5", w.type === "MANAGER" ? "bg-[linear-gradient(90deg,#6d4aff,#9b4dff)]" : "bg-[linear-gradient(90deg,#ff5c8a,#ffb020)]")} />
                  <div className="flex items-start justify-between gap-2"><div><div className="text-lg font-bold">{w.name}</div><div className="mt-1 flex flex-wrap gap-1.5"><Badge tone={w.type === "MANAGER" ? "accent" : "info"}>{w.type === "MANAGER" ? "Bid Manager" : "Bid Executive"}</Badge>{w.parent && <Badge>Reports to {w.parent.name}</Badge>}{w.archived && <Badge tone="warn">Archived</Badge>}</div></div></div>
                  <div className="mt-4 grid grid-cols-4 gap-2 text-center text-xs">{[["People", w.users], ["RFQs", w.rfqs], ["Bids", w.bids], ["Features", granted]].map(([l, v]) => <div key={l} className="rounded-xl bg-(--surface-2) py-2"><div className="text-lg font-extrabold">{v}</div><div className="muted">{l}</div></div>)}</div>
                  <div className="mt-4 flex gap-2">
                    <Button size="sm" variant="soft" onClick={() => setTab("matrix")}>Edit features</Button>
                    <Button size="sm" variant="ghost" icon={w.archived ? <ArchiveRestore className="size-3.5" /> : <Archive className="size-3.5" />} onClick={async () => { try { await post(`/workspace/workspaces/${w.id}/archive`, { archived: !w.archived }); refresh(); toast({ tone: "ok", text: w.archived ? "Restored" : "Archived. Its people are signed out." }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>{w.archived ? "Restore" : "Archive"}</Button>
                  </div>
                </motion.div>
              );
            })}
          </div>
        )
      ) : <Matrix workspaces={live} feats={feats} onSaved={refresh} />}
      {creating && <CreateWs type={creating} managers={live.filter((w) => w.type === "MANAGER")} onClose={() => setCreating(null)} onDone={() => { setCreating(null); refresh(); }} />}
    </div>
  );
}

function CreateWs({ type, managers, onClose, onDone }: { type: "MANAGER" | "EXECUTIVE"; managers: Ws[]; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(""); const [parentId, setParentId] = useState(managers[0]?.id ?? ""); const [busy, setBusy] = useState(false);
  const toast = useToast();
  return (
    <Modal open onClose={onClose} title={type === "MANAGER" ? "New Bid Manager workspace" : "New Bid Executive workspace"} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={async () => { setBusy(true); try { await post("/workspace/workspaces", { type, name, parentId: type === "EXECUTIVE" ? parentId || null : null }); toast({ tone: "ok", text: "Workspace created with recommended features. Adjust them in Feature distribution." }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); }}>Create</Button></>}>
      <div className="space-y-4">
        <Field label="Workspace name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder={type === "MANAGER" ? "APAC Bids" : "APAC Bid Desk 1"} /></Field>
        {type === "EXECUTIVE" && <Field label="Reports to" hint="The Bid Manager workspace can see and assign this workspace’s work."><Select value={parentId} onChange={(e) => setParentId(e.target.value)}><option value="">No manager</option>{managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></Field>}
        <p className="text-xs muted">It starts with the recommended features for this level. You can only give features your plan includes.</p>
      </div>
    </Modal>
  );
}

function Matrix({ workspaces, feats, onSaved }: { workspaces: Ws[]; feats: { modules: { key: string; name: string; icon: string }[]; features: Feat[] }; onSaved: () => void }) {
  const toast = useToast();
  const [draft, setDraft] = useState<Record<string, Record<string, Grant>>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => setDraft(Object.fromEntries(workspaces.map((w) => [w.id, { ...(w.grants ?? {}) }]))), [workspaces]);
  const changed = useMemo(() => workspaces.filter((w) => JSON.stringify(draft[w.id] ?? {}) !== JSON.stringify(w.grants ?? {})), [draft, workspaces]);
  const set = (wid: string, key: string, g: Grant) => setDraft((d) => ({ ...d, [wid]: { ...d[wid], [key]: g } }));
  if (!workspaces.length) return <div className="card"><Empty icon={<UserRound className="size-7" />} title="Create a workspace first" /></div>;
  const groups = feats.modules.map((m) => ({ m, items: feats.features.filter((f) => f.module === m.key) })).filter((g) => g.items.length);
  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3 text-xs">
        <span className="muted">Choose the access level for each workspace. The eye cycles</span><span className="flex items-center gap-1"><Eye className="size-3.5" />shown</span><span className="flex items-center gap-1"><Lock className="size-3.5" />shown but locked</span><span className="flex items-center gap-1"><EyeOff className="size-3.5" />hidden</span>
        <Button className="ml-auto" size="sm" icon={<Save className="size-4" />} disabled={!changed.length} loading={busy} onClick={async () => {
          setBusy(true);
          try { for (const w of changed) await patch(`/workspace/workspaces/${w.id}`, { grants: draft[w.id] }); toast({ tone: "ok", text: `Saved ${changed.length} workspace${changed.length > 1 ? "s" : ""}. People see the change on their next click.` }); onSaved(); }
          catch (e) { toast({ tone: "bad", text: errorText(e) }); }
          setBusy(false);
        }}>{changed.length ? `Save ${changed.length} change${changed.length > 1 ? "s" : ""}` : "No changes"}</Button>
      </div>
      <div className="overflow-x-auto scroll-thin">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="sticky top-0 bg-(--surface-solid)"><tr><th className="w-72 px-4 py-3 text-left text-xs font-semibold muted">Feature</th>{workspaces.map((w) => <th key={w.id} className="px-2 py-3 text-center"><div className="text-xs font-bold">{w.name}</div><div className={cx("text-[0.65rem] font-semibold", w.type === "MANAGER" ? "text-[#6d4aff]" : "text-[#ff5c8a]")}>{w.type === "MANAGER" ? "Manager" : "Executive"}</div></th>)}</tr></thead>
          <tbody>
            {groups.map(({ m, items }) => (
              <Fragment key={m.key}>
                <tr><td colSpan={workspaces.length + 1} className="bg-(--surface-2) px-4 py-1.5 text-[0.7rem] font-bold uppercase tracking-widest muted">{m.name}</td></tr>
                {items.map((f) => (
                  <tr key={f.key} className="border-t">
                    <td className="px-4 py-2"><div className="flex items-center gap-2"><FeatureIcon name={f.icon} className="size-4 text-(--accent)" /><span className="font-semibold">{f.name}</span>{f.state === "locked" && <Badge tone="bad">Locked by platform</Badge>}{!f.implemented && <Badge tone="warn">Coming</Badge>}</div>{f.dependsOn.length > 0 && <div className="pl-6 text-[0.7rem] muted">Needs {f.dependsOn.map((k) => feats.features.find((x) => x.key === k)?.name ?? k).join(", ")}</div>}</td>
                    {workspaces.map((w) => {
                      const lvl = w.type === "MANAGER" ? "manager" : "executive";
                      const allowed = f.levels.includes(lvl) && f.state !== "locked";
                      const g = draft[w.id]?.[f.key] ?? { level: "none", visibility: "visible" };
                      const maxI = LV.indexOf(f.maxLevel as Grant["level"]);
                      const dirty = JSON.stringify(g) !== JSON.stringify(w.grants?.[f.key] ?? { level: "none", visibility: "visible" });
                      return (
                        <td key={w.id} className={cx("px-2 py-1.5 text-center", dirty && "bg-[color-mix(in_oklab,var(--accent)_8%,transparent)]")}>
                          {!allowed ? <span className="text-xs muted">Not available</span> : (
                            <div className="inline-flex items-center gap-1">
                              <select aria-label={`${f.name} for ${w.name}`} value={g.level} onChange={(e) => set(w.id, f.key, { ...g, level: e.target.value as Grant["level"] })} className={cx("rounded-lg border px-1.5 py-1 text-xs font-semibold", g.level === "none" ? "muted" : "border-(--accent) text-(--accent)")}>{LV.filter((_, i) => i <= maxI).map((l) => <option key={l} value={l}>{l === "none" ? "Off" : l[0].toUpperCase() + l.slice(1)}</option>)}</select>
                              <button aria-label="Change visibility" title={g.visibility} disabled={g.level === "none"} onClick={() => set(w.id, f.key, { ...g, visibility: VIS_NEXT[g.visibility] })} className="rounded p-1 hover:bg-(--surface-2) disabled:opacity-30">{g.visibility === "visible" ? <Eye className="size-3.5" /> : g.visibility === "locked" ? <Lock className="size-3.5 text-(--warn)" /> : <EyeOff className="size-3.5 muted" />}</button>
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t px-4 py-2 text-xs muted">You can only give features your plan includes, up to the highest level the SampBidX Console allows. The server checks every change and records it in Activity.</p>
    </div>
  );
}
