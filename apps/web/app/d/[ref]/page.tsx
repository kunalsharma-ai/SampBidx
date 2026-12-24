"use client";
import { use } from "react";
import { CheckCircle2, ShieldAlert } from "lucide-react";
import { Empty, Skeleton } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { fmtDate, fmtDateTime } from "@/lib/format";

type V = { ref: string; type: string; version: number; issuedAt: string; bidRef: string; issuer: string; fingerprint: string; current: boolean; validUntil: string | null };

/** Public verification of a generated quotation document (from its QR code). Shows no prices. */
export default function Verify({ params }: { params: Promise<{ ref: string }> }) {
  const { ref } = use(params);
  const { data, error } = useApi<V>(`/public/documents/${encodeURIComponent(ref)}`, { shouldRetryOnError: false });
  return (
    <div className="ws-public mode-light grid min-h-screen place-items-center bg-[var(--bg)] p-6 text-[var(--ink)]">
      <div className="card w-full max-w-md p-8 text-center">
        {error && <Empty title="Document not found" text="This reference does not match any document issued through SampBidX." />}
        {!data && !error && <Skeleton className="h-40" />}
        {data && <>
          {data.current ? <CheckCircle2 className="mx-auto size-12 text-emerald-500" /> : <ShieldAlert className="mx-auto size-12 text-amber-500" />}
          <h1 className="mt-3 text-xl font-bold">{data.current ? "Genuine document" : "Genuine, but superseded"}</h1>
          <p className="mt-1 text-sm muted">{data.current ? "This document matches the currently approved quotation." : "A newer approved version of this quotation exists. Ask the issuer for the latest document."}</p>
          <dl className="mt-5 grid grid-cols-2 gap-2 text-start text-sm"><dt className="muted">Issuer</dt><dd>{data.issuer}</dd><dt className="muted">Document</dt><dd>{data.type} v{data.version}</dd><dt className="muted">Reference</dt><dd className="font-mono text-xs">{data.ref}</dd><dt className="muted">Bid</dt><dd>{data.bidRef}</dd><dt className="muted">Issued</dt><dd>{fmtDateTime(data.issuedAt)}</dd>{data.validUntil && <><dt className="muted">Valid until</dt><dd>{fmtDate(data.validUntil)}</dd></>}<dt className="muted">Fingerprint</dt><dd className="font-mono text-xs">{data.fingerprint}</dd></dl>
        </>}
        <p className="mt-6 text-xs muted">Verified by SampBidX</p>
      </div>
    </div>
  );
}
