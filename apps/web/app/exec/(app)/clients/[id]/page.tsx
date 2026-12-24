"use client";
import { Suspense, use } from "react";
import { ClientHistory } from "@/components/features/ops/Insights";
export default function P({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <Suspense><ClientHistory base="/exec" id={id} /></Suspense>; }
