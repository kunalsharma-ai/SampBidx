"use client";
import { Suspense } from "react";
import { NewBid } from "@/components/features/bids/NewBid";
export default function P() { return <Suspense><NewBid base="/app" /></Suspense>; }
