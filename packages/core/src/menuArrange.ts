/** The order a person gave to the menu. Only names of sections and entries: what somebody may open is decided elsewhere. */
export interface MenuArrangement { sections: string[]; entries: Record<string, string[]> }

const KEY = /^[a-zA-Z][a-zA-Z0-9._-]{0,59}$/;
const keys = (x: unknown) => (Array.isArray(x) ? [...new Set(x.filter((k): k is string => typeof k === "string" && KEY.test(k)))].slice(0, 60) : []);

/** Null when there is nothing to keep, so the default order applies. */
export function sanitizeMenuArrangement(input: unknown): MenuArrangement | null {
  if (!input || typeof input !== "object") return null;
  const x = input as { sections?: unknown; entries?: unknown }; const sections = keys(x.sections);
  const entries: Record<string, string[]> = {};
  if (x.entries && typeof x.entries === "object" && !Array.isArray(x.entries)) for (const [k, v] of Object.entries(x.entries).slice(0, 30)) { const list = keys(v); if (KEY.test(k) && list.length) entries[k] = list; }
  return sections.length || Object.keys(entries).length ? { sections, entries } : null;
}

/** Puts `all` in the saved order. Unknown names are left out, and what was added since stays behind its usual neighbour. */
export function arrangeKeys(all: string[], saved?: string[] | null): string[] {
  const out = [...new Set(saved ?? [])].filter((k) => all.includes(k));
  all.forEach((k, i) => { if (!out.includes(k)) out.splice(i ? out.indexOf(all[i - 1]) + 1 : 0, 0, k); });
  return out;
}
