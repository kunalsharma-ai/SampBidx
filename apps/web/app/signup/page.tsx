import { AppEntry } from "@/components/auth/AppEntry";

export const metadata = { title: "Create a free account" };

/** Free account for a new organisation. People with an invitation code join at /signup/invite. */
export default function Signup() {
  return <AppEntry />;
}
