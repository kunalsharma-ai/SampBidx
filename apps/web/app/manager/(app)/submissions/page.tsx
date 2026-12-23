"use client";
import { Suspense } from "react";
import { Submissions } from "@/components/features/ops/Work";
export default function P() { return <Suspense><Submissions base="/manager" /></Suspense>; }
