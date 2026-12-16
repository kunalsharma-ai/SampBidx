"use client";
import { use } from "react";
import { ClientPortal } from "@/components/features/Portal";
export default function P({ params }: { params: Promise<{ token: string }> }) { const { token } = use(params); return <ClientPortal token={token} />; }
