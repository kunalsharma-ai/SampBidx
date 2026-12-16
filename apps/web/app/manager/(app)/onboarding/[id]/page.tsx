"use client";
import { use } from "react";
import { OnboardingDetail } from "@/components/features/Onboarding";
export default function P({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <OnboardingDetail base="/manager" id={id} />; }
