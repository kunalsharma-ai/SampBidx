"use client";
import { Suspense } from "react";
import { ApprovalCenter } from "@/components/features/ops/Approvals";
export default function P() { return <Suspense><ApprovalCenter base="/manager" /></Suspense>; }
