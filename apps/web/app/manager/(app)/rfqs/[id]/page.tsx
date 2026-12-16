"use client";
import { use } from "react";
import { RfqView } from "@/components/features/Rfqs";
export default function P({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <RfqView base="/manager" id={id} />; }
