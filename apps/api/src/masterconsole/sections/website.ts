import { BadRequestException, NotFoundException } from "@nestjs/common";
import { SITE_KINDS, SITE_SETTINGS, type SiteField } from "@sampbidx/core";
import type { SiteEntry } from "@prisma/client";
import type { MasterDesk } from "../desk";
import { area, change, cols, date, edit, lines, list, many, num, options, pick, row, text, whole, words, yes, type Choices, type Command, type Field, type List, type Scalar, type Values } from "../kit";

type Data = Record<string, unknown>;
/** What a form of the Master Console can hold. Pictures, icons, buttons, steps and film strips stay with the SampBidX console, and a save leaves them as they are. */
const SIMPLE = ["text", "long", "rich", "slug", "url", "email", "choice", "toggle", "number", "date", "color", "words", "refs", "features"];
const simple = (f: SiteField[]) => f.filter((x) => SIMPLE.includes(x.type));
function field(x: SiteField, c: Choices): Field {
  const o = { required: x.required && x.type !== "toggle", help: x.hint?.slice(0, 300) }, choices = (x.choices ?? []).map(([value, label]) => ({ value, label }));
  switch (x.type) {
    case "long": case "rich": return area(x.key, x.label, o);
    case "words": return area(x.key, x.label, { ...o, help: "One per line" });
    case "toggle": return yes(x.key, x.label, o);
    case "number": return num(x.key, x.label, { ...o, min: x.min, max: x.max });
    case "date": return date(x.key, x.label, o);
    case "choice": return (x.max ? many : pick)(x.key, x.label, { ...o, options: choices });
    case "refs": return (x.one ? pick : many)(x.key, x.label, { ...o, options: c.site[x.of ?? ""] ?? [] });
    case "features": return many(x.key, x.label, { ...o, options: c.features });
    default: return text(x.key, x.label, o);
  }
}
const LISTED = ["refs", "features", "choice"];
const shown = (fields: SiteField[], d: Data): Values => Object.fromEntries(simple(fields).map((x) => { const v = d[x.key]; return [x.key, (Array.isArray(v) ? v.join(x.type === "words" ? "\n" : ",") : (v as Scalar)) ?? null]; }));
/** The stored content with what the form changed. */
const merged = (fields: SiteField[], d: Data, n: Values, changed: string[]): Data => ({ ...d, ...Object.fromEntries(fields.filter((x) => changed.includes(x.key)).map((x) => [x.key, x.type === "words" ? lines(n[x.key]) : LISTED.includes(x.type) && (x.type === "choice" ? x.max : !x.one) ? list(n[x.key]) : n[x.key]])) });

