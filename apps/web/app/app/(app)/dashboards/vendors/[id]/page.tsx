"use client";
import { Suspense, use } from "react";
import { VendorProfile } from "@/components/features/desk/VendorProfile";
export default function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <Suspense><VendorProfile base="/app" id={id} /></Suspense>; }
