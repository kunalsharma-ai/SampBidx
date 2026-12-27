"use client";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Skeleton, errorText, Empty } from "@/components/ui";
import { APP } from "@/lib/routing";
import { ClientWaiting } from "../clients/ClientsHub";
import { AllRecords } from "../hub/Lists";
import { useHubAccess } from "../hub/shared";

/** Everything that came in through the client form, inside the Client Dashboard. The same list as in the Onboarding Hub. */
export function Submissions({ onDone }: { onDone: () => void }) {
  const { data: a, error } = useHubAccess(); if (error) return <Empty title="Not available for you" text={errorText(error)} />; if (!a) return <Skeleton className="h-96" />; if (a.clients.state === "locked") return <Empty title="New Clients is locked" text={a.clients.reason ?? undefined} />;
  return <div className="space-y-5"><ClientWaiting onDone={onDone} /><AllRecords base={APP} side="clients" access={a.clients} /><Link href={`${APP}/onboarding/clients/dashboard`} className="inline-flex items-center gap-1.5 text-sm font-bold text-(--accent)">Open the Onboarding Hub<ArrowRight className="size-4 rtl:rotate-180" /></Link></div>;
}
