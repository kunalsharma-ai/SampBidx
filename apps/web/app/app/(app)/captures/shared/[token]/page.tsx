"use client";
import { use } from "react";
import { SharedView } from "@/components/features/capture/SharedView";
/** A capture that a colleague shared with the people of the company. */
export default function P({ params }: { params: Promise<{ token: string }> }) { return <SharedView token={use(params).token} base="/captures/shared" />; }
