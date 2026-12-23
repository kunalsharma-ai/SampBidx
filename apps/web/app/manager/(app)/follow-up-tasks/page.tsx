"use client";
import { Suspense } from "react";
import { FollowUpTasks } from "@/components/features/ops/Work";
export default function P() { return <Suspense><FollowUpTasks base="/manager" /></Suspense>; }
