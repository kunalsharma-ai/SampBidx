"use client";
import { Suspense } from "react";
import { Analytics } from "@/components/features/ops/Insights";
import { useMe } from "@/lib/hooks";
export default function P() { const { data: me } = useMe(); return me ? <Suspense><Analytics base="/app" mine={me.level === "member"} /></Suspense> : null; }
