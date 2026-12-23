"use client";
import { Suspense } from "react";
import { RfqTable } from "@/components/features/ops/RfqTable";
export default function P() { return <Suspense><RfqTable base="/super" title="RFQs" subtitle="Every RFQ in your organisation, across all teams." /></Suspense>; }
