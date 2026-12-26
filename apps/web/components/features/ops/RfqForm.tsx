"use client";
import Link from "next/link";
import { Badge, Field, Input, Select, Textarea, FormSection, type SectionTone } from "@/components/ui";
import { Building2, ClipboardList, Globe2, type LucideIcon } from "lucide-react";
import { ClientPick } from "../bids/ClientPick";
import { OwnerPick } from "../performance/OwnerPick";
import { MasterMany, MasterOne, CurrencyOne } from "../MasterPick";
import { COUNTRY_OPTIONS, Picker, PRIORITY_OPTIONS, dayStart, fromLocal, toLocal } from "./bits";

export interface RfqForm {
  title: string; clientId: string; clientCompany: string; contactName: string; contactEmail: string; contactPhone: string; countries: string[]; industry: string; projectCategory: string; priority: string; receivedAt: string; dueAt: string; projectStartAt: string; projectDuration: string; description: string; budget: string; currency: string;
  sampleSize: string; audience: string; methodology: string; ir: string; loi: string; targetCompletes: string; languages: string; timeline: string; notes: string; relationshipOwnerId: string; estimatedValue: string; expectedRevenue: string;
}
export const EMPTY_RFQ: RfqForm = { title: "", clientId: "", clientCompany: "", contactName: "", contactEmail: "", contactPhone: "", countries: [], industry: "", projectCategory: "", priority: "NORMAL", receivedAt: "", dueAt: "", projectStartAt: "", projectDuration: "", description: "", budget: "", currency: "USD", sampleSize: "", audience: "", methodology: "", ir: "", loi: "", targetCompletes: "", languages: "", timeline: "", notes: "", relationshipOwnerId: "", estimatedValue: "", expectedRevenue: "" };
type Rec = Record<string, unknown> & { spec?: Record<string, unknown> };
export function rfqToForm(r: Rec): RfqForm {
  const s = (v: unknown) => (v === null || v === undefined ? "" : String(v)); const spec = r.spec ?? {};
  return { title: s(r.title), clientId: s(r.clientId), clientCompany: s(r.clientCompany), contactName: s(r.contactName), contactEmail: s(r.contactEmail), contactPhone: s(r.contactPhone), countries: (r.countries as string[]) ?? [], industry: s(r.industry), projectCategory: s(r.projectCategory), priority: s(r.priority) || "NORMAL", receivedAt: toLocal(r.receivedAt as string), dueAt: toLocal(r.dueAt as string), projectStartAt: s(r.projectStartAt).slice(0, 10), projectDuration: s(r.projectDuration), description: s(r.description), budget: s(r.budget), currency: s(r.currency) || "USD", sampleSize: s(spec.sampleSize), audience: s(spec.audience), methodology: s(spec.methodology), ir: s(spec.ir), loi: s(spec.loi), targetCompletes: s(spec.targetCompletes), languages: s(spec.languages), timeline: s(spec.timeline), notes: s(spec.notes), relationshipOwnerId: s(r.relationshipOwnerId), estimatedValue: s(r.estimatedValue), expectedRevenue: s(r.expectedRevenue) };
}
const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(/[, ]/g, "")));
export function formToRfq(f: RfqForm) {
  const { sampleSize, audience, methodology, ir, loi, targetCompletes, languages, timeline, notes, ...r } = f;
  return { ...r, clientId: r.clientId || null, relationshipOwnerId: r.relationshipOwnerId || undefined, estimatedValue: r.estimatedValue.replace(/[, ]/g, "") || null, expectedRevenue: r.expectedRevenue.replace(/[, ]/g, "") || null, budget: r.budget.replace(/[, ]/g, "") || null, currency: r.currency || null, receivedAt: fromLocal(r.receivedAt) ?? undefined, dueAt: fromLocal(r.dueAt), projectStartAt: r.projectStartAt || null, spec: { sampleSize: num(sampleSize), ir: num(ir), loi: num(loi), audience, methodology, targetCompletes, languages, timeline, notes } };
}

