import { Suspense } from "react";
import { VendorPages } from "@/components/features/desk/VendorDesk";

export default function Page() { return <Suspense><VendorPages base="/app" view="performance" /></Suspense>; }
