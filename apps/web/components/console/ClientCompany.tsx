"use client";
import { useState } from "react";
import { FileText, Gauge, MessageSquareReply, Plus, ReceiptText, Tag, Wallet } from "lucide-react";
import { LIMITS, SETUP_STEPS, countryByCode, type LimitKey, type LimitValues } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, Select, Skeleton, Tabs, Textarea, ToggleRow, errorText, useToast } from "@/components/ui";
import { ApiError, patch, post, put } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { CurrencyOne } from "@/components/features/MasterPick";
import { COUNTRY_OPTIONS, Picker, useAct } from "@/components/features/ops/bits";
import { PhoneInput } from "@/components/features/PhoneInput";
import { Card, CompanyLogo, Dial, Fact, None, TONE, amountOf, type Features, type Payment, type People, type PlanInfo, type Profile, type Progress, type Regional, type Usage } from "@/components/features/company/kit";
import { FeaturesView, PaymentList, PeopleBody, UsageBody } from "@/components/features/company/views";

interface Company {
  profile: Profile; plan: PlanInfo; people: People; meters: Usage["meters"]; trend: Usage["trend"]; features: Features; progress: Progress; regional: Regional; commercial: { price?: string | null; currency?: string | null; note?: string; purchasedAt?: string | null };
  limits: { plan: LimitValues; own: Partial<LimitValues>; now: LimitValues }; requests: { id: string; number: number; subject: string; status: string; createdAt: string; messages: { body: string; fromConsole: boolean; createdAt: string }[] }[];
}
type Part = "profile" | "billing" | "limits" | "people" | "features" | "requests";
const day = (d?: string | null) => (d ? d.slice(0, 10) : "");
const fieldErrors = (e: unknown) => Object.fromEntries((e instanceof ApiError ? e.fields : []).map((x) => [x.path.split(".")[0], x.message]));

/** What the SampBidx team sees and decides about one company, next to its subscription: profile, billing, optional limits, people as counts, and its requests. */
export function ClientCompany({ id, onSaved }: { id: string; onSaved: () => void }) {
  const { data: c, mutate, error } = useApi<Company>(`/console/companies/${id}`); const { data: all } = useApi<{ thresholds: Usage["thresholds"] }>("/console/companies"); const [part, setPart] = useState<Part>("profile");
  if (!c) return error ? <p className="card p-6 text-sm text-(--bad)">{errorText(error)}</p> : <Skeleton className="h-96" />;
  const done = async () => { await mutate(); onSaved(); }; const open = c.requests.filter((r) => !["RESOLVED", "CLOSED"].includes(r.status)).length;
  return (
    <div className="co space-y-5">
      <Tabs<Part> value={part} onChange={setPart} tabs={[{ key: "profile", label: "Profile" }, { key: "billing", label: "Price and payments" }, { key: "limits", label: "Limits and usage" }, { key: "people", label: "Hierarchy" }, { key: "features", label: "Feature state" }, { key: "requests", label: <><span>Requests</span>{open > 0 && <b className="ms-1.5 rounded-full bg-(--bad) px-1.5 text-xs text-white">{open}</b>}</> }]} />
      {part === "profile" && <ProfilePart id={id} c={c} done={done} />}
      {part === "billing" && <Billing id={id} c={c} done={done} />}
      {part === "limits" && <><OwnLimits key={JSON.stringify(c.limits.own)} id={id} c={c} done={done} /><UsageBody d={{ meters: c.meters, trend: c.trend, thresholds: all?.thresholds ?? { info: 70, warning: 85, critical: 95 } }} /></>}
      {part === "people" && <PeopleBody p={c.people} company={c.profile.name} plan={c.plan.name} />}
      {part === "features" && <FeaturesView embedded data={c.features} />}
      {part === "requests" && <Requests id={id} c={c} done={done} />}
    </div>
  );
}

