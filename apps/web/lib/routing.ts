import type { Level } from "./types";
export const homeFor = (level: Level) => ({ console: "/console", super: "/super", manager: "/manager", executive: "/exec" })[level];
export const loginFor = (level?: Level) => (level === "console" ? "/console/login" : "/login");
