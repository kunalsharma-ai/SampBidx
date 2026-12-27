"use client";
import { use } from "react";
import { WorkspaceDetail } from "@/components/features/external/Detail";
export default function P({ params }: { params: Promise<{ id: string }> }) { return <WorkspaceDetail k="vendors" id={use(params).id} />; }
