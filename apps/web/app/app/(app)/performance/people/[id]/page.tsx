"use client";
import { Suspense, use } from "react";
import { Person } from "@/components/features/performance/Person";
export default function P({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <Suspense><Person id={id} /></Suspense>; }
