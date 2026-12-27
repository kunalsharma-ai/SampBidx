"use client";
import { use } from "react";
import { EmailEditor } from "@/components/studio/EmailEditor";
export default function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <EmailEditor key={id} id={id} />; }
