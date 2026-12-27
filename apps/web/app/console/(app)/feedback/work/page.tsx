"use client";
import { Suspense } from "react";
import { FeedbackPlanned } from "@/components/features/feedback/desk/Planned";
import { CONSOLE } from "@/components/features/feedback/desk/kit";
export default function P() { return <Suspense><FeedbackPlanned w={CONSOLE} /></Suspense>; }
