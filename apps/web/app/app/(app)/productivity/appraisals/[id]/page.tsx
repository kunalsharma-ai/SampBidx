"use client";
import { use } from "react";
import { AppraisalView } from "@/components/features/productivity/Appraisals";

export default function P({ params }: { params: Promise<{ id: string }> }) { return <AppraisalView id={use(params).id} />; }
