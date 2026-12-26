import type { RegionalFormat } from "@sampbidx/core";
export type Level = "console" | "super" | "admin" | "member";
export interface Access { key: string; level: "none" | "view" | "edit" | "full"; state: "active" | "locked" | "hidden" | "not_live"; reason?: string; actions?: import("@sampbidx/core").AccessAction[]; until?: string }
export interface Me {
  /** The welcome after signing in, already cut to what this person may see */
  welcome?: import("@sampbidx/core").WelcomePlan;
  username?: string | null; phone?: string | null; photo?: string | null; profileCompletion?: number;
  id: string; email: string; name: string; title?: string | null; isPlatform: boolean; level: Level; stage: string;
  mustChangePassword: boolean; mfaEnabled: boolean;
  tenant: { id: string; name: string; slug?: string; branding: { displayName?: string; logoUrl?: string; accent?: string }; /** Time zone and formats, once saved in Company Setup */ regional?: RegionalFormat | null; /** Page after sign-in for this role */ startPage?: string | null } | null;
  role: "SUPER_ADMIN" | "ADMIN" | "MEMBER" | null; primary: boolean; manageScope: "TEAMS" | "ORG"; mayManageAdmins: boolean; mayManageSuperAdmins: boolean;
  team: { id: string; name: string; kind: string; theme?: string | null } | null;
  access: Record<string, Access>;
  /** What the Console Admin changed for this person, see lib/controls.tsx */
  controls?: import("@sampbidx/core").ControlView; extraFields?: import("@sampbidx/core").CustomFieldDef[];
  features: { key: string; module: string; name: string; description: string; icon: string; implemented: boolean }[];
  preferences: { theme: string; colorMode: string; animation: "full" | "subtle" | "off"; density: string; highContrast: boolean; experience: string; fontScale: number; language: string; custom?: Record<string, string>; notifications: { inApp: boolean; email: boolean; sound: boolean; frequency: "instant" | "daily"; muted: string[]; quiet?: { enabled: boolean; start: string; end: string; timeZone: string; allowUrgent: boolean } }; dashboard?: Record<string, import("@sampbidx/core").DashboardLayout>; menu?: { sections: string[]; entries: Record<string, string[]> } };
  /** Theme and event of this moment, worked out by the server */
  look?: import("./look").Look | null;
  appearancePolicy: { allowCustomization: boolean; allowCustomTheme: boolean; palettes: string[]; languages: string[]; defaultLanguage: string; canCustomise: boolean; canChooseLanguage: boolean; notificationsEnabled: boolean };
}
export type Money = Record<string, string>;
