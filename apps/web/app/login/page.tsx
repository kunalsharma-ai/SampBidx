import { Suspense } from "react";
import { WorkspaceLogin } from "@/components/auth/WorkspaceLogin";

export const metadata = { title: "Sign in" };

/** One sign-in address for Super Workspace, Bid Manager and Bid Executive. The server decides the workspace. */
export default function Login() {
  return <Suspense><WorkspaceLogin /></Suspense>;
}
