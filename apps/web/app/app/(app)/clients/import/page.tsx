import { redirect } from "next/navigation";
/** The address before all imports shared one wizard. */
export default function P() { redirect("/app/import?kind=clients"); }
