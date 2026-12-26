"use client";
import { Suspense, use } from "react";
import { ContactDirectory } from "@/components/features/contacts/ContactDirectory";
export default function P({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <Suspense><ContactDirectory id={id} /></Suspense>; }
