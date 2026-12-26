"use client";
import { use } from "react";
import { FeedbackItem } from "@/components/features/feedback/desk/Item";
import { COMPANY } from "@/components/features/feedback/desk/kit";
export default function P({ params }: { params: Promise<{ id: string }> }) { return <FeedbackItem w={COMPANY} id={use(params).id} />; }
