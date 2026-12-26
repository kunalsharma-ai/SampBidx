import { redirect } from "next/navigation";

/** Moved into the Client Dashboard. */
export default function Page() { redirect("/app/dashboards/clients?tab=sources"); }
