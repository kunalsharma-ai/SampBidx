"use client";
import { use } from "react";
import { SupportDesk } from "@/components/features/Support";
export default function P({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <SupportDesk side="console" ticketId={id} />; }
