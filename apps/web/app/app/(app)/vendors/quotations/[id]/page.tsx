import { Suspense } from "react";
import { QuoteSpace } from "@/components/features/quotes/Space";

export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <Suspense><QuoteSpace id={(await params).id} /></Suspense>; }
