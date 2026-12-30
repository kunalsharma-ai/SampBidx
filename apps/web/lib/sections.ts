/** The 3D pictures in public/art. Their sources are in tools/art. */
export type PropName = "bids" | "vendors" | "clients" | "analytics" | "import" | "database" | "team" | "settings" | "security" | "mail" | "studio" | "plans" | "help" | "bell" | "link" | "empty" | "time" | "trophy";
export interface Section { prop: PropName; /** The two colours of the section */ c1: string; c2: string }

const S = {
  bids: { prop: "bids", c1: "#2563eb", c2: "#06b6d4" }, vendors: { prop: "vendors", c1: "#0d9488", c2: "#10b981" }, clients: { prop: "clients", c1: "#4f46e5", c2: "#8b5cf6" }, projects: { prop: "time", c1: "#0284c7", c2: "#6366f1" },
  analytics: { prop: "analytics", c1: "#1e3a8a", c2: "#3b82f6" }, import: { prop: "import", c1: "#2563eb", c2: "#16a34a" }, lists: { prop: "database", c1: "#1d4ed8", c2: "#0ea5e9" }, team: { prop: "team", c1: "#2563eb", c2: "#64748b" },
  security: { prop: "security", c1: "#1d4ed8", c2: "#0f766e" }, studio: { prop: "studio", c1: "#db2777", c2: "#f59e0b" }, settings: { prop: "settings", c1: "#3b5bdb", c2: "#64748b" }, bell: { prop: "bell", c1: "#d97706", c2: "#e11d48" },
  help: { prop: "help", c1: "#ea580c", c2: "#e11d48" }, mail: { prop: "mail", c1: "#e11d48", c2: "#f59e0b" }, time: { prop: "time", c1: "#7c3aed", c2: "#ea580c" }, prices: { prop: "plans", c1: "#b45309", c2: "#1d4ed8" }, notes: { prop: "bids", c1: "#b45309", c2: "#f59e0b" }, won: { prop: "trophy", c1: "#b45309", c2: "#7c3aed" }, link: { prop: "link", c1: "#2563eb", c2: "#7c3aed" },
} satisfies Record<string, Section>;

/** First match wins, so narrower addresses stand before wider ones. */
const APP: [RegExp, Section][] = [
  [/^\/external\/vendors/, S.vendors], [/^\/external/, S.clients], [/^\/guide/, S.projects], [/^\/(notes|captures)/, S.notes],
  [/^\/(clients\/import|import)/, S.import], [/^\/(clients|onboarding)/, S.clients], [/^\/(vendors|procurement|vendor-rates|dashboards\/vendor)/, S.vendors], [/^\/(projects|dashboards\/pm)/, S.projects], [/^\/(schedule|tasks|activities|activity|dashboards\/tat)/, S.time],
  [/^\/(rfqs|bids|submissions|lost-bids|approvals|contracts|dashboards)/, S.bids], [/^\/rate-cards/, S.prices], [/^\/(analytics|reports)/, S.analytics], [/^\/(master-data|catalog|industries)/, S.lists], [/^\/(people|profile|teams|team-status|team|workload|invitations|chat)/, S.team],
  [/^\/(access|account)/, S.security], [/^\/(studio|branding|templates|terms)/, S.studio], [/^\/(follow-ups|follow-up-tasks|email|settings\/inbox)/, S.mail], [/^\/integrations/, S.link], [/^\/notifications/, S.bell], [/^\/(support|feedback)/, S.help],
];
const CONSOLE: [RegExp, Section][] = [
  [/^\/(notes|captures)/, S.notes],
  [/^\/feedback/, S.help],  [/^\/clients/, S.clients], [/^\/(plans|subscriptions)/, S.prices], [/^\/features/, S.link], [/^\/(registrations|users|profile|team-status)/, S.team], [/^\/email/, S.mail], [/^\/(permissions|sampguard|sign-in|account)/, S.security], [/^\/support/, S.help], [/^\/audit/, S.time], [/^\/(backups|storage)/, S.lists], [/^\/notifications/, S.bell],
];

/** Picture and colours of the section an address belongs to. */
export function sectionFor(pathname: string): Section {
  const inConsole = pathname.startsWith("/console"); const rest = pathname.replace(/^\/(console|app)/, "");
  return (inConsole ? CONSOLE : APP).find(([r]) => r.test(rest))?.[1] ?? S.settings;
}
export const SECTIONS = S;
