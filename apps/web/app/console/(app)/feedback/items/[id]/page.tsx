"use client";
import { use } from "react";
import { FeedbackItem } from "@/components/features/feedback/desk/Item";
import { CONSOLE } from "@/components/features/feedback/desk/kit";
export default function P({ params }: { params: Promise<{ id: string }> }) { return <FeedbackItem w={CONSOLE} id={use(params).id} />; }
