"use client";
import { Suspense, use } from "react";
import { Profile360 } from "@/components/features/profile360/Page";
export default function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <Suspense><Profile360 key={id} side="vendors" id={id} /></Suspense>; }
