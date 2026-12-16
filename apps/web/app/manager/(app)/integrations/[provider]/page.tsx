"use client";
import { use } from "react";
import { IntegrationDetail } from "@/components/features/Integrations";
export default function P({ params }: { params: Promise<{ provider: string }> }) { const { provider } = use(params); return <IntegrationDetail base="/manager" provider={provider} />; }
