"use client";
import { Suspense } from "react";
import { RfqCreate } from "@/components/features/ops/RfqForm";
export default function P() { return <Suspense><RfqCreate base="/manager" /></Suspense>; }
