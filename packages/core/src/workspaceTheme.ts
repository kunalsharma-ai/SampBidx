/** Each workspace level has its own design identity (Kunal's brief section 8). */
export const WORKSPACE_IDENTITY = {
  console: { name: "Console Admin", tagline: "Platform control center", font: "Space Grotesk" },
  super: { name: "Super Workspace", tagline: "Your organisation at a glance", font: "Plus Jakarta Sans" },
  manager: { name: "Bid Manager", tagline: "Operations and team control", font: "IBM Plex Sans" },
  executive: { name: "Bid Executive", tagline: "Today's work, fast", font: "Nunito" },
} as const;
