"use client";
import { Suspense } from "react";
import { ImportPage } from "@/components/features/imports/ImportCenter";
export default function P() { return <Suspense><ImportPage kind="master-data" /></Suspense>; }
