"use client";
import { useState } from "react";
import { motion } from "motion/react";
import { Copy, CreditCard, Pencil, Plus } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, StatusBadge, Textarea, errorText, useToast } from "@/components/ui";
import { FeaturePicker } from "@/components/console/FeaturePicker";
import { useApi } from "@/lib/hooks";
import { patch, post } from "@/lib/api";

type Limits = { managerWorkspaces: number; executiveWorkspaces: number; users: number; storageGb: number };
type Plan = { id: string; name: string; description: string; status: string; price: string; currency: string; billingCycle: string; customCycleDays: number | null; trialDays: number; discountPercent: string; features: string[]; limits: Limits; forTenantId: string | null; clients: number; version: number };
const CYCLE: Record<string, string> = { MONTHLY: "month", QUARTERLY: "quarter", ANNUAL: "year", CUSTOM: "custom cycle" };
const GLOWS = ["from-amber-400/25 to-orange-500/5", "from-cyan-400/25 to-sky-500/5", "from-fuchsia-400/25 to-violet-500/5", "from-emerald-400/25 to-teal-500/5"];

export default function PlansPage() {
  const { data, mutate, isLoading } = useApi<Plan[]>("/console/plans");
  const [edit, setEdit] = useState<Plan | "new" | null>(null);
  const toast = useToast();
  return (
    <div>
      <PageHeader title="Plans and Pricing" subtitle="Plans set the price, billing cycle, features and capacity a client receives." actions={<Button icon={<Plus className="size-4" />} onClick={() => setEdit("new")}>New plan</Button>} />
      {isLoading && !data ? <div className="grid gap-5 md:grid-cols-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-80" />)}</div> : !data?.length ? (
        <div className="card"><Empty icon={<CreditCard className="size-7" />} title="No plans yet" text="Create a plan before you add your first client." action={<Button onClick={() => setEdit("new")}>Create plan</Button>} /></div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {data.map((p, i) => (
            <motion.div key={p.id} initial={{ opacity: 0, y: 20, rotateX: 12 }} animate={{ opacity: 1, y: 0, rotateX: 0 }} transition={{ delay: i * 0.06, type: "spring", stiffness: 200, damping: 22 }} whileHover={{ y: -4 }}
              className={`card relative overflow-hidden p-6 ${p.status !== "ACTIVE" ? "opacity-70" : ""}`} style={{ transformPerspective: 900 }}>
              <div className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${GLOWS[i % GLOWS.length]}`} />
              <div className="relative">
                <div className="flex items-start justify-between gap-2">
                  <div><div className="text-lg font-bold">{p.name}</div><div className="mt-0.5 flex flex-wrap gap-1.5"><StatusBadge status={p.status} />{p.forTenantId && <Badge>Custom for one client</Badge>}{p.trialDays > 0 && <Badge tone="info">{p.trialDays}-day trial</Badge>}</div></div>
                  <Badge tone="accent">{p.clients} clients</Badge>
                </div>
                <div className="mt-5 flex items-end gap-1"><span className="text-4xl font-extrabold tracking-tight">{Number(p.price).toLocaleString(undefined, { style: "currency", currency: p.currency, maximumFractionDigits: 0 })}</span><span className="pb-1.5 text-sm muted">/ {p.billingCycle === "CUSTOM" ? `${p.customCycleDays} days` : CYCLE[p.billingCycle]}</span></div>
                {Number(p.discountPercent) > 0 && <div className="text-xs text-emerald-300">{Number(p.discountPercent)}% discount applied</div>}
                {p.description && <p className="mt-3 text-sm muted">{p.description}</p>}
                <div className="mt-5 grid grid-cols-2 gap-2 text-sm">
                  {[["Bid Managers", p.limits.managerWorkspaces], ["Bid Executives", p.limits.executiveWorkspaces], ["Users", p.limits.users], ["Storage", `${p.limits.storageGb} GB`]].map(([l, v]) => <div key={l} className="rounded-xl border bg-white/[0.03] px-3 py-2"><div className="text-[0.68rem] uppercase tracking-wider muted">{l}</div><div className="font-bold">{v}</div></div>)}
                </div>
                <div className="mt-3 text-xs muted">{p.features.length} features included</div>
                <div className="mt-5 flex flex-wrap gap-2">
                  <Button size="sm" variant="soft" icon={<Pencil className="size-3.5" />} onClick={() => setEdit(p)}>Edit</Button>
                  <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={async () => { try { await post(`/console/plans/${p.id}/duplicate`); mutate(); toast({ tone: "ok", text: "Plan copied as inactive" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Duplicate</Button>
                  <Button size="sm" variant="ghost" onClick={async () => { try { await patch(`/console/plans/${p.id}`, { status: p.status === "ACTIVE" ? "INACTIVE" : "ACTIVE" }); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>{p.status === "ACTIVE" ? "Deactivate" : "Activate"}</Button>
                </div>
              </div>
            </motion.div>
          ))}
        </div>
      )}
      {edit && <PlanEditor plan={edit === "new" ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); mutate(); }} />}
    </div>
  );
}

function PlanEditor({ plan, onClose, onSaved }: { plan: Plan | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({
    name: plan?.name ?? "", description: plan?.description ?? "", price: plan?.price ?? "", currency: plan?.currency ?? "USD", billingCycle: plan?.billingCycle ?? "MONTHLY",
    customCycleDays: String(plan?.customCycleDays ?? ""), trialDays: String(plan?.trialDays ?? 0), discountPercent: String(Number(plan?.discountPercent ?? 0)),
    managerWorkspaces: String(plan?.limits.managerWorkspaces ?? 1), executiveWorkspaces: String(plan?.limits.executiveWorkspaces ?? 3), users: String(plan?.limits.users ?? 10), storageGb: String(plan?.limits.storageGb ?? 5),
  });
  const [features, setFeatures] = useState<string[]>(plan?.features ?? []);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  async function save() {
    setBusy(true);
    const body = {
      name: f.name, description: f.description, price: f.price, currency: f.currency, billingCycle: f.billingCycle, customCycleDays: f.billingCycle === "CUSTOM" ? Number(f.customCycleDays) : null,
      trialDays: Number(f.trialDays), discountPercent: Number(f.discountPercent), features,
      limits: { managerWorkspaces: Number(f.managerWorkspaces), executiveWorkspaces: Number(f.executiveWorkspaces), users: Number(f.users), storageGb: Number(f.storageGb) },
    };
    try { if (plan) await patch(`/console/plans/${plan.id}`, body); else await post("/console/plans", body); toast({ tone: "ok", text: plan ? "Plan saved. Clients on it get the change at once." : "Plan created" }); onSaved(); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  }
  return (
    <Modal open onClose={onClose} wide title={plan ? `Edit ${plan.name}` : "New plan"} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={save}>{plan ? "Save plan" : "Create plan"}</Button></>}>
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Plan name" className="sm:col-span-2"><Input value={f.name} onChange={set("name")} /></Field>
          <Field label="Status"><Input disabled value={plan?.status ?? "ACTIVE"} /></Field>
          <Field label="Description" className="sm:col-span-3"><Textarea className="min-h-16" value={f.description} onChange={set("description")} /></Field>
          <Field label="Price"><Input inputMode="decimal" value={f.price} onChange={set("price")} placeholder="499" /></Field>
          <Field label="Currency"><Select value={f.currency} onChange={set("currency")}>{["USD", "INR", "EUR", "GBP", "AED", "SGD", "AUD"].map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="Billing cycle"><Select value={f.billingCycle} onChange={set("billingCycle")}><option value="MONTHLY">Monthly</option><option value="QUARTERLY">Quarterly</option><option value="ANNUAL">Annual</option><option value="CUSTOM">Custom</option></Select></Field>
          {f.billingCycle === "CUSTOM" && <Field label="Cycle length (days)"><Input type="number" value={f.customCycleDays} onChange={set("customCycleDays")} /></Field>}
          <Field label="Free trial (days)"><Input type="number" min={0} value={f.trialDays} onChange={set("trialDays")} /></Field>
          <Field label="Discount (%)"><Input type="number" min={0} max={100} value={f.discountPercent} onChange={set("discountPercent")} /></Field>
        </div>
        <div>
          <div className="mb-2 text-sm font-bold">Capacity limits</div>
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Bid Manager workspaces"><Input type="number" min={0} value={f.managerWorkspaces} onChange={set("managerWorkspaces")} /></Field>
            <Field label="Bid Executive workspaces"><Input type="number" min={0} value={f.executiveWorkspaces} onChange={set("executiveWorkspaces")} /></Field>
            <Field label="Users"><Input type="number" min={1} value={f.users} onChange={set("users")} /></Field>
            <Field label="Storage (GB)"><Input type="number" min={0} value={f.storageGb} onChange={set("storageGb")} /></Field>
          </div>
        </div>
        <div><div className="mb-2 flex items-center justify-between text-sm font-bold">Included features <Badge tone="accent">{features.length} selected</Badge></div><FeaturePicker value={features} onChange={setFeatures} /></div>
      </div>
    </Modal>
  );
}
