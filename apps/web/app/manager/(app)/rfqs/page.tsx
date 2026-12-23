"use client";
import { Suspense } from "react";
import { RfqTable } from "@/components/features/ops/RfqTable";
export default function P() { return <Suspense><RfqTable base="/manager" title="RFQ Inbox" subtitle="Every RFQ in your team, with its owner, stage and deadline." /></Suspense>; }
