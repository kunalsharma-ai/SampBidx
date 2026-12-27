"use client";
import { use } from "react";
import { FeedbackOne } from "@/components/features/feedback/Mine";
export default function P({ params }: { params: Promise<{ id: string }> }) { return <FeedbackOne id={use(params).id} />; }
