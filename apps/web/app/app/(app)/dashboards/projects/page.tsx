"use client";
import { Suspense } from "react";
import { ProjectDesk } from "@/components/features/desk/ProjectDesk";
export default function Page() { return <Suspense><ProjectDesk base="/app" /></Suspense>; }
