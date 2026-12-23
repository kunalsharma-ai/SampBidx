"use client";
import { Suspense } from "react";
import { TeamPage } from "@/components/features/ops/Team";
export default function P() { return <Suspense><TeamPage base="/manager" /></Suspense>; }