/** What the client asked for. Once a bid exists, countries and sample are kept in its own table, so `spec` is off there. */
export function RfqFields({ f, setF, disabled, priority = true, spec = true, was }: { /** The saved owner: changing it needs its own right */ was?: string; f: RfqForm; setF: (f: RfqForm) => void; disabled?: boolean; priority?: boolean; spec?: boolean }) {
  const s = (k: keyof RfqForm) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const inp = (k: keyof RfqForm, label: string, p: React.InputHTMLAttributes<HTMLInputElement> = {}, cls?: string) => <Field label={label} className={cls}><Input value={f[k] as string} onChange={s(k)} disabled={disabled} {...p} /></Field>;
  const one = (k: keyof RfqForm, label: string, list: string) => <Field label={label}><MasterOne list={list} label={label} disabled={disabled} value={f[k] as string} onChange={(v) => setF({ ...f, [k]: v })} /></Field>;
  const many = (k: keyof RfqForm, label: string, list: string) => <Field label={label}><MasterMany list={list} label={label} disabled={disabled} value={f[k] as string} onChange={(v) => setF({ ...f, [k]: v })} /></Field>;
  const LOOK: Record<string, [LucideIcon, SectionTone]> = { Client: [Building2, "company"], Project: [ClipboardList, "text"], "Countries and sample": [Globe2, "place"] };
  const box = (title: string, body: React.ReactNode, open = true, grid = true) => <FormSection fold start={open} title={title} icon={LOOK[title][0]} tone={LOOK[title][1]} cols={grid ? 3 : 1}>{body}</FormSection>;
  return (
    <div className="space-y-4">
      {box("Client", <><ClientPick narrow disabled={disabled} value={{ clientId: f.clientId, contactId: "", contactName: f.contactName, contactEmail: f.contactEmail, contactPhone: f.contactPhone }} start={{ name: f.clientCompany, person: f.contactName, email: f.contactEmail, phone: f.contactPhone }} onChange={(v) => setF({ ...f, clientId: v.clientId, contactName: v.contactName, contactEmail: v.contactEmail, contactPhone: v.contactPhone })} />
        {!f.clientId && f.clientCompany && <p className="mt-3 text-sm"><span className="muted">Not in your list yet:</span> <b data-no-translate>{f.clientCompany}</b>. <span className="muted">Press + to add it with the details found.</span></p>}
        <div className="mt-4 border-t pt-4"><OwnerPick value={f.relationshipOwnerId} was={was} disabled={disabled} onChange={(v) => setF({ ...f, relationshipOwnerId: v })} /></div></>, true, false)}
      {box("Project", <>
        {inp("title", "Bid title", { placeholder: "Snack usage study, US and Germany" }, "sm:col-span-2 lg:col-span-3")}
        {one("projectCategory", "Project category", "projectCategories")}{one("industry", "Industry", "industries")}
        <Field label="Priority" hint={priority ? undefined : "Set by an Admin"}><Select value={f.priority} disabled={disabled || !priority} onChange={s("priority")}>{PRIORITY_OPTIONS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</Select></Field>
        {inp("receivedAt", "Received", { type: "datetime-local", min: dayStart() })}{inp("dueAt", "Submission deadline", { type: "datetime-local", min: dayStart() })}
        {one("timeline", "Fieldwork timeline", "timelines")}{inp("budget", "Client's budget", { inputMode: "decimal" })}{inp("estimatedValue", "Estimated project value", { inputMode: "decimal" })}{inp("expectedRevenue", "Expected revenue", { inputMode: "decimal" })}
        {spec && <Field label="Currency"><CurrencyOne clearable disabled={disabled} value={f.currency} onChange={(v) => setF({ ...f, currency: v })} /></Field>}
        {inp("targetCompletes", "Target completes per group", {}, "sm:col-span-2")}
        <Field label="Project description" className="sm:col-span-2 lg:col-span-3"><Textarea value={f.description} disabled={disabled} onChange={s("description")} /></Field>
        <Field label="Other requirements" className="sm:col-span-2 lg:col-span-3"><Textarea className="min-h-16" value={f.notes} disabled={disabled} onChange={s("notes")} /></Field>
      </>)}
      {spec && box("Countries and sample", <>
        <Field label="Countries"><Picker multiple label="Countries" disabled={disabled} options={COUNTRY_OPTIONS} value={f.countries} onChange={(v) => setF({ ...f, countries: v })} /></Field>
        {inp("sampleSize", "Sample size", { inputMode: "numeric" })}{inp("loi", "Length of interview (minutes)", { inputMode: "numeric" })}{inp("ir", "Incidence rate (%)", { inputMode: "decimal" })}
        {many("audience", "Target audience", "audiences")}{many("methodology", "Methodology", "methodologies")}{many("languages", "Languages", "languages")}
      </>)}
    </div>
  );
}

export type Dup = { id: string | null; ref: string; title: string | null; score: number; reasons: string[]; owner: string | null; stage: string };
export function DupList({ dups, base }: { dups: Dup[]; base: string }) {
  return <ul className="space-y-2 text-sm">{dups.map((d) => <li key={d.ref} className="rounded-xl border p-3"><div className="flex flex-wrap items-center gap-2"><b className="font-mono">{d.id ? <Link href={`${base}/rfqs/${d.id}`} target="_blank" className="text-(--accent)">{d.ref}</Link> : d.ref}</b>{d.title && <span data-no-translate>{d.title}</span>}<Badge tone={d.score >= 80 ? "bad" : "warn"}>{d.score}% match</Badge></div><div className="mt-1 text-xs muted">{d.reasons.join(", ")}. {d.owner ? `Handled by ${d.owner}.` : "Not assigned yet."}</div></li>)}</ul>;
}
