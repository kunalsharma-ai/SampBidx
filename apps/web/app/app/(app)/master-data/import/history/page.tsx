"use client";
import { Suspense } from "react";
import { ImportHistory } from "@/components/features/imports/ImportCenter";
export default function P() { return <Suspense><ImportHistory kind="master-data" /></Suspense>; }
