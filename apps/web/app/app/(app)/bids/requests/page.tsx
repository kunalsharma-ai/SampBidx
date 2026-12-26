"use client";
import { Suspense } from "react";
import { RfqTable } from "@/components/features/ops/RfqTable";

/** Client requests that have no quotation yet. The same records as All bids, before the pricing starts. */
export default function P() { return <Suspense><RfqTable base="/app" incoming title="RFQ management" subtitle="Client requests without a quotation yet: from e-mail, SAMPFORCE, the client portal, an import or a person." /></Suspense>; }
