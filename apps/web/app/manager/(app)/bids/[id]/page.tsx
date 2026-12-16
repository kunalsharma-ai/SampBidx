"use client";
import { use } from "react";
import { BidView } from "@/components/features/Bids";
export default function P({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <BidView base="/manager" id={id} />; }
