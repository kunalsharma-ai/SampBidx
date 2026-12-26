"use client";
import { use } from "react";
import { TeamContribution } from "@/components/features/productivity/TeamContribution";

export default function P({ params }: { params: Promise<{ id: string }> }) { return <TeamContribution bidId={use(params).id} />; }
