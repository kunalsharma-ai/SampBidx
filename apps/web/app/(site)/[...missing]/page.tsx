import { goneOrMoved } from "@/lib/site";

/** Every address that no page answers: a redirect of the Console leads on, otherwise the website's own "not found" page comes, with menu and search. */
export default async function Page({ params }: { params: Promise<{ missing: string[] }> }) { return goneOrMoved(`/${(await params).missing.join("/")}`); }
