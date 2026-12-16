import { Suspense } from "react";
import { AuthShell } from "@/components/auth/AuthShell";
import { LoginForm } from "@/components/auth/LoginForm";

export const metadata = { title: "Console Admin", robots: { index: false, follow: false } };

/** Console Admin has its own address and is never linked from the workspace sign-in. */
export default function ConsoleLogin() {
  return (
    <AuthShell variant="console">
      <Suspense><LoginForm console variant="console" heading="Console access" sub="Restricted to the authorised SampBidX Console account. Every attempt is recorded." /></Suspense>
    </AuthShell>
  );
}
