"use client";
import { AlertTriangle, Building2, CheckCircle2, FileText, FlaskConical, History, LayoutDashboard, Scale, Settings2, ShieldCheck, Workflow } from "lucide-react";
import { Badge, Button, Empty, PageHeader, Skeleton, errorText } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { cx } from "@/lib/format";
import { useQuery } from "./ops/bits";
import { ClausesTab, EntriesTab } from "./terms/Library";
import { ApprovalsTab, AreasTab, HistoryTab, SettingsTab, TryTab } from "./terms/Setup";
import type { Rights } from "./terms/shared";

const TABS = [["overview", "Overview", LayoutDashboard], ["clauses", "Clauses", Scale], ["templates", "Templates", FileText], ["rules", "Rules", Workflow], ["areas", "Industries and services", Building2], ["approvals", "Approvals", CheckCircle2], ["try", "Try it out", FlaskConical], ["history", "History", History], ["settings", "Settings", Settings2]] as const;
type Tab = (typeof TABS)[number][0]; type Count = { total: number; live: number; drafts: number };
interface Overview extends Rights { clauses: Count; templates: Count; rules: Count; waiting: number; exceptions: number; documents: number; required: boolean; starter: boolean; vendor: number; areas: { key: string; name: string; templates: string[] }[] }

/** Terms & Conditions Management: everything a bid needs to carry the right terms by itself. */
export function TermsLibrary() {
  const { q, set } = useQuery(); const tab = (TABS.some(([k]) => k === q.tab) ? q.tab : "overview") as Tab; const { data: o } = useApi<Overview>("/terms/overview"); const open = (o?.waiting ?? 0) + (o?.exceptions ?? 0);
  return (
    <div className="space-y-5">
      <PageHeader title="Terms & Conditions Management" subtitle="Clauses, templates and rules for every industry you work in. The right terms go into each bid and with the e-mail to the client." />
      <nav aria-label="Terms and conditions" className="scroll-thin -mx-1 overflow-x-auto px-1 pb-1"><div role="tablist" className="flex w-max gap-1 md:w-fit md:flex-wrap rounded-xl border bg-(--surface-2) p-1">{TABS.map(([k, l, Icon]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => set({ tab: k === "overview" ? null : k })} className={cx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-semibold", tab === k ? "bg-(--surface-solid) shadow-sm" : "muted hover:text-(--text)")}><Icon className="size-4" /><span>{l}</span>{k === "approvals" && open > 0 && <Badge tone="warn">{open}</Badge>}</button>)}</div></nav>
      {tab === "overview" && <OverviewTab go={(t) => set({ tab: t })} />}{tab === "clauses" && <ClausesTab />}{tab === "templates" && <EntriesTab key="t" kind="template" />}{tab === "rules" && <EntriesTab key="r" kind="rule" />}{tab === "areas" && <AreasTab />}{tab === "approvals" && <ApprovalsTab />}{tab === "try" && <TryTab />}{tab === "history" && <HistoryTab />}{tab === "settings" && <SettingsTab />}
    </div>
  );
}
function OverviewTab({ go }: { go: (t: Tab) => void }) {
  const { data: o, error } = useApi<Overview>("/terms/overview"); if (!o) return error ? <div className="card"><Empty title="Not available" text={errorText(error)} /></div> : <Skeleton className="h-72" />;
  const box = (t: Tab, l: string, n: number, sub: React.ReactNode, warn?: boolean) => <button key={l} type="button" onClick={() => go(t)} className={cx("card min-w-0 p-4 text-start transition hover:-translate-y-0.5", warn && "border-(--warn)!")}><div className="text-xs font-semibold muted">{l}</div><div className="mt-1 text-2xl font-extrabold tabular-nums">{n}</div><div className="text-xs muted">{sub}</div></button>; const drafts = (c: Count) => <><span>{c.drafts}</span> <span>not published</span></>;
  return (
    <div className="space-y-5">
      {o.starter && <section className="card flex flex-wrap items-start gap-3 border-(--accent)! p-5 text-sm"><ShieldCheck className="mt-0.5 size-5 shrink-0 text-(--accent)" /><div className="min-w-0 flex-1 basis-64"><b>Please read the first setup</b><p className="muted">These clauses came with the setup and are in use. Read them once, change what does not fit, and let a lawyer look at the clauses about tax, liability and the law of a country.</p></div><Button size="sm" variant="soft" onClick={() => go("clauses")}>Open the clauses</Button></section>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">{box("clauses", "Published clauses", o.clauses.live, drafts(o.clauses))}{box("templates", "Published templates", o.templates.live, drafts(o.templates))}{box("rules", "Published rules", o.rules.live, drafts(o.rules))}{box("approvals", "Waiting for approval", o.waiting + o.exceptions, <><span>{o.exceptions}</span> <span>for one bid</span></>, o.waiting + o.exceptions > 0)}{box("clauses", "Vendor clauses", o.vendor, "Kept apart from client terms")}</div>
      <section className="card space-y-3 p-5"><h2 className="font-extrabold">Industries</h2><p className="text-sm muted">Each industry needs at least one published template. Without one, the general template is used.</p><ul className="divide-y">{o.areas.map((a) => <li key={a.key} className="flex flex-wrap items-center gap-2 py-2.5 text-sm"><b className="min-w-44" data-no-translate>{a.name}</b>{a.templates.length ? a.templates.map((t) => <Badge key={t} tone="ok"><span data-no-translate>{t}</span></Badge>) : <span className="inline-flex items-center gap-1.5 text-(--warn)"><AlertTriangle className="size-4" /><span>No published template of its own yet</span></span>}</li>)}</ul><div className="flex flex-wrap gap-2"><Button size="sm" variant="soft" onClick={() => go("areas")}>Industries and services</Button><Button size="sm" variant="soft" onClick={() => go("templates")}>Open the templates</Button><Button size="sm" variant="ghost" onClick={() => go("try")}>Try what a bid would get</Button></div></section>
    </div>
  );
}
