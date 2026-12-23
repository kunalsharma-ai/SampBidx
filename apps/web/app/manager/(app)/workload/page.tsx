"use client";
import { Suspense } from "react";
import { Workload } from "@/components/features/ops/Team";
export default function P() { return <Suspense><Workload base="/manager" /></Suspense>; }
