import { permanentRedirect } from "next/navigation";
import { entryPath } from "@sampbidx/core";
import { TextPage, textMeta } from "@/components/site/TextPage";

type P = { params: Promise<{ slug: string }> };
export const generateMetadata = async ({ params }: P) => textMeta((await params).slug);
export default async function Page({ params }: P) { const { slug } = await params; const path = entryPath("PAGE", slug); if (!path.startsWith("/pages/")) permanentRedirect(path); return <TextPage slug={slug} />; }
