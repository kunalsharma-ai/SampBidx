"use client";
import { use } from "react";
import { TemplateEditor } from "@/components/features/Templates";
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <TemplateEditor base="/manager" id={id} />;
}
