"use client";
import { PageHeader } from "@/components/ui";
import { AccountPanel } from "@/components/features/Account";

export default function ConsoleAccount() {
  return <div><PageHeader title="My Security" subtitle="Your Console owner account: password, two-step sign-in and active sessions." /><AccountPanel showThemes={false} /></div>;
}
