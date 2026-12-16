"use client";
import { use } from "react";
import { RateCardDetail } from "@/components/features/RateCards";
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <RateCardDetail base="/super" id={id} />;
}
