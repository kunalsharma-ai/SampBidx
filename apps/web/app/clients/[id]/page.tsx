"use client";
import { use } from "react";
import { RecordLink } from "@/components/RecordLink";
export default function P({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <RecordLink kind="clients" id={id} />; }
