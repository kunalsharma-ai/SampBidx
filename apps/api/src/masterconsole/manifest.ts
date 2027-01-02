import { backchannelUrl, ssoStartUrl } from "../sampguard/sampguard.service";
import type { Choices, Command, Field, List } from "./kit";
import { usable } from "./kit";
import { CATALOGUE_COMMANDS, CATALOGUE_LISTS } from "./sections/catalogue";
import { CLIENT_COMMANDS, CLIENT_LISTS } from "./sections/clients";
import { CONTROL_COMMANDS, CONTROL_LISTS } from "./sections/control";
import { PEOPLE_COMMANDS, PEOPLE_LISTS } from "./sections/people";
import { PLAN_COMMANDS, PLAN_LISTS } from "./sections/plans";
import { SETTING_COMMANDS, SETTING_LISTS } from "./sections/settings";
import { SUPPORT_COMMANDS, SUPPORT_LISTS } from "./sections/support";
import { SYSTEM_COMMANDS, SYSTEM_LISTS } from "./sections/system";
import { WEBSITE_COMMANDS, WEBSITE_LISTS } from "./sections/website";

/**
 * What SampBidX offers the Master Samp Console, in the shape of its integration contract (version 1): the sections and changes
 * of the Console Admin. Like the Console itself, it has nothing about RFQs, bids or their prices, not even a count.
 */
export const MASTER_APP_KEY = "sampbidx";
export const CONNECTION_SCOPE = "connection", STATS_SCOPE = "stats.read", LAUNCH_SCOPE = "console.open", EMAIL_READ = "email.read", EMAIL_WRITE = "email.write", TRIAL_READ = "trial.read", TRIAL_WRITE = "trial.write", TRIAL_START = "trial.start", OIDC_READ = "oidc.read", OIDC_WRITE = "oidc.write", PLANS_READ = "plans.read", PLANS_WRITE = "plans.write", IDENTITY_READ = "identity.read", IDENTITY_WRITE = "identity.write";

type Scope = [key: string, label: string, area: string];
const READ: Scope[] = [
  ["clients.read", "See client companies, with their contacts", "clients"],
  ["subscriptions.read", "See subscriptions and payments of clients", "subscriptions"],
  [TRIAL_READ, "See what a free trial from the website includes", "subscriptions"],
  ["registrations.read", "See requests for new companies, with contact details", "clients"],
  ["users.read", "See users of every client, with their email addresses", "users"],
  ["admins.read", "See the Console Admin accounts", "admins"],
  [PLANS_READ, "See subscription plans and what they cost", "plans"],
  ["features.read", "See features and modules, and whether they are on", "features"],
  ["control.read", "See control rules, custom fields and value lists", "features"],
  ["catalogue.read", "See the catalogue of industries, categories, products and services", "settings"],
  ["website.read", "See the content of the public website", "settings"],
  ["announcements.read", "See announcements", "settings"],
  ["tickets.read", "See account requests of clients, with the messages", "tickets"],
  ["enquiries.read", "See website enquiries, with contact details", "enquiries"],
  ["feedback.read", "See feedback of users, with their names", "tickets"],
  ["settings.read", "See platform settings", "settings"],
  ["people.read", "See how many people are at work, by client", "users"],
  [EMAIL_READ, "See email settings and the delivery log, never a password", "settings"],
  [OIDC_READ, "See sign-in with the Sampledge account, never its secret", "settings"],
  [IDENTITY_READ, "See which accounts a person with a Sampledge account has", "users"],
  ["integrations.read", "See connections to other systems, never their keys", "integrations"],
  ["system.read", "See backups and storage", "settings"],
  ["audit.read", "See the Console audit log and sign-ins", "audit"],
  [STATS_SCOPE, "See counts", "stats"],
];
const WRITE: Scope[] = [
  ["clients.write", "Create, change, suspend and archive clients", "clients"],
  ["subscriptions.write", "Change plans, end dates, limits and payments of clients", "subscriptions"],
  [TRIAL_WRITE, "Change what a free trial from the website includes", "subscriptions"],
  [TRIAL_START, "Start a free trial for a visitor of the website", "clients"],
  ["registrations.write", "Approve and decline requests for new companies", "clients"],
  ["users.write", "Invite users of clients and change their access", "users"],
  [PLANS_WRITE, "Create and change plans", "plans"],
  ["features.write", "Change features and modules", "features"],
  ["control.write", "Change control rules, custom fields and value lists", "features"],
  ["catalogue.write", "Change the catalogue", "settings"],
  ["website.write", "Change the public website", "settings"],
  ["announcements.write", "Send and change announcements", "settings"],
  ["tickets.write", "Answer account requests", "tickets"],
  ["enquiries.write", "Handle website enquiries", "enquiries"],
  ["feedback.write", "Answer and sort feedback", "tickets"],
  ["settings.write", "Change platform settings", "settings"],
  [EMAIL_WRITE, "Change email settings and send emails again", "settings"],
  [OIDC_WRITE, "Change sign-in with the Sampledge account", "settings"],
  [IDENTITY_WRITE, "Suspend a person everywhere", "users"],
  ["integrations.write", "Switch and check connections to other systems", "integrations"],
  ["system.write", "Make backups and clean up storage", "settings"],
  [LAUNCH_SCOPE, "Open the SampBidX console as one of its Console Admins", "admins"],
];
export const SCOPES = [...READ.map((s) => [...s, "read"]), ...WRITE.map((s) => [...s, "write"])].map(([key, label, area, access]) => ({ key, label, area, access }));

