"use client";
import { Suspense } from "react";
import { LostBids } from "@/components/features/ops/Insights";
export default function P() { return <Suspense><LostBids base="/manager" /></Suspense>; }
