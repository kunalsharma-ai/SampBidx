"use client";
import { Suspense, use } from "react";
import { SendSteps } from "@/components/features/bids/SendSteps";
export default function P({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <Suspense><SendSteps base="/app" id={id} /></Suspense>; }
