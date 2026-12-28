"use client";
import { PageHeader } from "@/components/ui";
import { AllContacts } from "@/components/features/profile360/AllContacts";
export default function Page() { return <div className="desk-client"><PageHeader title="Client contacts" subtitle="Every person at every client. Choose a name to open the client." /><AllContacts /></div>; }
