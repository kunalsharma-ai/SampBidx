"use client";
import { use, useEffect, useState } from "react";
import { motion } from "motion/react";
import { ArrowRight, Check, Clock3, Copy, FileLock2, ListChecks, MessageCircle } from "lucide-react";
import type { OnboardingKind } from "@sampbidx/core";
import { OnboardingForm } from "@/components/features/Onboarding";
import { DOCUMENTS, REVIEW, formSteps } from "@/components/features/OnboardingLook";
import { OpenFormLists } from "@/components/features/MasterPick";
import { Confetti, tint } from "@/components/features/clients/bits";
import { Button, Empty, Skeleton } from "@/components/ui";
import { post } from "@/lib/api";
import { useApi } from "@/lib/hooks";

interface Def { organisation: string; logoUrl: string | null; accent: string | null; kind: OnboardingKind }

/** Public client or vendor onboarding form, opened from a shared or embedded link. */
export default function PublicForm({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const { data, error } = useApi<Def>(`/public/onboarding/${token}`, { revalidateOnFocus: false });
  const [done, setDone] = useState<string | null>(null); const [open, setOpen] = useState(false); const [embed, setEmbed] = useState(false); const [copied, setCopied] = useState(false);
  // Inside another website, and for somebody who had started already, the form opens at once.
  useEffect(() => { const e = new URLSearchParams(window.location.search).has("embed"); setEmbed(e); let begun = false; try { begun = !!sessionStorage.getItem(`sbx-form-${token}`); } catch { /* private window */ } if (e || begun) setOpen(true); }, [token]);
  const client = data?.kind === "CLIENT"; const steps = data ? [...formSteps(data.kind), DOCUMENTS, REVIEW] : [];
  /* eslint-disable-next-line @next/next/no-img-element */
  const logo = data?.logoUrl ? <img src={data.logoUrl} alt="" className="h-10 w-auto max-w-40 object-contain" /> : data && <span aria-hidden data-no-translate className="grid size-11 place-items-center rounded-2xl bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-lg font-extrabold text-(--accent-ink)">{data.organisation.trim()[0]?.toUpperCase()}</span>;
  return (
    <div className="ws ws-public mode-light relative min-h-screen overflow-x-clip bg-(--bg) text-(--text)" style={data?.accent ? ({ "--accent": data.accent, "--accent-2": `color-mix(in oklab, ${data.accent} 60%, #ff9f1c)` } as React.CSSProperties) : undefined}>
      {!embed && <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[34rem] overflow-hidden"><span className="blob -left-24 -top-24 size-96 bg-(--accent) opacity-25! blur-[90px]!" /><span className="blob -right-20 top-10 size-96 bg-(--accent-2) opacity-25! blur-[90px]!" style={{ animationDelay: "-6s" }} /></div>}
      <div className="relative mx-auto max-w-5xl px-4 py-6 sm:py-10">
        {!embed && <header className="mb-8 flex items-center gap-3">{logo}<b className="text-lg" data-no-translate>{data?.organisation ?? " "}</b></header>}
        {error && !data && <div className="card"><Empty title="This form is not available" text="The link may have been replaced or closed. Ask the sender for a new link." /></div>}
        {!data && !error && <Skeleton className="h-96" />}

        {data && !done && !open && <motion.section initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} className="grid items-center gap-10 py-4 lg:grid-cols-[1.15fr_1fr] lg:py-12">
          <div>
            <h1 className="text-4xl font-extrabold leading-[1.1] tracking-tight sm:text-5xl">{client ? "Good to have you with us." : "Let us work together."}</h1>
            <p className="mt-4 max-w-md text-lg muted">{client ? "Tell us who you are and what you need, so your first project can start without a long exchange of emails." : "Tell us who you are and what you offer, so we can invite you to the right projects."}</p>
            <Button size="lg" className="mt-8 h-14! rounded-2xl! px-8! text-lg!" onClick={() => { setOpen(true); window.scrollTo({ top: 0 }); }}>Start<ArrowRight className="size-5 rtl:rotate-180" /></Button>
            <ul className="mt-8 space-y-3 text-sm">{([[ListChecks, "Only the fields with a star are needed"], [Clock3, "What you type stays in this tab if the page reloads, except bank and tax details"], [FileLock2, "Bank and tax details are encrypted when they arrive"]] as const).map(([Icon, t]) => <li key={t} className="flex items-center gap-3"><Icon className="size-5 shrink-0 text-(--accent)" /><span>{t}</span></li>)}</ul>
          </div>
          <ol className="card relative space-y-1 p-4 sm:p-6">{steps.map((s, i) => <motion.li key={s.title} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.12 + i * 0.07 }} style={tint(s.tone)} className="flex items-center gap-4 rounded-2xl p-2.5"><span className="pick-solid grid size-11 shrink-0 place-items-center rounded-2xl shadow-md"><s.Icon className="size-5" /></span><span className="min-w-0"><b className="block">{s.title}</b><span className="block text-sm muted">{s.head}</span></span></motion.li>)}</ol>
        </motion.section>}

        {done && <div role="status" className="card relative mx-auto mt-6 max-w-2xl overflow-hidden px-6 py-14 text-center"><Confetti />
          <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 240, damping: 13 }} className="mx-auto grid size-20 place-items-center rounded-full bg-(--ok) text-white shadow-xl"><Check className="size-10" strokeWidth={3} /></motion.span>
          <h1 className="mt-6 text-3xl font-extrabold tracking-tight">Thank you</h1><p className="mt-2 muted">Your details have arrived safely.</p>
          <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(done); setCopied(true); } catch { /* the number can be marked and copied */ } }} className="mx-auto mt-6 flex items-center gap-3 rounded-2xl border-2 border-dashed px-5 py-3 transition hover:border-(--accent)!"><span className="text-sm muted">Your reference</span><b className="select-all font-mono text-lg" data-no-translate>{done}</b>{copied ? <Check className="size-4 text-(--ok)" /> : <Copy className="size-4 muted" />}</button>
          <p className="mx-auto mt-6 flex max-w-sm items-start gap-2.5 text-start text-sm muted"><MessageCircle className="mt-0.5 size-4 shrink-0 text-(--accent)" /><span>Somebody from the team reads your details and then writes to the contact person you named.</span></p>
        </div>}

        {data && !done && open && <OpenFormLists.Provider value={`/public/onboarding/${token}/lists`}><OnboardingForm kind={data.kind} allowDraft={false} submitLabel="Send" keepAs={`sbx-form-${token}`} uploadEndpoint={`/public/onboarding/${token}/files`}
          onSave={async ({ data: d, documents }) => { const r = await post<{ ref: string }>(`/public/onboarding/${token}`, { data: d, documents }); setDone(r.ref); window.scrollTo({ top: 0 }); }} /></OpenFormLists.Provider>}
        {!embed && <footer className="pt-10 text-center text-xs muted">Powered by SampBidX</footer>}
      </div>
    </div>
  );
}
