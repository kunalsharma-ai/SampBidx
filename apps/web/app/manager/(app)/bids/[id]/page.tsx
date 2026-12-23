"use client";
import { Suspense, use } from "react";
import { BidView } from "@/components/features/Bids";
export default function P({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <Suspense><BidView base="/manager" id={id} /></Suspense>; }
