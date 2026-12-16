export type Level = "console" | "super" | "manager" | "executive";
export interface Access { key: string; level: "none" | "view" | "edit" | "full"; state: "active" | "locked" | "hidden" | "not_live"; reason?: string }
export interface Me {
  greeting?: { enabled: boolean; durationSeconds: number; message: string };
  username?: string | null; phone?: string | null;
  id: string; email: string; name: string; title?: string | null; isPlatform: boolean; level: Level; stage: string;
  mustChangePassword: boolean; mfaEnabled: boolean;
  tenant: { id: string; name: string; branding: { displayName?: string; logoUrl?: string; accent?: string } } | null;
  workspace: { id: string; name: string; type: "MANAGER" | "EXECUTIVE"; theme?: string | null } | null;
  access: Record<string, Access>;
  features: { key: string; module: string; name: string; description: string; icon: string; implemented: boolean }[];
  preferences: { theme: string; colorMode: string; animation: "full" | "subtle" | "off"; density: string; highContrast: boolean; experience: string; fontScale: number; language: string; custom?: Record<string, string>; notifications: { inApp: boolean; email: boolean; sound: boolean; frequency: "instant" | "daily"; muted: string[]; quiet?: { enabled: boolean; start: string; end: string; timeZone: string; allowUrgent: boolean } }; dashboard?: Record<string, { order: string[]; hidden: string[] }> };
  appearancePolicy: { allowCustomization: boolean; allowCustomTheme: boolean; palettes: string[]; languages: string[]; defaultLanguage: string; canCustomise: boolean; canChooseLanguage: boolean; notificationsEnabled: boolean };
}
export type Money = Record<string, string>;
