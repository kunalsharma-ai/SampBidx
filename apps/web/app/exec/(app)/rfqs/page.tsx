"use client";
import { Suspense } from "react";
import { RfqTable } from "@/components/features/ops/RfqTable";
export default function P() { return <Suspense><RfqTable base="/exec" title="My RFQs" subtitle="Your RFQs, the ones shared with you, and unassigned ones you can take." /></Suspense>; }
