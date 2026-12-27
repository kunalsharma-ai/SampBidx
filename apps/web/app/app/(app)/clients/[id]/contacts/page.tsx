import { redirect } from "next/navigation";

/** The contacts are a part of the client's own page. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) { redirect(`/app/clients/${encodeURIComponent((await params).id)}?tab=contacts`); }
