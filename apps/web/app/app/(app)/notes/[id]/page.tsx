"use client";
import { use } from "react";
import { NotePage } from "@/components/features/notes/page/NotePage";
export default function P({ params }: { params: Promise<{ id: string }> }) { return <NotePage id={use(params).id} />; }
