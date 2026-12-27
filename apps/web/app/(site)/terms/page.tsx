import { TextPage, textMeta } from "@/components/site/TextPage";

export const generateMetadata = () => textMeta("terms");
export default function Page() { return <TextPage slug="terms" />; }
