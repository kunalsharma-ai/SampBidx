import { Suspense } from "react";
import { Person } from "@/components/features/performance/Person";
export default function Page() { return <Suspense><Person id="me" /></Suspense>; }
