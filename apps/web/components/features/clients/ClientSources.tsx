"use client";
import Link from "next/link";
import { ArrowLeft, ArrowRight, CheckCircle2, ClipboardSignature, Cloud, Code2, Copy, ExternalLink, FileSpreadsheet, Link2, Mail, PenLine, RefreshCw, Settings2, ShieldCheck } from "lucide-react";
import { Badge, Button, Input, Item, PageHeader, Skeleton, Stagger, ToggleRow, useToast } from "@/components/ui";
import { put } from "@/lib/api";
import { canDo, useApi, useMe } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { fmtDateTime, numLocale } from "@/lib/format";
import { useAct } from "../ops/bits";
import { sampforceState, useOverview, useSampforceSync } from "./ClientsHub";
import { AppMark } from "@/components/brand/AppBrand";
import { SOURCE_LOOK, tint } from "./bits";

type FormCfg = { kind: string; enabled: boolean; url: string; embed: string; mapping: Record<string, string> };

/** Every way a client can reach the list, with its real state and the next step. */
export function ClientSources() {
  const { data: me } = useMe(); const { data: o, mutate } = useOverview(); const { busy: syncing, sync } = useSampforceSync(() => mutate()); const { busy, act } = useAct(); const toast = useToast();
  const forms = useApi<FormCfg[]>(o?.form?.canShare ? "/onboarding/forms" : null); const form = forms.data?.find((x) => x.kind === "CLIENT");
  const mayEdit = canDo(me, "clients", "edit"), mayImport = canDo(me, "client_import", "import"); const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); toast({ tone: "ok", text: "Copied" }); } catch { toast({ tone: "bad", text: "Copying is blocked in this browser. Mark the text and copy it." }); } };
  if (!o) return <Skeleton className="h-96" />;
  const s = o.sampforce, on = s?.status === "CONNECTED", [label, tone] = sampforceState(s?.status ?? "");
  return (
    <div>
      <PageHeader title="Client sources" subtitle="Choose how clients reach your list. Every way ends in the same place, and nobody is added twice." actions={<Link href={`${APP}/dashboards/clients?tab=clients`}><Button variant="ghost" icon={<ArrowLeft className="size-4 rtl:rotate-180" />}>Back to clients</Button></Link>} />
      <Stagger className="grid gap-5 xl:grid-cols-2">
        {s && <Panel k="SAMPFORCE" Icon={Cloud} title="SampForce" text="Clients your sales team wins in SampForce arrive here, with contacts and later changes." state={<Badge tone={tone}>{on && <CheckCircle2 className="size-3.5" />}{label}</Badge>} n={o.bySource.SAMPFORCE}>
          {on ? <>
            <dl className="grid gap-3 rounded-2xl bg-(--surface-2) p-4 text-sm sm:grid-cols-2">{([["Organisation there", s.organisation], ["Kind of connection", s.sandbox ? "Test connection" : "Live connection"], ["Last read", s.lastSyncAt ? fmtDateTime(s.lastSyncAt) : "Not yet"], ["Reads by itself", s.autoSync ? "Yes" : "No"]] as const).map(([l, v]) => <div key={l}><dt className="text-xs muted">{l}</dt><dd className="font-semibold">{v || "—"}</dd></div>)}</dl>
            <div className="flex flex-wrap gap-2">{s.canSync && <Button loading={syncing} icon={<RefreshCw className="size-4" />} onClick={sync}>Read clients now</Button>}{s.canSetUp && <Link href={`${APP}/integrations/sampforce`}><Button variant="soft" icon={<Settings2 className="size-4" />}>Connection settings</Button></Link>}</div></>
            : <><ol className="space-y-3 text-sm">{["Ask the SampForce team for an API key. The document for them is in Integrations.", "Enter the address and the key under Integrations, SampForce.", "Run the test. Only when it passes, clients are read."].map((t, i) => <li key={t} className="flex gap-3"><span className="pick-solid grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold">{i + 1}</span><span>{t}</span></li>)}</ol>
              {s.lastError && s.status === "CONNECTION_ERROR" && <p className="rounded-xl border border-(--bad)! p-3 text-sm text-(--bad)">{s.lastError}</p>}
              {s.canSetUp ? <Link href={`${APP}/integrations/sampforce`} className="w-fit"><Button>Set up the connection<ArrowRight className="size-4 rtl:rotate-180" /></Button></Link> : <p className="text-sm muted">A Super Admin sets up this connection.</p>}</>}
        </Panel>}
        <Panel k="IMPORT" Icon={FileSpreadsheet} title="File import" text="Bring a list from Excel, another CRM or an old database." state={<Badge>Excel or CSV</Badge>} n={o.bySource.IMPORT}>
          <ul className="space-y-2 text-sm">{["Any order of columns, any headings", "Duplicates are found before saving", "A report for the rows that need work"].map((t) => <li key={t} className="flex items-center gap-2.5"><CheckCircle2 className="size-4 shrink-0 text-(--pick)" />{t}</li>)}</ul>
          <div className="flex flex-wrap gap-2">{mayImport && <Link href={`${APP}/clients/import`}><Button>Import a file<ArrowRight className="size-4 rtl:rotate-180" /></Button></Link>}{mayImport && <a href="/api/imports/clients/template?format=xlsx" download><Button variant="soft" tabIndex={-1}>Download the template</Button></a>}</div>
        </Panel>
        {o.form && <Panel k="FORM" Icon={ClipboardSignature} title="Client form" text="Send one link. New clients enter their own details, you approve them." state={<Badge tone={o.form.open ? "ok" : "neutral"}>{o.form.open ? "Form is open" : "Form is closed"}</Badge>} n={o.bySource.FORM}>
          {o.form.canShare ? !form ? <Skeleton className="h-32" /> : <>
            <ToggleRow checked={form.enabled} disabled={busy === "open"} label={form.enabled ? "New clients can fill in the form" : "The form is closed"} onChange={(v) => act("open", async () => { await put("/onboarding/forms/CLIENT", { enabled: v, mapping: form.mapping }); await Promise.all([forms.mutate(), mutate()]); }, v ? "The form is open" : "The form is closed")} />
            {form.enabled && <><div className="flex gap-2"><Input readOnly aria-label="Link to the client form" dir="ltr" value={form.url} onFocus={(e) => e.target.select()} /><Button icon={<Copy className="size-4" />} onClick={() => copy(form.url)}>Copy</Button></div>
              <div className="flex flex-wrap gap-2"><a href={form.url} target="_blank" rel="noreferrer"><Button size="sm" variant="soft" icon={<ExternalLink className="size-3.5" />}>Open the form</Button></a><a href={`mailto:?subject=${encodeURIComponent("Your details for our records")}&body=${encodeURIComponent(`Hello,\n\nplease enter your company details here:\n${form.url}\n\nThank you.`)}`}><Button size="sm" variant="soft" icon={<Mail className="size-3.5" />}>Send by email</Button></a><Button size="sm" variant="soft" icon={<Code2 className="size-3.5" />} onClick={() => copy(form.embed)}>Copy code for your website</Button></div></>}
          </> : <p className="text-sm muted">A Super Admin opens and shares this form.</p>}
          <Link href={`${APP}/onboarding/clients`} className="way-go"><Link2 className="size-4" /><span>{o.form.waiting ? "See who is waiting" : "All received forms"}</span>{!!o.form.waiting && <span className="pick-solid grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-xs">{o.form.waiting}</span>}</Link>
        </Panel>}
        <Panel k="MANUAL" Icon={PenLine} title="Added by hand" text="A guided form for one client, with your lists of industries, places and job titles." n={o.bySource.MANUAL + o.bySource.BID}>
          <p className="text-sm muted">Clients added while writing a bid are here too, with their own label.</p>{mayEdit && <Link href={`${APP}/clients/new`} className="w-fit"><Button>New client<ArrowRight className="size-4 rtl:rotate-180" /></Button></Link>}
        </Panel>
      </Stagger>
      <div className="card mt-5 flex flex-wrap items-start gap-4 p-5"><span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-(--surface-2) text-(--ok)"><ShieldCheck className="size-6" /></span><div className="min-w-60 flex-1"><h2 className="font-extrabold">How duplicates are prevented</h2><p className="mt-1 text-sm muted">Every way compares the website, the tax ID, the registration number and the company name. A known client is completed instead of copied, and what your team wrote is never replaced.</p></div></div>
    </div>
  );
}

function Panel({ k, Icon, title, text, state, n, children }: { k: keyof typeof SOURCE_LOOK; Icon: typeof Cloud; title: string; text: string; state?: React.ReactNode; n: number; children: React.ReactNode }) {
  return (
    <Item className="h-full"><section style={tint(SOURCE_LOOK[k].tone)} className="card relative flex h-full flex-col gap-4 overflow-hidden p-6">
      <span aria-hidden className="absolute -end-10 -top-14 size-44 rounded-full bg-(--pick) opacity-[0.08]" />
      <header className="relative flex items-start gap-4">{k === "SAMPFORCE" ? <AppMark app="sampforce" size={60} tile /> : <span className="pick-solid grid size-13 shrink-0 place-items-center rounded-2xl shadow-lg"><Icon className="size-6" /></span>}<div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-extrabold">{title}</h2>{state}</div><p className="mt-0.5 text-sm muted">{text}</p></div><div className="text-end"><b className="block text-2xl font-extrabold tabular-nums">{n.toLocaleString(numLocale())}</b><span className="text-xs muted">clients</span></div></header>
      <div className="relative flex flex-1 flex-col justify-end gap-4">{children}</div>
    </section></Item>
  );
}
