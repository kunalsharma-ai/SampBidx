/**
 * Records that can be archived and deleted permanently. Archive comes first and can be undone; permanent deletion is only
 * offered for what is already in the archive. The rules for each kind are in apps/api/src/records.
 */
export const RECORD_KINDS = {
  client: { one: "client", many: "clients" },
  vendor: { one: "vendor", many: "vendors" },
  bid: { one: "bid", many: "bids" },
  user: { one: "person", many: "people" },
  team: { one: "team", many: "teams" },
  rate_card: { one: "rate card", many: "rate cards" },
  template: { one: "template", many: "templates" },
  terms: { one: "clause", many: "clauses" },
  contract: { one: "contract", many: "contracts" },
  vendor_request: { one: "vendor request", many: "vendor requests" },
  purchase_order: { one: "purchase order", many: "purchase orders" },
  client_onboarding: { one: "client form", many: "client forms" },
  vendor_onboarding: { one: "vendor form", many: "vendor forms" },
  workflow: { one: "workflow", many: "workflows" },
  report: { one: "saved report", many: "saved reports" },
  email_template: { one: "e-mail template", many: "e-mail templates" },
  design_document: { one: "document design", many: "document designs" },
  theme: { one: "theme", many: "themes" },
  component: { one: "shared part", many: "shared parts" },
  master: { one: "list entry", many: "list entries" },
} as const;
export type RecordKind = keyof typeof RECORD_KINDS;
export const isRecordKind = (k: string): k is RecordKind => Object.hasOwn(RECORD_KINDS, k);

/** Deleting one of these also asks for the person's own password. */
export const PASSWORD_KINDS: readonly RecordKind[] = ["client", "vendor", "bid", "user"];

/** At most this many records in one go, so that the preview stays readable. */
export const MAX_RECORDS = 200;

export const recordCount = (kind: RecordKind, n: number) => `${n} ${n === 1 ? RECORD_KINDS[kind].one : RECORD_KINDS[kind].many}`;

/** What has to be typed before anything is deleted for good: the name of the record, or the number and the word for several. */
export const deletePhrase = (kind: RecordKind, names: string[]) => (names.length === 1 ? names[0].replace(/\s+/g, " ").trim() : `delete ${recordCount(kind, names.length)}`);
export const phraseMatches = (typed: string, phrase: string) => typed.replace(/\s+/g, " ").trim().toLowerCase() === phrase.toLowerCase();

/** One line of the preview: what happens to how many records. */
export interface ImpactLine { what: string; count: number }
export interface RecordImpact {
  /** Deleted together with it */
  removed: ImpactLine[];
  /** Stays, without the link to it */
  kept: ImpactLine[];
  /** Things to know that are not a number */
  notes: string[];
}
export const mergeImpact = (all: RecordImpact[]): RecordImpact => {
  const sum = (k: "removed" | "kept") => { const m = new Map<string, number>(); for (const i of all) for (const l of i[k]) m.set(l.what, (m.get(l.what) ?? 0) + l.count); return [...m].map(([what, count]) => ({ what, count })); };
  return { removed: sum("removed"), kept: sum("kept"), notes: [...new Set(all.flatMap((i) => i.notes))] };
};

/** The single actions of User & Access Management that archiving, restoring and deleting a kind needs. */
export const RECORD_ACTIONS: Record<RecordKind, string[]> = {
  client: ["clients.delete"], vendor: ["vendors.delete"], bid: ["rfqs.delete", "bids.delete"], user: ["users.delete"], team: ["users.configure"], rate_card: ["rate_cards.delete"], template: ["templates.delete"], terms: ["terms.delete"],
  contract: ["contracts.delete"], vendor_request: ["procurement.delete"], purchase_order: ["procurement.delete"], client_onboarding: ["client_onboarding.delete"], vendor_onboarding: ["vendor_onboarding.delete"], workflow: ["workflows.delete"], report: ["reports.delete"],
  email_template: ["design_studio.delete"], design_document: ["design_studio.delete"], theme: ["design_studio.delete"], component: ["design_studio.delete"], master: ["master_data.delete"],
};
/** The first of these actions that was taken away from somebody who has the feature. A plain level leaves the decision to the level itself. */
export function blockedAction(access: Record<string, { level: string; actions?: string[] } | undefined>, kind: RecordKind): string | null {
  return RECORD_ACTIONS[kind].find((x) => { const [f, a] = x.split("."); const e = access[f]; return !!e?.actions && !e.actions.includes(a); }) ?? null;
}
