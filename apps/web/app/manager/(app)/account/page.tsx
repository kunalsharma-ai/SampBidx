"use client";
import { PageHeader } from "@/components/ui";
import { AccountPanel } from "@/components/features/Account";
export default function P() { return <div><PageHeader title="My account" subtitle="Password, two-step sign-in, display and your active sessions." /><AccountPanel /></div>; }
