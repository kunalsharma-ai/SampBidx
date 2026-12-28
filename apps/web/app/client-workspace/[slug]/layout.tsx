import type { Metadata } from "next";
import type { ReactNode } from "react";
import { WorkspacePortal } from "@/components/features/external/portal/Frame";

export const metadata: Metadata = { title: "Client Workspace", robots: { index: false, follow: false }, referrer: "no-referrer" };
export default async function Layout({ children, params }: { children: ReactNode; params: Promise<{ slug: string }> }) { const { slug } = await params; return <WorkspacePortal side="CLIENT" slug={slug}>{children}</WorkspacePortal>; }
