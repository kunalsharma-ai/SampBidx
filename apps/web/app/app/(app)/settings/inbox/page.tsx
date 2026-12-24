"use client";
import { PageHeader } from "@/components/ui";
import { InboxPanel } from "@/components/features/MailExtras";
export default function P() {
  return (
    <div className="space-y-5">
      <PageHeader title="Inbox replies" subtitle="Client and vendor replies read from your mailbox, matched to bids. Bounce messages found here mark the original email as bounced." />
      <InboxPanel />
    </div>
  );
}
