"use client";
import { use } from "react";
import { FollowBid } from "@/components/features/guide/Follow";
export default function P({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <FollowBid id={id} />; }
