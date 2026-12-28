"use client";
import { createContext, useContext, type ReactNode } from "react";
import type { ExtSide } from "@sampbidx/core";

export interface PortalMe {
  stage: "FULL" | "PASSWORD_CHANGE" | "MFA" | "MFA_SETUP"; side: ExtSide; name: string; username: string; workspace: { name: string; code: string }; company: { name: string; logoUrl: string | null };
  host: { name: string; logoUrl: string | null }; manager: { name: string; email: string; title: string | null } | null; permissions: string[]; unread: { notices: number; messages: number }; account: { email: string; phone: string | null; jobTitle: string | null; emailNews: boolean; mfaEnabled: boolean; lastLoginAt: string | null; mfa: "OFF" | "OPTIONAL" | "REQUIRED" }; expiresAt: string | null;
}
export interface Portal { side: ExtSide; slug: string; /** Address of the pages */ path: string; /** Address of the API */ api: string; me: PortalMe; can: (p: string) => boolean; refresh: () => Promise<unknown> }
const Ctx = createContext<Portal | null>(null);
/** Any page of the workspace asks the frame to sign out. */
export const LEAVE_EVENT = "sbx:workspace-leave";
export const PortalProvider = ({ value, children }: { value: Portal; children: ReactNode }) => <Ctx.Provider value={value}>{children}</Ctx.Provider>;
export function usePortal(): Portal { const p = useContext(Ctx); if (!p) throw new Error("Only inside a workspace"); return p; }
export interface Notice { id: string; kind: string; text: string; path: string | null; readAt: string | null; createdAt: string }