// ---------------------------------------------------------------- entries
const KIND = new Map(SITE_KINDS.map((k) => [k.key, k])), titleOf = (e: SiteEntry) => String((e.draft as Data)[KIND.get(e.kind)?.title ?? "title"] ?? "");
const STATUS: Record<string, string> = { DRAFT: "Draft", PUBLISHED: "Published", ARCHIVED: "Archived" };
const changedOf = (e: SiteEntry) => e.status === "PUBLISHED" && JSON.stringify(e.draft) !== JSON.stringify(e.live);
const entry = async (d: MasterDesk, id: string) => { const e = await d.prisma.siteEntry.findUnique({ where: { id } }); if (!e || !KIND.has(e.kind)) throw new NotFoundException("This entry was not found"); return e; };
const website: List = {
  resource: "website", label: "Website content", group: "Website", scope: "website.read", description: "Everything visitors read: sections, features, questions, articles, updates, links and pages",
  columns: cols({ title: ["Entry"], kind: ["Kind"], status: ["Status", "status"], waiting: ["Changes not published", "boolean"], place: ["Place", "number"], updatedAt: ["Changed", "date"], by: ["By"], builtin: ["Came with SampBidX", "boolean"] }),
  async page(d, q) {
    const order = SITE_KINDS.map((k) => k.key), rows = (await d.prisma.siteEntry.findMany({ where: { kind: { in: order } }, orderBy: [{ sort: "asc" }, { createdAt: "asc" }, { id: "asc" }] })).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
    return whole(rows.map((e) => row(e.id, titleOf(e), { title: titleOf(e), kind: KIND.get(e.kind)!.one, status: STATUS[e.status] ?? words(e.status), waiting: changedOf(e), place: e.sort, updatedAt: e.updatedAt, by: e.updatedByName, builtin: e.builtin }, shown(KIND.get(e.kind)!.fields, e.draft as Data))), q);
  },
};
const act = (action: string, label: string, to: string, when: Command["when"], x: { description?: string; sensitive?: boolean; warning?: string } = {}): Command => ({ type: `website.${action}`, label, description: x.description, sensitive: x.sensitive, scope: "website.write", target: "website", fields: [], when, async plan({ d, u, id }) { const e = await entry(d, id); return { label: titleOf(e), basis: e.updatedAt, changes: [change("status", "Status", STATUS[e.status] ?? e.status, to)], warnings: x.warning ? [x.warning] : [], run: async () => { await d.site.act(u, id, action); } }; } });
const is = (...s: string[]) => (r: Values) => s.includes(String(r.status));
const slug = (k: string) => k.toLowerCase().replace(/_/g, "-");
const entryCommands: Command[] = [
  { type: "website.add", label: "Add an entry", description: "It starts as a draft. Fill it in with Edit, then publish it.", scope: "website.write", target: null, list: "website", fields: [pick("kind", "Kind", { required: true, options: options(Object.fromEntries(SITE_KINDS.map((k) => [k.key, k.one]))) }), text("title", "Title", { required: true, help: "For a redirect: the old address" })],
    async plan({ d, u, p }) { const k = KIND.get(String(p.kind)); if (!k) throw new BadRequestException("Choose the kind"); return { label: String(p.title), basis: null, changes: [change("title", k.one, null, p.title), change("status", "Status", null, "Draft")], run: async () => { await d.site.create(u, { kind: k.key, data: { [k.title]: p.title } }); } }; } },
  ...SITE_KINDS.map((k) => edit({ type: `website.edit-${slug(k.key)}`, label: "Edit", description: k.text, scope: "website.write", target: "website", when: (r) => r.kind === k.one && r.status !== "Archived", fields: (c) => simple(k.fields).map((f) => ({ ...field(f, c), ...(f.key === k.title ? {} : { required: false }) })), extra: [yes("publish", "Publish it straight away")],
    read: async (d, id) => { const e = await entry(d, id); if (e.kind !== k.key) throw new BadRequestException("This is another kind of entry"); return { label: titleOf(e), basis: e.updatedAt, now: shown(k.fields, e.draft as Data) }; },
    save: async ({ d, u, id, p }, n, c) => { const e = await entry(d, id); await d.site.save(u, id, { data: merged(k.fields, e.draft as Data, n, c), publish: p.publish ?? false, updatedAt: e.updatedAt.toISOString() }); } })),
  act("publish", "Publish", "Published", (r) => r.status === "Draft" || (r.status === "Published" && r.waiting === true), { warning: "Visitors see it at once." }), act("unpublish", "Take off the website", "Draft", is("Published"), { sensitive: true }),
  act("discard", "Discard changes", "Published, as visitors see it now", (r) => r.status === "Published" && r.waiting === true, { sensitive: true }), act("reset", "Back to the original", "The text that came with SampBidX", (r) => r.builtin === true && r.status !== "Archived", { sensitive: true, warning: "Your own text in this entry is replaced. If it is published, visitors see the original at once." }),
  act("duplicate", "Duplicate", "A copy as a draft", () => true), act("archive", "Archive", "Archived", is("Draft", "Published"), { sensitive: true }), act("restore", "Restore", "Draft", is("Archived")),
  { type: "website.delete", label: "Delete", description: "Only an archived entry of your own", scope: "website.write", target: "website", sensitive: true, when: (r) => r.status === "Archived" && !r.builtin, fields: [], async plan({ d, u, id }) { const e = await entry(d, id); return { label: titleOf(e), basis: e.updatedAt, changes: [change("title", KIND.get(e.kind)!.one, titleOf(e), null)], warnings: ["It cannot be brought back."], run: async () => { await d.site.remove(u, id); } }; } },
];

// ---------------------------------------------------------------- settings of the website, in parts of at most 40 fields
const PARTS = SITE_SETTINGS.flatMap((g) => { const all = simple(g.fields), n = Math.ceil(all.length / 40); return Array.from({ length: n }, (_, i) => ({ id: i ? `${g.key}-${i + 1}` : g.key, group: g, name: n > 1 ? `${g.name} (${i + 1} of ${n})` : g.name, fields: all.slice(i * 40, i * 40 + 40) })); });
const siteSettings: List = {
  resource: "website-settings", label: "Website settings", group: "Website", scope: "website.read", columns: cols({ name: ["Settings"], about: ["What for"] }),
  page: async (d, q) => { const s = await d.site.settings(); return whole(PARTS.map((p) => row(p.id, p.name, { name: p.name, about: p.group.text }, shown(p.fields, (s[p.group.key] ?? {}) as Data))), q); },
};
const settingCommands = PARTS.map((p) => edit({ type: `website-settings.${p.id}`, label: "Change", description: "Visitors see the change at once", scope: "website.write", target: "website-settings", when: (_r, id) => id === p.id, fields: (c) => p.fields.map((f) => field(f, c)),
  read: async (d, id) => { if (id !== p.id) throw new BadRequestException("These are other settings"); return { label: p.name, now: shown(p.fields, ((await d.site.settings())[p.group.key] ?? {}) as Data) }; },
  save: async ({ d, u }, n, c) => { await d.site.saveSettings(u, p.group.key, merged(p.fields, ((await d.site.settings())[p.group.key] ?? {}) as Data, n, c)); } }));
export const WEBSITE_LISTS = [website, siteSettings];
export const WEBSITE_COMMANDS = [...entryCommands, ...settingCommands];
