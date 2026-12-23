"use client";
import { Suspense, use } from "react";
import { RfqWorkspace } from "@/components/features/ops/RfqDetail";
export default function P({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <Suspense><RfqWorkspace base="/manager" id={id} /></Suspense>; }
