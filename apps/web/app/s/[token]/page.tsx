import type { Metadata } from "next";
import { SharedView } from "@/components/features/capture/SharedView";
import { Logo } from "@/components/brand/Logo";
export const metadata: Metadata = { title: "Shared with you | SampBidX", robots: { index: false, follow: false }, referrer: "no-referrer" };
/** Public page of a screenshot, a recording or a walkthrough. Whoever has the link can open it until it ends or is closed. */
export default async function P({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <div className="ws ws-public mode-light min-h-screen bg-(--bg) px-4 py-8 text-(--text) sm:px-8"><div className="mx-auto mb-8 max-w-6xl"><Logo height={34} /></div><SharedView token={token} base="/public/captures" /></div>;
}
