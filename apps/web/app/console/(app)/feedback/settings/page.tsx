"use client";
import { Suspense } from "react";
import { FeedbackSettingsPage } from "@/components/features/feedback/desk/Settings";
import { CONSOLE } from "@/components/features/feedback/desk/kit";
export default function P() { return <Suspense><FeedbackSettingsPage w={CONSOLE} /></Suspense>; }
