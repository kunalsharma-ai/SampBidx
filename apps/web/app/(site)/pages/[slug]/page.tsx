import { redirect } from "next/navigation";
import { TextPage, address, textMeta } from "@/components/site/TextPage";

type P = { params: Promise<{ slug: string }> };
export const generateMetadata = async ({ params }: P) => textMeta((await params).slug);
export default async function Page({ params }: P) { const { slug } = await params; if (!address(slug).startsWith("/pages/")) redirect(address(slug)); return <TextPage slug={slug} />; }
