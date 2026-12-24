"use client";
import { AuthShell } from "./AuthShell";
import { LoginForm } from "./LoginForm";

/** The one sign-in for everyone in an organisation. The account decides the role, not the person signing in. */
export function AppLogin() {
  return (
    <AuthShell variant="app">
      <LoginForm heading="Welcome back" sub="Sign in to your organisation. You see what your role and access allow." />
    </AuthShell>
  );
}
