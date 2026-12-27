"use client";
import { use } from "react";
import { DocumentEditor } from "@/components/studio/DocumentEditor";
export default function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <DocumentEditor key={id} id={id} />; }
