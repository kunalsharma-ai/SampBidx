"use client";
import { use } from "react";
import { useSearchParams } from "next/navigation";
import { ProcurementDetail } from "@/components/features/Procurement";
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const tab = useSearchParams().get("tab") ?? undefined;
  return <ProcurementDetail base="/manager" id={id} initialTab={tab} />;
}
