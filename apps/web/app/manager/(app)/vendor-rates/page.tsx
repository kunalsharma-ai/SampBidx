"use client";
import { Suspense } from "react";
import { VendorRates } from "@/components/features/ops/Insights";
export default function P() { return <Suspense><VendorRates base="/manager" /></Suspense>; }