function ProfilePart({ id, c, done }: { id: string; c: Company; done: () => Promise<void> }) {
  const p = c.profile; const [edit, setEdit] = useState(false); const v = (x: string | number | null | undefined) => (x ? <span data-no-translate>{x}</span> : <None />);
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <Card title="Company profile" icon={FileText} className="lg:col-span-2" aside={<Button size="sm" variant="soft" onClick={() => setEdit(true)}>Edit</Button>}>
        <div className="mb-5 flex items-center gap-4"><CompanyLogo p={p} size={64} /><div className="min-w-0"><div className="text-lg font-extrabold break-words" data-no-translate>{p.name}</div><div className="text-sm muted break-words" data-no-translate>{p.tagline || p.displayName}</div></div></div>
        <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"><Fact label="Business e-mail">{v(p.email)}</Fact><Fact label="Contact number">{v(p.phone)}</Fact><Fact label="Website">{v(p.website)}</Fact><Fact label="Country">{countryByCode(p.country)?.name ?? <None />}</Fact><Fact label="Registration number">{v(p.registrationNo)}</Fact><Fact label="Tax number">{v(p.taxId)}</Fact><Fact label="Industry">{v(p.industry)}</Fact><Fact label="Primary contact">{v([p.contactName, p.contactEmail].filter(Boolean).join(", "))}</Fact><Fact label="Authorized representative">{v(p.repName)}</Fact><Fact label="Address" className="sm:col-span-2">{v(p.address)}</Fact><Fact label="Time zone">{v(c.regional.configured ? c.regional.timeZone.replace(/_/g, " ") : "")}</Fact></dl>
      </Card>
      <Card title="Setup progress" tone={TONE.violet}><div className="flex items-center gap-4"><Dial percent={c.progress.percent} size={100} width={10} tone={TONE.violet}><b data-no-translate>{c.progress.percent}%</b></Dial><ul className="min-w-0 flex-1 space-y-1 text-xs">{c.progress.steps.map((s) => <li key={s.key} className="flex items-center gap-2"><i className="size-2 shrink-0 rounded-full" style={{ background: s.status === "completed" ? TONE.ok : s.status === "optional" ? TONE.soft : TONE.warn }} /><span>{SETUP_STEPS.find((x) => x.key === s.key)?.label}</span></li>)}</ul></div></Card>
      {edit && <EditProfile id={id} p={p} onClose={() => setEdit(false)} done={done} />}
    </div>
  );
}
function EditProfile({ id, p, onClose, done }: { id: string; p: Profile; onClose: () => void; done: () => Promise<void> }) {
  const [f, setF] = useState<Partial<Profile>>({}); const [bad, setBad] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false); const toast = useToast(); const v = { ...p, ...f };
  const save = async () => { setBusy(true); setBad({}); try { await put(`/console/companies/${id}/profile`, f); await done(); toast({ tone: "ok", text: "Saved" }); onClose(); } catch (e) { setBad(fieldErrors(e)); toast({ tone: "bad", text: errorText(e) }); setBusy(false); } };
  const inp = (k: keyof Profile, label: string, type?: string) => <Field label={label} error={bad[k]}><Input type={type} maxLength={160} value={String(v[k] ?? "")} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>;
  const tel = (k: "phone" | "contactPhone", label: string) => <Field label={label} error={bad[k]}><PhoneInput value={v[k]} country={v.country} onChange={(x) => setF({ ...f, [k]: x })} /></Field>;
  return <Modal open wide icon={FileText} title="Edit company profile" text="The company sees the change at once. It is written into the audit log." onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!Object.keys(f).length} onClick={save}>Save</Button></>}>
    <div className="grid gap-4 sm:grid-cols-2">{inp("name", "Company name")}{inp("displayName", "Workspace name")}{inp("email", "Business e-mail", "email")}{tel("phone", "Contact number")}{inp("website", "Website")}<Field label="Country" error={bad.country}><Picker options={COUNTRY_OPTIONS} label="Country" value={v.country ? [v.country] : []} onChange={(x) => setF({ ...f, country: x[0] ?? "" })} /></Field>{inp("registrationNo", "Registration number")}{inp("taxId", "Tax number")}{inp("contactName", "Primary contact")}{inp("contactEmail", "E-mail of the contact", "email")}{tel("contactPhone", "Phone of the contact")}{inp("repName", "Authorized representative")}</div></Modal>;
}

