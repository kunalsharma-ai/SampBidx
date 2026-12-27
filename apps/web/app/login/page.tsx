import { AppEntry } from "@/components/auth/AppEntry";

export const metadata = { title: "Sign in" };

/** One sign-in address for Super Admins, Admins and Members. The server decides what each person can do. */
export default function Login() {
  return <AppEntry />;
}
