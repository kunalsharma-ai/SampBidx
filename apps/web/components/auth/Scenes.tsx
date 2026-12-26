"use client";
import { Layers3, ShieldCheck, Users } from "lucide-react";
import { RoleScene } from "@/components/roles";

export type AuthVariant = "console" | "app";

/** Decorative scenes. No numbers or business data: they illustrate the product, they do not report anything. */
export function Scene({ variant }: { variant: AuthVariant }) {
  return variant === "console" ? <ConsoleScene /> : <AppScene />;
}

function ConsoleScene() {
  const words = ["Client organisations", "Plans and pricing", "Feature library", "Capacity limits", "Integrations", "Audit trail", "Backups", "Sign-in policy", "SampGuard identity", "Support inbox"];
  return (
    <div className="scene scene-console" aria-hidden>
      <div className="grid-floor" />
      <div className="scan" />
      <div className="ticker"><div>{[...words, ...words].map((w, i) => <div key={i}>{`> ${w}`}</div>)}</div></div>
    </div>
  );
}

/** The 3D picture beside the form on large screens: the command center, or the workspace of an organisation. */
export const HeroArt = ({ variant }: { variant: AuthVariant }) => <RoleScene role={variant === "console" ? "console" : "super"} className={variant === "console" ? "mb-4 w-full max-w-[420px]" : "mt-2 w-full max-w-[460px]"} />;

function AppScene() {
  return (
    <div className="scene scene-app" aria-hidden>
      <div className="blob b1" /><div className="blob b2" /><div className="blob b3" />
    </div>
  );
}

export const VARIANT_COPY: Record<AuthVariant, { badge: string; title: string; lead: string; points: { icon: React.ReactNode; text: string }[] }> = {
  console: { badge: "Console Admin", title: "Platform command bridge", lead: "Clients, plans, features and security for the whole SampBidX platform.", points: [{ icon: <ShieldCheck className="size-4" />, text: "Restricted sign-in, short sessions" }, { icon: <Layers3 className="size-4" />, text: "Every client's plan and feature limits" }] },
  app: { badge: "SampBidX", title: "Your organisation's bidding, in one place", lead: "Bids, quotations, vendors, approvals and your people. Everyone signs in here and sees what they work on.", points: [{ icon: <Users className="size-4" />, text: "One directory for your whole organisation" }, { icon: <Layers3 className="size-4" />, text: "Everyone gets exactly the access they need" }] },
};
