"use client";
import { HistoryList } from "@/components/access/History";
import { PageHeader } from "@/components/ui";
export default function P() { return <><PageHeader title="Permission history" subtitle="Who changed which role, permission or account, when and why. Nobody can edit or delete this record." /><div className="card p-4 md:p-5"><HistoryList /></div></>; }
