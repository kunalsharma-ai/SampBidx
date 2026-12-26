import { redirect } from "next/navigation";
/** Procurement is a part of the Vendor Dashboard now. Old links and bookmarks still arrive. */
export default function Page() { redirect("/app/dashboards/vendors?tab=requests"); }
