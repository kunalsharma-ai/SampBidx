"use client";
import { Suspense } from "react";
import { FeedbackItems } from "@/components/features/feedback/desk/Items";
import { CONSOLE } from "@/components/features/feedback/desk/kit";
export default function P() { return <Suspense><FeedbackItems w={CONSOLE} /></Suspense>; }
