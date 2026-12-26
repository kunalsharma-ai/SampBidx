"use client";
import { use } from "react";
import { notFound } from "next/navigation";
import { ApplicationPage } from "@/components/features/integrations/AppPage";
export default function P({ params }: { params: Promise<{ provider: string }> }) {
  const { provider } = use(params);
  if (provider !== "sampforce" && provider !== "samptrek" && provider !== "sampconnect") notFound();
  return <ApplicationPage provider={provider} />;
}
