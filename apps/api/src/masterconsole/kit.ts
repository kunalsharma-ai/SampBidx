import { BadRequestException, HttpException } from "@nestjs/common";
import { createHash } from "node:crypto";
import type { AuthUser } from "../common/context";
import type { MasterDesk } from "./desk";

/** The building blocks of the sections and changes offered to the Master Samp Console, in the words of its contract. */
export type Scalar = string | number | boolean | null;
export type Values = Record<string, Scalar>;
export interface Option { value: string; label: string }
export interface Field { key: string; label: string; kind: "text" | "textarea" | "number" | "boolean" | "select" | "multiselect" | "date"; required?: boolean; help?: string; options?: Option[]; source?: string; min?: number; max?: number; from?: string }
export interface Change { field: string; label: string; from: Scalar; to: Scalar }
/** What forms can choose from. It depends on what is set up in SampBidX. */
export interface Choices { features: Option[]; modules: Option[]; feedbackStatuses: Option[]; feedbackPriorities: Option[]; feedbackTopics: Option[]; /** Entries of the public website by kind */ site: Record<string, Option[]>; catalogue: Record<"INDUSTRY" | "CATEGORY" | "PRODUCT" | "SERVICE", Option[]> }
/** The contract allows 300 entries in a form. A longer list cannot be offered whole, and half of it would lose the rest when it is saved, so such a field is left out. */
export const usable = (fields: Field[]) => fields.filter((f) => !/select/.test(f.kind) || f.source || (f.options?.length && f.options.length <= 300));
type Fields = Field[] | ((c: Choices) => Field[]);

export interface Ask { d: MasterDesk; u: AuthUser; id: string; p: Values }
/** A change that was worked out but not made: `run` makes it. A text it returns is told to the master admin. */
export interface Planned { label: string | null; client?: { id: string; name: string } | null; basis: unknown; changes: Change[]; warnings?: string[]; run: () => Promise<unknown> }
/** What `run` may say about the outcome. */
export interface Done { message?: string; client?: { id: string; name: string } }
export interface Command {
  type: string; label: string; description?: string; scope: string; target: string | null; list?: string; sensitive?: boolean; fields: Fields;
  /** Whether it makes sense for a row with these fields */
  when?: (row: Values, id: string) => boolean;
  plan: (x: Ask) => Promise<Planned>;
}

export const LONGEST = 4000;
/** Values that fill a form travel in the row under this prefix, apart from the columns. */
export const FORM = "f_";
export const words = (s: string) => { const t = s.toLowerCase().replace(/[_.]/g, " "); return t.charAt(0).toUpperCase() + t.slice(1); };
export const options = (o: Record<string, string> | readonly string[]): Option[] => (Array.isArray(o) ? (o as string[]).map((value) => ({ value, label: words(value) })) : Object.entries(o).map(([value, label]) => ({ value, label })));
export const day = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString().slice(0, 10) : null);
export const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v) ?? "").digest("base64url").slice(0, 22);
export const list = (v: Scalar | undefined) => (typeof v === "string" && v ? v.split(",") : []);
export const lines = (v: Scalar | undefined) => (typeof v === "string" ? v.split(/\r?\n/).map((x) => x.trim()).filter(Boolean) : []);
export const change = (field: string, label: string, from: Scalar | undefined, to: Scalar | undefined): Change => ({ field, label, from: cut(from), to: cut(to) });
const cut = (v: Scalar | undefined) => (typeof v === "string" ? v.slice(0, LONGEST) : v ?? null);

/** The reason a service of SampBidX gave for refusing, in its own words. */
export function reasonOf(e: HttpException): string {
  const r = e.getResponse() as string | { message?: string | string[]; fields?: { path: string; message: string }[] };
  if (typeof r === "string") return r;
  const said = [r.message].flat().filter(Boolean).join(". ") || e.message, more = (r.fields ?? []).map((f) => f.message).filter((m) => m && !said.includes(m));
  return [said, more.join(". ")].filter(Boolean).join(": ").slice(0, 1000);
}

const F = (kind: Field["kind"]) => (key: string, label: string, o: Partial<Field> = {}): Field => ({ key, label, kind, ...o });
export const text = F("text"), area = F("textarea"), num = F("number"), yes = F("boolean"), pick = F("select"), many = F("multiselect"), date = F("date");
export const why = (required = false) => text("reason", "Reason", { required, help: "Kept in the audit log of SampBidX" });

