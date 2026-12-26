"use client";
import { use } from "react";
import { PersonView } from "@/components/features/work/Person";

export default function P({ params }: { params: Promise<{ id: string }> }) { return <PersonView id={use(params).id} />; }
