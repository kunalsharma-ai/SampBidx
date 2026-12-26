"use client";
import { Suspense } from "react";
import { VendorDesk } from "@/components/features/desk/VendorDesk";
export default function Page() { return <Suspense><VendorDesk base="/app" /></Suspense>; }
