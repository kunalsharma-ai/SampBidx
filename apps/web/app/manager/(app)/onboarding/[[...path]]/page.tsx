"use client";
import { use } from "react";
import { OnboardingHub } from "@/components/features/hub/Hub";
export default function P({ params }: { params: Promise<{ path?: string[] }> }) { const { path } = use(params); return <OnboardingHub base="/manager" path={path ?? []} />; }
