"use client";
import { Suspense } from "react";
import { ManagerDashboard } from "@/components/features/ops/Dashboards";
export default function P() { return <Suspense><ManagerDashboard base="/manager" /></Suspense>; }
