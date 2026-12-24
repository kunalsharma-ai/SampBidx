"use client";
import { Suspense, use } from "react";
import { PersonProfile } from "@/components/features/ops/Team";
export default function P({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <Suspense><PersonProfile base="/manager" id={id} /></Suspense>; }
