"use client";
import { use } from "react";
import { HistoryView } from "@/components/features/productivity/History";

export default function P({ params }: { params: Promise<{ id: string }> }) { return <HistoryView id={use(params).id} />; }
