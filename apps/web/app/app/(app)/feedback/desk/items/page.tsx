"use client";
import { Suspense } from "react";
import { FeedbackItems } from "@/components/features/feedback/desk/Items";
import { COMPANY } from "@/components/features/feedback/desk/kit";
export default function P() { return <Suspense><FeedbackItems w={COMPANY} /></Suspense>; }
