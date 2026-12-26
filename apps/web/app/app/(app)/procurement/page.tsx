import { redirect } from "next/navigation";
/** Procurement is a part of Vendor Management now. Old links and bookmarks still arrive. */
export default function Page() { redirect("/app/vendors/requests"); }
