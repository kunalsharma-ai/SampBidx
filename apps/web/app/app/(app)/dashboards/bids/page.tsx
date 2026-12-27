"use client";
import { Suspense } from "react";
import { BidDesk } from "@/components/features/desk/BidDesk";
export default function Page() { return <Suspense><BidDesk base="/app" /></Suspense>; }
