"use client";
import { Suspense } from "react";
import { TatDesk } from "@/components/features/desk/TatDesk";
export default function Page() { return <Suspense><TatDesk base="/app" /></Suspense>; }
