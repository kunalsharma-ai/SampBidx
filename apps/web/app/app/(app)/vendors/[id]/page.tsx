import { redirect } from "next/navigation";
/** Links to a vendor lead to its page. */
export default async function P({ params }: { params: Promise<{ id: string }> }) { redirect(`/app/vendors?open=${encodeURIComponent((await params).id)}`); }
