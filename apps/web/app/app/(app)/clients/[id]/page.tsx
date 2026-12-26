"use client";
import { Suspense, use } from "react";
import { ClientProfile } from "@/components/features/partners/Profile";
export default function P({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <Suspense><ClientProfile key={id} id={id} /></Suspense>; }
