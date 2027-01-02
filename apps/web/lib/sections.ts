/** The sign of a section, drawn by Prop in components/roles. */
export type PropName = "bids" | "vendors" | "clients" | "analytics" | "import" | "database" | "team" | "settings" | "security" | "mail" | "studio" | "plans" | "help" | "bell" | "link" | "empty" | "time" | "trophy";
export interface Section { prop: PropName }

const S = {
  bids: { prop: "bids" }, vendors: { prop: "vendors" }, clients: { prop: "clients" }, projects: { prop: "time" },
  analytics: { prop: "analytics" }, import: { prop: "import" }, lists: { prop: "database" }, team: { prop: "team" },
  security: { prop: "security" }, studio: { prop: "studio" }, settings: { prop: "settings" }, bell: { prop: "bell" },
  help: { prop: "help" }, mail: { prop: "mail" }, time: { prop: "time" }, prices: { prop: "plans" }, notes: { prop: "bids" }, won: { prop: "trophy" }, link: { prop: "link" },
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

/** The section an address belongs to. */
export function sectionFor(pathname: string): Section {
  const inConsole = pathname.startsWith("/console"); const rest = pathname.replace(/^\/(console|app)/, "");
  return (inConsole ? CONSOLE : APP).find(([r]) => r.test(rest))?.[1] ?? S.settings;
}
export const SECTIONS = S;
