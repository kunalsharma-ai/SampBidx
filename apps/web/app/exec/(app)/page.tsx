"use client";
import { Suspense } from "react";
import { ExecDashboard } from "@/components/features/ops/Dashboards";
export default function P() { return <Suspense><ExecDashboard base="/exec" /></Suspense>; }