function Billing({ id, c, done }: { id: string; c: Company; done: () => Promise<void> }) {
  const m = c.commercial; const [f, setF] = useState({ price: m.price ?? "", currency: m.currency ?? c.plan.listPrice?.currency ?? "", note: m.note ?? "", purchasedAt: day(m.purchasedAt) }); const [bad, setBad] = useState<Record<string, string>>({}); const [add, setAdd] = useState(false); const [paid, setPaid] = useState<Payment | null>(null); const [stop, setStop] = useState<{ p: Payment; to: "VOID" | "REFUNDED" } | null>(null); const { act, busy } = useAct(); const toast = useToast();
  const save = async () => { setBad({}); try { await put(`/console/companies/${id}/commercial`, { price: f.price || null, currency: f.price ? f.currency || null : null, note: f.note, purchasedAt: f.purchasedAt || null }); await done(); toast({ tone: "ok", text: "Saved" }); } catch (e) { setBad(fieldErrors(e)); toast({ tone: "bad", text: errorText(e) }); } };
  const set = (p: Payment, body: object, ok: string) => act("pay", async () => { await patch(`/console/companies/${id}/payments/${p.id}`, body); await done(); setPaid(null); setStop(null); }, ok);
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[1fr_1.6fr]">
      <Card title="Price and agreement" icon={Tag} tone={TONE.violet}><div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2"><Field label="Own price" hint={c.plan.listPrice ? <><span>Price of the plan</span> <span data-no-translate>{c.plan.listPrice.amount} {c.plan.listPrice.currency}</span></> : undefined} error={bad.price}><Input inputMode="decimal" placeholder="Follows the plan" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field><Field label="Currency" error={bad.currency}><CurrencyOne plain value={f.currency} onChange={(currency) => setF({ ...f, currency })} /></Field></div>
        <Field label="Purchased on" hint={<><span>Empty: the day the account was created</span></>} error={bad.purchasedAt}><Input type="date" value={f.purchasedAt} onChange={(e) => setF({ ...f, purchasedAt: e.target.value })} /></Field>
        <Field label="Special agreement" hint="The company's Super Admins can read this text" error={bad.note}><Textarea maxLength={2000} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field><Button loading={busy === "save"} onClick={save}>Save</Button></div></Card>
      <Card title="Payments" icon={Wallet} tone={TONE.ok} plain aside={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setAdd(true)}>New invoice</Button>}>
        {!c.plan.payments?.length ? <Empty icon={<ReceiptText className="size-7" />} title="No invoice yet" text="Write the first one. The company can download it as a PDF." /> : <PaymentList rows={c.plan.payments} base={`/api/console/companies/${id}/payments`} actions={(p) => <>{p.status === "DUE" && <><Button size="sm" variant="soft" onClick={() => setPaid(p)}>Mark as paid</Button><Button size="sm" variant="ghost" onClick={() => setStop({ p, to: "VOID" })}>Cancel invoice</Button></>}{p.status === "PAID" && <Button size="sm" variant="ghost" onClick={() => setStop({ p, to: "REFUNDED" })}>Paid back</Button>}</>} />}
      </Card>
      {add && <NewInvoice id={id} c={c} onClose={() => setAdd(false)} done={done} />}
      {paid && <MarkPaid p={paid} busy={!!busy} onClose={() => setPaid(null)} onSave={(b) => void set(paid, { status: "PAID", ...b }, "Marked as paid")} />}
      <Modal open={!!stop} onClose={() => setStop(null)} title={stop?.to === "VOID" ? "Cancel this invoice?" : "Mark as paid back?"} footer={<><Button variant="ghost" onClick={() => setStop(null)}>Close</Button><Button variant="danger" loading={!!busy} onClick={() => void set(stop!.p, { status: stop!.to }, "Saved")}>Confirm</Button></>}><p className="text-sm"><b data-no-translate>{stop?.p.number}</b>: <span>This cannot be taken back. The company is told about it.</span></p></Modal>
    </div>
  );
}
function MarkPaid({ p, busy, onClose, onSave }: { p: Payment; busy: boolean; onClose: () => void; onSave: (b: { paidAt: string | null; method: string | null; reference: string | null }) => void }) {
  const [f, setF] = useState({ paidAt: new Date().toISOString().slice(0, 10), method: "", reference: "" });
  return <Modal open icon={Wallet} title="Payment received" text={p.number} onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={() => onSave({ paidAt: f.paidAt || null, method: f.method || null, reference: f.reference || null })}>Mark as paid</Button></>}><div className="grid gap-4 sm:grid-cols-2"><Field label="Received on"><Input type="date" value={f.paidAt} onChange={(e) => setF({ ...f, paidAt: e.target.value })} /></Field><Field label="Way of payment"><Input maxLength={60} placeholder="Bank transfer" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })} /></Field><Field label="Reference" className="sm:col-span-2"><Input maxLength={120} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field></div></Modal>;
}
function NewInvoice({ id, c, onClose, done }: { id: string; c: Company; onClose: () => void; done: () => Promise<void> }) {
  const [f, setF] = useState({ planName: c.plan.name ?? "", description: "", amount: c.plan.price?.amount ?? "", currency: c.plan.price?.currency ?? "USD", taxLabel: "", taxAmount: "", periodFrom: "", periodTo: "", dueAt: "", paid: false, method: "", reference: "" }); const [bad, setBad] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false); const toast = useToast();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }); const inp = (k: "planName" | "amount" | "taxLabel" | "taxAmount" | "periodFrom" | "periodTo" | "dueAt" | "method" | "reference", label: string, o: { type?: string; placeholder?: string } = {}) => <Field label={label} error={bad[k]}><Input {...o} value={f[k]} onChange={set(k)} /></Field>;
  const save = async () => { setBusy(true); setBad({}); try { await post(`/console/companies/${id}/payments`, { ...f, taxAmount: f.taxAmount || "0", periodFrom: f.periodFrom || null, periodTo: f.periodTo || null, dueAt: f.dueAt || null, method: f.method || null, reference: f.reference || null }); await done(); toast({ tone: "ok", text: "Invoice written" }); onClose(); } catch (e) { setBad(fieldErrors(e)); toast({ tone: "bad", text: errorText(e) }); setBusy(false); } };
  return <Modal open wide icon={ReceiptText} title="New invoice" text="The number is given automatically. The company's Super Admins are told about it." onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={save}>Write invoice</Button></>}>
    <div className="grid gap-4 sm:grid-cols-3">{inp("planName", "Paid for")}{inp("amount", "Amount without tax", { placeholder: "499.00" })}<Field label="Currency" error={bad.currency}><CurrencyOne plain value={f.currency} onChange={(currency) => setF({ ...f, currency })} /></Field>{inp("taxLabel", "Name of the tax", { placeholder: "GST 18%" })}{inp("taxAmount", "Tax amount", { placeholder: "0.00" })}{inp("dueAt", "Due on", { type: "date" })}{inp("periodFrom", "Period from", { type: "date" })}{inp("periodTo", "Period to", { type: "date" })}<Field label="Text on the invoice" className="sm:col-span-3" error={bad.description}><Textarea className="min-h-16!" maxLength={500} value={f.description} onChange={set("description")} /></Field><div className="sm:col-span-3"><ToggleRow label="Already paid" checked={f.paid} onChange={(paid) => setF({ ...f, paid })} /></div>{f.paid && <>{inp("method", "Way of payment")}{inp("reference", "Reference")}</>}</div></Modal>;
}

