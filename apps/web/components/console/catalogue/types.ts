import type { CatalogueEntry, CatalogueKind, CatalogueFieldType } from "@sampbidx/core";
export type Entry = CatalogueEntry & { owner: string | null; origin: string; version: number; updatedAt: string; sharedWith: number };
export type ClientRow = { id: string; name: string; industries: string[]; products: string[]; services: number; perIndustry: Record<string, number>; own: number; mayAddServices: boolean };
export type All = { defaults: { industries: string[]; products: string[] }; clients: ClientRow[]; entries: Entry[] };
export type Share = { mode: "none" | "industry" | "all" | "clients"; clients: string[] };
export type ClientEntry = { key: string; kind: CatalogueKind; name: string; industryKeys: string[]; categoryKey?: string | null; parentKey?: string | null; serviceKeys: string[]; productKeys: string[]; active: boolean; locked: boolean; own: boolean; icon?: string; accent?: string; type?: CatalogueFieldType; options?: string[]; required: boolean; optionsOff: string[]; allowed: boolean; clientOff: boolean; live: boolean };
export type Policy = { mayAddServices: boolean };
export type OneClient = { client: { id: string; name: string; status: string }; policy: Policy; entries: ClientEntry[]; history: { id: string; at: string; action: string; actorName: string | null; details: { on?: string[]; onCount?: number; off?: string[]; offCount?: number; fields?: string[]; policy?: string[] } }[] };
export const lines = (v: string) => [...new Set(v.split(/\n/).map((x) => x.trim()).filter(Boolean))];
