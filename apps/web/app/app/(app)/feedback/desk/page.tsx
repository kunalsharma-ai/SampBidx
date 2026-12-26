"use client";
import { Suspense } from "react";
import { FeedbackDashboard } from "@/components/features/feedback/desk/Dashboard";
import { COMPANY } from "@/components/features/feedback/desk/kit";
export default function P() { return <Suspense><FeedbackDashboard w={COMPANY} /></Suspense>; }