/** Fields for the optional limits. "" follows the plan (or sets none in a plan), "none" lifts it for one company. */
export const OPTIONAL_LIMITS = LIMITS.filter((l) => l.key !== "users" && l.key !== "storageGb");
function OwnLimits({ id, c, done }: { id: string; c: Company; done: () => Promise<void> }) {
  const [f, setF] = useState<Record<string, string>>(() => Object.fromEntries(OPTIONAL_LIMITS.map((l) => [l.key, l.key in c.limits.own ? (c.limits.own[l.key] === null ? "none" : String(c.limits.own[l.key])) : ""]))); const { act, busy } = useAct(); const used = (k: LimitKey) => c.meters.find((m) => m.key === k)?.used ?? 0;
  const save = () => act("save", async () => { await put(`/console/companies/${id}/limits`, Object.fromEntries(Object.entries(f).filter(([, v]) => v !== "").map(([k, v]) => [k, v === "none" ? null : Number(v)]))); await done(); }, "Limits saved");
  return <Card title="Optional limits of this company" icon={Gauge} tone={TONE.electric} plain><p className="mb-4 text-sm muted">Users and storage are set under Capacity. The limits here are optional: empty follows the plan. Lowering a limit never removes anything; the company just cannot add more.</p>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{OPTIONAL_LIMITS.map((l) => { const plan = c.limits.plan[l.key]; const mode = f[l.key] === "" ? "plan" : f[l.key] === "none" ? "none" : "own"; return <div key={l.key} className="rounded-2xl border p-3"><div className="mb-2 text-sm font-bold">{l.label}</div><Select aria-label={l.label} value={mode} onChange={(e) => setF({ ...f, [l.key]: e.target.value === "plan" ? "" : e.target.value === "none" ? "none" : String(plan ?? (used(l.key) || 1)) })}><option value="plan">Follow the plan</option><option value="own">Own number</option><option value="none">No limit</option></Select>{mode === "own" && <Input type="number" min={l.key === "superAdmins" ? 1 : 0} aria-label={`${l.label}, number`} className="mt-2" value={f[l.key]} onChange={(e) => setF({ ...f, [l.key]: e.target.value || "0" })} />}<div className="mt-2 text-xs muted"><span>Plan</span>: {plan === null ? <span>no limit</span> : <span data-no-translate>{amountOf(l.key, plan)}</span>} · <span>Used</span>: <span data-no-translate>{amountOf(l.key, used(l.key))}</span></div></div>; })}</div>
    <Button className="mt-5" loading={!!busy} onClick={save}>Save limits</Button></Card>;
}

