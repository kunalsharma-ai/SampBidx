"use client";
import { use } from "react";
import { PersonPage } from "@/components/features/people/ProfileView";

export default function P({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <PersonPage id={id} base="/console" />; }
