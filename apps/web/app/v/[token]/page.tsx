"use client";
import { use } from "react";
import { PortalPage } from "@/components/features/quotes/portal/shell";
import { VendorSpace } from "@/components/features/quotes/portal/VendorSpace";
import type { VendorView } from "@/components/features/quotes/portal/answer";
import { Empty, Skeleton } from "@/components/ui";
import { useApi } from "@/lib/hooks";

/** The personal page of an invited vendor. The link is the only credential; no SampBidx account is needed. */
export default function VendorPortal({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params); const base = `/public/vendor/${token}`; const { data: d, error, mutate } = useApi<VendorView>(base);
  return <PortalPage organisation={d?.organisation} logoUrl={d?.logoUrl} reference={d?.rfq.ref} title={d?.rfq.title} deadline={d ? d.ownDeadline ?? d.rfq.deadline : undefined} open={d ? !d.problem || d.open : undefined}>
    {error ? <div className="vq-panel p-6"><Empty title="This link is not valid" text="It may have been replaced, or the request was withdrawn. Ask the buyer for a new link." /></div> : d ? <VendorSpace base={base} data={d} reload={() => mutate()} /> : <Skeleton className="h-96" />}
  </PortalPage>;
}
