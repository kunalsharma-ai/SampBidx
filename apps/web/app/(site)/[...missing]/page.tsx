import { notFound } from "next/navigation";

/** Every address that no page answers gets the website's own "not found" page, with menu and search. */
export default function Page() { notFound(); }
