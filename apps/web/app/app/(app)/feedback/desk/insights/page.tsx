"use client";
import { Suspense } from "react";
import { FeedbackInsightsPage } from "@/components/features/feedback/desk/Insights";
import { COMPANY } from "@/components/features/feedback/desk/kit";
export default function P() { return <Suspense><FeedbackInsightsPage w={COMPANY} /></Suspense>; }