export const LISTS: List[] = [CLIENT_LISTS, PEOPLE_LISTS, PLAN_LISTS, CONTROL_LISTS, CATALOGUE_LISTS, WEBSITE_LISTS, SUPPORT_LISTS, SETTING_LISTS, SYSTEM_LISTS].flat();
export const COMMANDS: Command[] = [CLIENT_COMMANDS, PEOPLE_COMMANDS, PLAN_COMMANDS, CONTROL_COMMANDS, CATALOGUE_COMMANDS, WEBSITE_COMMANDS, SUPPORT_COMMANDS, SETTING_COMMANDS, SYSTEM_COMMANDS].flat();

/** The form of a change as it can be filled in now, or null while something it needs, such as a first topic, is not there. */
export function formOf(c: Command, choices: Choices): Field[] | null {
  const all = typeof c.fields === "function" ? c.fields(choices) : c.fields, fields = usable(all);
  return all.some((f) => f.required && !fields.includes(f)) || (all.length && !fields.length) ? null : fields;
}

const env = process.env.NODE_ENV ?? "";
export const manifest = (choices: Choices) => ({
  contract: 1,
  application: { key: MASTER_APP_KEY, name: "SampBidX", version: process.env.SAMPBIDX_VERSION || "local", environment: ["production", "staging", "test"].includes(env) ? env : "development" },
  modules: choices.modules.map((m) => ({ key: m.value, label: m.label })), scopes: SCOPES,
  resources: LISTS.map((l) => ({ resource: l.resource, label: l.label, group: l.group, description: l.description, scope: l.scope, columns: l.columns, details: !!l.one })),
  commands: COMMANDS.flatMap((c) => { const fields = formOf(c, choices); return fields ? [{ type: c.type, label: c.label, description: c.description, scope: c.scope, target: c.target, list: c.list, sensitive: !!c.sensitive, fields }] : []; }),
  email: { readScope: EMAIL_READ, writeScope: EMAIL_WRITE }, launch: { scope: LAUNCH_SCOPE }, trial: { readScope: TRIAL_READ, writeScope: TRIAL_WRITE, startScope: TRIAL_START },
  plans: { readScope: PLANS_READ, writeScope: PLANS_WRITE },
  oidc: { readScope: OIDC_READ, writeScope: OIDC_WRITE }, identity: { readScope: IDENTITY_READ, writeScope: IDENTITY_WRITE, startUrl: ssoStartUrl(), backchannelUrl: backchannelUrl() },
});
