import { AuthShell } from "@/components/auth/AuthShell";
import { LoginForm } from "@/components/auth/LoginForm";

export const metadata = { title: "Console Admin", robots: { index: false, follow: false } };

/** Console Admin has its own address and is never linked from the organisation sign-in. */
export default function ConsoleLogin() {
  return (
    <AuthShell variant="console">
      <LoginForm console heading="Console Admin" sub="Sign in to run the platform." />
    </AuthShell>
  );
}