interface Edit {
  type: string; label: string; description?: string; scope: string; target: string; sensitive?: boolean; when?: Command["when"];
  /** These show the present value and can be changed. */
  fields: Fields;
  /** Asked for in addition, such as a reason. */
  extra?: Field[];
  read: (d: MasterDesk, id: string) => Promise<{ label: string; client?: Planned["client"]; basis?: unknown; now: Values }>;
  /** `next` has every value of the form, `p` what was typed in addition. */
  save: (x: Ask, next: Values, changed: string[]) => Promise<unknown>;
  warn?: (x: Ask, next: Values, changed: string[]) => Promise<string[]> | string[];
}
/** A form that is filled with the present values. What was emptied is emptied, and only what differs is shown as a change. */
export function edit(e: Edit): Command {
  const own = (c: Choices) => usable(typeof e.fields === "function" ? e.fields(c) : e.fields);
  return {
    type: e.type, label: e.label, description: e.description, scope: e.scope, target: e.target, sensitive: e.sensitive, when: e.when,
    fields: (c) => [...own(c).map((f) => ({ ...f, from: FORM + f.key })), ...(e.extra ?? [])],
    async plan(x) {
      const r = await e.read(x.d, x.id), warnings: string[] = [], next: Values = {}, changes: Change[] = [], changed: string[] = [];
      for (const f of own(await x.d.choices())) {
        const was = r.now[f.key] ?? null, empty: Scalar = f.kind === "boolean" ? false : f.kind === "number" || f.kind === "date" ? null : "";
        // A text that does not fit into the form was not shown in it, so an empty answer does not mean that it should go.
        if (typeof was === "string" && was.length > LONGEST) { if (x.p[f.key] !== undefined) throw new BadRequestException(`${f.label} is too long to be changed here. Use the SampBidX console.`); warnings.push(`${f.label} is too long to be shown here and stays as it is.`); next[f.key] = was; continue; }
        const to = (next[f.key] = x.p[f.key] ?? empty);
        if ((was ?? empty) === to) continue;
        changed.push(f.key); changes.push(change(f.key, f.label, was, to));
      }
      if (!changed.length && !(e.extra ?? []).some((f) => f.kind === "boolean" && x.p[f.key])) throw new BadRequestException("Nothing was changed");
      if (e.warn) warnings.push(...(await e.warn(x, next, changed)));
      return { label: r.label, client: r.client, basis: r.basis ?? r.now, changes, warnings, run: () => e.save(x, next, changed) };
    },
  };
}
/** Only the values of a form that were changed. */
export const only = (next: Values, changed: string[]) => Object.fromEntries(changed.map((k) => [k, next[k]])) as Values;

export interface Row { id: string; version: string; label: string; fields: Values; commands?: string[] }
type Cell = Scalar | Date | undefined;
/** One record. `form` are the present values of its forms; a text that does not fit is left out and cannot be lost that way, see `edit`. */
export function row(id: string, label: string, columns: Record<string, Cell>, form: Values = {}): Row {
  const show = (v: Cell) => (v instanceof Date ? v.toISOString() : typeof v === "string" ? v.slice(0, LONGEST) : v ?? null);
  const fields = { ...Object.fromEntries(Object.entries(columns).map(([k, v]) => [k, show(v)])), ...Object.fromEntries(Object.entries(form).map(([k, v]) => [FORM + k, typeof v === "string" && v.length > LONGEST ? null : v ?? null])) };
  return { id, version: hash(fields), label: (label || id).slice(0, 300), fields };
}

type Kind = "text" | "number" | "date" | "status" | "boolean";
export const cols = (c: Record<string, [label: string, kind?: Kind]>) => Object.entries(c).map(([key, [label, kind = "text"]]) => ({ key, label, kind }));
export interface Query { q?: string; after?: string; limit: number }
export interface Page { items: Row[]; next: string | null; total?: number }
export type Section =
  | { kind: "facts"; title: string; facts: { label: string; value: Scalar; kind: Kind }[] }
  | { kind: "table"; title: string; columns: ReturnType<typeof cols>; rows: Values[] }
  | { kind: "messages"; title: string; messages: { who: string; at: string; text: string; note?: string }[] };
