import { CircleSlash, Copy, Database, FileStack, HelpCircle, Plus, Store, TriangleAlert, UserPlus, Users, Wand2, type LucideIcon } from "lucide-react";
import { IMPORTS, type ImportChoice, type ImportKind, type ImportMode, type ImportState } from "@sampbidx/core";
import { APP } from "@/lib/routing";

export interface RowResult { row: number; name: string; detail: string; state: ImportState; notes: string[]; bad: string[]; match?: { id: string | null; code: string; name: string; reason: string }; sameAsRow?: number; cells: string[] }
export interface Summary { rows: number; added: number; updated: number; contacts: number; same: number; check: number; skipped: number; failed: number }
export interface CheckResult { sheets: string[]; sheet: string; headers: string[]; mapping: Record<string, number>; sample: string[][]; rows: number; missing: string[]; before: { id: string; at: string; by: string | null; added: number; updated: number } | null; columns?: Record<string, number>; results: RowResult[]; summary: Summary | null; newValues: { list: string; label: string; values: string[] }[]; canAddValues: boolean }
export interface ImportRun { id: string; kind: ImportKind; list: string | null; fileName: string; status: "RUNNING" | "DONE" | "FAILED"; progress: number; rows: number; added: number; updated: number; contacts: number; skipped: number; failed: number; error: string | null; by: string | null; createdAt: string; finishedAt: string | null; reportRows?: number; newValues?: { label: string; values: string[] }[] }
export interface Choices { existing: ImportMode; rules: string[]; decisions: Record<string, ImportChoice>; edits: Record<string, Record<string, string>> }

/** Every kind of import has its own sign and pair of colours. */
export const KIND_LOOK: Record<ImportKind, { Icon: LucideIcon; tone: string; to: string; text: string }> = {
  clients: { Icon: Users, tone: "#4f46e5", to: "#0ea5e9", text: "Companies, contact persons and terms" },
  vendors: { Icon: Store, tone: "#0f766e", to: "#22a06b", text: "Suppliers, what they can do and where" },
  bids: { Icon: FileStack, tone: "#c2410c", to: "#f59e0b", text: "Requests with client, study details and dates" },
  "master-data": { Icon: Database, tone: "#7c3aed", to: "#db2777", text: "Options for the dropdowns of every form" },
};
export const grad = (k: ImportKind) => ({ background: `linear-gradient(135deg, ${KIND_LOOK[k].tone}, ${KIND_LOOK[k].to})` });
export const homeOf = (k: ImportKind, list?: string | null) => `${APP}${{ clients: "/clients", vendors: "/vendors", bids: "/bids/requests", "master-data": `/master-data${list ? `?list=${list}` : ""}` }[k]}`;
/** Every import lives next to the list it fills. */
export const importHref = (k: ImportKind, sub = "") => `${APP}${{ clients: "/clients", vendors: "/vendors", bids: "/bids", "master-data": "/master-data" }[k]}/import${sub}`;
export const recordHref = (k: ImportKind, id: string) => (k === "clients" ? `${APP}/clients/${id}` : k === "vendors" ? `${APP}/dashboards/vendors/${id}` : k === "bids" ? `${APP}/rfqs/${id}` : null);

export const STATE_LOOK: Record<ImportState, { label: string; tone: string; Icon: LucideIcon }> = {
  new: { label: "New", tone: "#15803d", Icon: Plus }, fill: { label: "Changes a record", tone: "#4f46e5", Icon: Wand2 }, person: { label: "Another contact", tone: "#0284c7", Icon: UserPlus }, check: { label: "You decide", tone: "#d97706", Icon: HelpCircle },
  same: { label: "Already there", tone: "#64748b", Icon: Copy }, skip: { label: "Left out", tone: "#64748b", Icon: CircleSlash }, error: { label: "Needs correction", tone: "#dc2626", Icon: TriangleAlert },
};
export const STATE_ORDER: ImportState[] = ["error", "check", "new", "fill", "person", "same", "skip"];
export const MODES: Record<ImportMode, { label: string; text: string }> = {
  skip: { label: "Leave them as they are", text: "Rows of known records are left out." },
  fill: { label: "Complete empty fields", text: "Only empty fields are filled. Nothing is replaced." },
  update: { label: "Replace with the values of the file", text: "Filled cells replace the present value. Every change is shown before you confirm. Empty cells never delete anything." },
};
/** What a person can decide about a row that looks like a known record. */
export function choicesFor(kind: ImportKind): [ImportChoice, string][] {
  if (kind === "bids") return [["new", "Add as new"], ["skip", "Leave out"]];
  if (kind === "master-data") return [["fill", "Bring it back"], ["skip", "Leave out"]];
  return [["new", "Add as new"], ["fill", kind === "clients" ? "Same client" : "Same vendor"], ["skip", "Leave out"]];
}
export const count = (n: number, k: ImportKind) => (n === 1 ? IMPORTS[k].one : IMPORTS[k].many);

export const readFile = (f: File) => new Promise<string>((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] ?? ""); r.onerror = () => bad(new Error("The file could not be read")); r.readAsDataURL(f); });
/** A file the server makes from what is on the screen. */
export async function downloadPost(path: string, body: object, name: string) {
  const r = await fetch(`/api${path}`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "x-sbx-csrf": "1" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { message?: string }).message ?? "The report could not be made");
  const a = document.createElement("a"); a.href = URL.createObjectURL(await r.blob()); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
