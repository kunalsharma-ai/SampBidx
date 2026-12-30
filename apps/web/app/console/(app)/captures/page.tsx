"use client";
import { Suspense } from "react";
import { Library } from "@/components/features/capture/Library";
import { ConsoleRules } from "@/components/features/capture/ConsoleRules";
export default function P() { return <div className="space-y-8"><Suspense><Library /></Suspense><ConsoleRules /></div>; }