function Requests({ id, c, done }: { id: string; c: Company; done: () => Promise<void> }) {
  const [text, setText] = useState<Record<string, string>>({}); const { act, busy } = useAct();
  if (!c.requests.length) return <Empty icon={<MessageSquareReply className="size-7" />} title="No requests" text="Questions and wishes from Company Setup appear here and in the support inbox." />;
  return <div className="space-y-3">{c.requests.map((r) => { const open = !["RESOLVED", "CLOSED"].includes(r.status); return <article key={r.id} className="co-card co-edge p-4 ps-5" style={{ "--tone": open ? TONE.warn : TONE.ok } as React.CSSProperties}><div className="flex flex-wrap items-center gap-2"><b>{r.subject}</b><span className="text-xs muted" data-no-translate>#{r.number} · {fmtDateTime(r.createdAt)}</span><Badge tone={open ? "warn" : "ok"}>{open ? "Open" : "Answered"}</Badge></div>
    <div className="mt-3 space-y-2 text-sm">{r.messages.map((m, i) => <p key={i} className={`rounded-xl p-3 whitespace-pre-line break-words ${m.fromConsole ? "ms-6 bg-(--accent)/12" : "me-6 bg-(--surface-2)"}`} data-no-translate>{m.body}</p>)}</div>
    {open && <div className="mt-3 flex flex-wrap items-end gap-2"><Textarea aria-label="Your answer" placeholder="Your answer" className="min-h-16! min-w-56 flex-1" maxLength={1500} value={text[r.id] ?? ""} onChange={(e) => setText({ ...text, [r.id]: e.target.value })} /><Button loading={busy === r.id} disabled={(text[r.id] ?? "").trim().length < 2} onClick={() => void act(r.id, async () => { await post(`/console/companies/${id}/requests/${r.id}/answer`, { text: text[r.id] }); await done(); }, "Answer sent")}>Answer and close</Button></div>}</article>; })}</div>;
}
