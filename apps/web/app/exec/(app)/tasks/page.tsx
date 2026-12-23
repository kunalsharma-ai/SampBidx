"use client";
import { Suspense } from "react";
import { MyTasks } from "@/components/features/ops/Work";
export default function P() { return <Suspense><MyTasks base="/exec" /></Suspense>; }
