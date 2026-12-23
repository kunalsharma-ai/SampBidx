"use client";
import { Suspense } from "react";
import { Analytics } from "@/components/features/ops/Insights";
export default function P() { return <Suspense><Analytics base="/exec" mine /></Suspense>; }