/** One list of the Master Console: a page of the Console Admin. */
export interface List {
  resource: string; label: string; group: string; description?: string; scope: string; columns: ReturnType<typeof cols>;
  page: (d: MasterDesk, q: Query, u: AuthUser) => Promise<Page>;
  /** The record page */
  one?: (d: MasterDesk, id: string, u: AuthUser) => Promise<{ row: Row; sections: Section[] }>;
}
const plain = (v: Cell): Scalar => (v instanceof Date ? v.toISOString() : typeof v === "string" ? v.slice(0, LONGEST) : v ?? null);
export const facts = (title: string, f: [label: string, value: Cell, kind?: Kind][]): Section => ({ kind: "facts", title, facts: f.filter(([, v]) => v !== null && v !== undefined && v !== "").slice(0, 60).map(([label, v, kind]) => ({ label: label.slice(0, 80), value: plain(v), kind: kind ?? (v instanceof Date ? "date" : typeof v === "number" ? "number" : typeof v === "boolean" ? "boolean" : "text") })) });
export const table = (title: string, columns: ReturnType<typeof cols>, rows: Record<string, Cell>[]): Section => ({ kind: "table", title, columns, rows: rows.slice(0, 200).map((r) => Object.fromEntries(columns.map((c) => [c.key, plain(r[c.key])]))) });
export const messages = (title: string, m: { who: string; at: Date | string; text: string; note?: boolean }[]): Section => ({ kind: "messages", title, messages: m.slice(-300).map((x) => ({ who: x.who.slice(0, 120), at: new Date(x.at).toISOString(), text: x.text.slice(0, LONGEST), ...(x.note ? { note: "Internal note" } : {}) })) });

const startOf = (q: Query) => Math.min(Number(q.after ?? 0), 10_000_000);
const pageOf = (items: Row[], from: number, limit: number, total: number): Page => ({ items, next: from + limit < total ? String(from + limit) : null, total });
/** For lists the Console loads whole: paging, and search where the Console has none, happen here. Only what is in the columns is searched. */
export function whole(rows: Row[], q: Query, search = true): Page {
  const needle = search ? q.q?.toLowerCase() : undefined, from = startOf(q);
  const found = needle ? rows.filter((r) => Object.entries(r.fields).filter(([k]) => !k.startsWith(FORM)).map(([, v]) => v).join("\n").toLowerCase().includes(needle)) : rows;
  return pageOf(found.slice(from, from + q.limit), from, q.limit, found.length);
}
/** The same where a row costs more to put together: only those of the page are. */
export async function part<T>(list: T[], q: Query, show: (x: T[]) => Promise<Row[]>): Promise<Page> { const from = startOf(q); return pageOf(await show(list.slice(from, from + q.limit)), from, q.limit, list.length); }
/** For lists the Console pages by a fixed size: one page here may need parts of several there. */
export async function pieces<T>(q: Query, size: number, read: (page: number) => Promise<{ total: number; items: T[] }>, show: (x: T[]) => Row[] | Promise<Row[]>): Promise<Page> {
  const from = startOf(q), skip = from % size, found: T[] = [];
  let n = Math.floor(from / size) + 1, total = 0;
  do { const r = await read(n); total = r.total; found.push(...r.items); n++; } while (found.length < skip + q.limit && (n - 1) * size < total);
  return pageOf(await show(found.slice(skip, skip + q.limit)), from, q.limit, total);
}
/** For lists that are read straight from a table. */
export async function paged<T>(q: Query, count: () => Promise<number>, read: (x: { skip: number; take: number }) => Promise<T[]>, show: (x: T[]) => Row[] | Promise<Row[]>): Promise<Page> {
  const from = startOf(q), [total, rows] = await Promise.all([count(), read({ skip: from, take: q.limit })]);
  return pageOf(await show(rows), from, q.limit, total);
}
/** What a service may answer about an e-mail it sent. */
export const mailed = (r: { delivery?: string | null; error?: string | null } | null | undefined, sent = "The e-mail was handed to the mail server."): string => !r ? "" : r.delivery === "failed" || r.delivery === "bounced" ? "The e-mail could not be sent. Check the mail settings of SampBidX, then send it again." : r.delivery === "pending" || !r.delivery ? "The e-mail is waiting to be sent." : sent;
