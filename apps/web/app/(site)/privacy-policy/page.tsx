import { TextPage, textMeta } from "@/components/site/TextPage";

export const generateMetadata = () => textMeta("privacy-policy");
export default function Page() { return <TextPage slug="privacy-policy" />; }
