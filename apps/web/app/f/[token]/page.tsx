"use client";
import { use, useState } from "react";
import { CheckCircle2, ShieldCheck } from "lucide-react";
import type { OnboardingKind } from "@sampbidx/core";
import { OnboardingForm } from "@/components/features/Onboarding";
import { OpenFormLists } from "@/components/features/MasterPick";
import { Empty, Skeleton } from "@/components/ui";
import { post } from "@/lib/api";
import { useApi } from "@/lib/hooks";

interface Def { organisation: string; logoUrl: string | null; accent: string | null; kind: OnboardingKind }

/** Public client or vendor onboarding form, opened from a shared or embedded link. */
export default function PublicForm({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const { data, error } = useApi<Def>(`/public/onboarding/${token}`, { revalidateOnFocus: false });
  const [done, setDone] = useState<string | null>(null);
  const embed = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("embed");
  return (
    <div className="ws ws-public mode-light min-h-screen bg-[var(--bg)] text-[var(--ink)]" style={data?.accent ? ({ "--accent": data.accent } as React.CSSProperties) : undefined}>
      <div className="mx-auto max-w-5xl space-y-6 px-4 py-8">
        {!embed && (
          <header className="flex items-center gap-3">
            {data?.logoUrl ? <img src={data.logoUrl} alt="" className="h-10 w-auto" /> : <img src="/brand/sampbidx-icon.svg" alt="" className="size-10" onError={(e) => (e.currentTarget.style.display = "none")} />}
            <div><div className="text-lg font-semibold">{data?.organisation ?? " "}</div><div className="text-sm text-[var(--muted)]">{data ? (data.kind === "CLIENT" ? "New client onboarding" : "New vendor registration") : ""}</div></div>
          </header>
        )}
        {error && <Empty title="This form is not available" text="The link may have been replaced or closed. Ask the sender for a new link." />}
        {!data && !error && <Skeleton className="h-96" />}
        {done && <div className="card flex flex-col items-center gap-3 p-10 text-center"><CheckCircle2 className="size-12 text-emerald-500" /><h1 className="text-xl font-semibold">Thank you</h1><p className="text-[var(--muted)]">Your details were received with reference <b>{done}</b>. The team will review them and contact you.</p></div>}
        {data && !done && (
          <>
            <p className="flex items-center gap-2 text-sm text-[var(--muted)]"><ShieldCheck className="size-4 text-emerald-600" />Bank and tax details are encrypted when received and are visible only to authorised reviewers.</p>
            <OpenFormLists.Provider value={`/public/onboarding/${token}/lists`}><OnboardingForm kind={data.kind} allowDraft={false} uploadEndpoint={`/public/onboarding/${token}/files`}
              onSave={async ({ data: d, documents }) => { const r = await post<{ ref: string }>(`/public/onboarding/${token}`, { data: d, documents }); setDone(r.ref); window.scrollTo({ top: 0 }); }} /></OpenFormLists.Provider>
          </>
        )}
        {!embed && <footer className="pt-6 text-center text-xs text-[var(--muted)]">Powered by SampBidX</footer>}
      </div>
    </div>
  );
}
