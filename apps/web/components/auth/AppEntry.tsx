"use client";
import { useCallback } from "react";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { AuthShell } from "./AuthShell";
import { LoginForm } from "./LoginForm";
import { SignupForm } from "./SignupForm";

/** Login and sign-up of the organisations. Both have their own address, and changing between them keeps the scene in place. */
export function AppEntry() {
  const signup = usePathname() === "/signup";
  const go = useCallback((to: "/login" | "/signup") => { window.history.pushState(null, "", to); window.scrollTo({ top: 0 }); }, []);
  return (
    <AuthShell variant="app" wide={signup} {...(signup ? { title: "Your workspace opens in minutes", lead: "Confirm your email and start. Your organisation, your free plan and your own account are set up for you." } : {})}>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={signup ? "signup" : "login"} initial={{ opacity: 0, x: signup ? 28 : -28 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: signup ? -28 : 28 }} transition={{ duration: 0.2, ease: "easeOut" }}>
          {signup ? <SignupForm onLogin={() => go("/login")} /> : <LoginForm heading="Welcome back" sub="Sign in to your organisation's workspace." onSignup={() => go("/signup")} />}
        </motion.div>
      </AnimatePresence>
    </AuthShell>
  );
}
