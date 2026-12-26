/**
 * Feedback & Suggestions Centre: what can be sent in, how the form looks, which steps a submission goes through and what
 * people are told. The Console Admin changes all of it (Console > Feedback > Settings); these are the first values.
 * docs/FEEDBACK-CENTRE.md has the overview.
 */

// ---------------------------------------------------------------- categories
/** What a category is about. It decides which figures it counts in, whatever the Console calls the category. */
export const FEEDBACK_KINDS = ["general", "feature", "improvement", "bug", "question", "ui", "performance", "praise", "other"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];
export const FEEDBACK_KIND_LABEL: Record<FeedbackKind, string> = {
  general: "General opinion", feature: "Request for something new", improvement: "Improvement", bug: "Technical issue", question: "Question", ui: "Design and usability", performance: "Speed", praise: "Appreciation", other: "Other",
};
export const FEEDBACK_ICONS = ["message", "sparkles", "trending-up", "bug", "help", "palette", "gauge", "heart", "shapes", "lightbulb", "star", "flag", "shield", "users"] as const;
export type FeedbackIcon = (typeof FEEDBACK_ICONS)[number];
export interface FeedbackCategory { key: string; name: string; text: string; icon: FeedbackIcon; tone: string; kind: FeedbackKind; active: boolean }

// ---------------------------------------------------------------- form
export const FEEDBACK_FIELD_TYPES = ["text", "long", "choice", "number", "date", "yesno"] as const;
export type FeedbackFieldType = (typeof FEEDBACK_FIELD_TYPES)[number];
export const FEEDBACK_FIELD_TYPE_LABEL: Record<FeedbackFieldType, string> = { text: "Short text", long: "Long text", choice: "Choice from a list", number: "Number", date: "Date", yesno: "Yes or no" };
/** Fields with a place of their own in the record. They can be renamed, moved and switched off, but not deleted. */
export const FEEDBACK_BUILTIN = ["title", "subject", "module", "description", "rating", "priority", "files", "recording"] as const;
export type FeedbackBuiltin = (typeof FEEDBACK_BUILTIN)[number];
export interface FeedbackField {
  key: string; label: string; help: string; type: FeedbackFieldType; options: string[]; required: boolean; active: boolean;
  /** Only for these categories; empty: for all */
  categories: string[];
}
export const isBuiltinField = (key: string): key is FeedbackBuiltin => (FEEDBACK_BUILTIN as readonly string[]).includes(key);

// ---------------------------------------------------------------- status and priority
/** The stage behind a status. Figures, filters and rules use the stage, so a renamed or added status still counts. */
export const FEEDBACK_STAGES = ["new", "review", "progress", "waiting", "planned", "resolved", "rejected", "closed", "withdrawn"] as const;
export type FeedbackStage = (typeof FEEDBACK_STAGES)[number];
export const FEEDBACK_STAGE_LABEL: Record<FeedbackStage, string> = { new: "New", review: "Under review", progress: "In progress", waiting: "Awaiting user response", planned: "Planned", resolved: "Resolved", rejected: "Rejected", closed: "Closed", withdrawn: "Withdrawn" };
export const FEEDBACK_DONE: FeedbackStage[] = ["resolved", "rejected", "closed", "withdrawn"];
export interface FeedbackStatus { key: string; name: string; text: string; tone: string; stage: FeedbackStage; active: boolean }
/** Statuses the program sets by itself. They can be renamed, not switched off. */
export const FEEDBACK_FIXED_STATUS = ["SUBMITTED", "UNDER_REVIEW", "AWAITING_USER", "RESOLVED", "CLOSED", "WITHDRAWN"];
export interface FeedbackPriority { key: string; name: string; tone: string; active: boolean; /** Reported at the top of the dashboard */ critical: boolean }

/** The filters of My Feedback. */
export const MY_FEEDBACK_FILTERS: { key: string; label: string; stages: FeedbackStage[] }[] = [
  { key: "all", label: "All", stages: [] }, { key: "submitted", label: "Submitted", stages: ["new"] }, { key: "review", label: "Under Review", stages: ["review"] }, { key: "progress", label: "In Progress", stages: ["progress", "planned"] },
  { key: "waiting", label: "Awaiting User Response", stages: ["waiting"] }, { key: "resolved", label: "Resolved", stages: ["resolved"] }, { key: "closed", label: "Closed", stages: ["closed", "rejected", "withdrawn"] },
];

// ---------------------------------------------------------------- messages
export const FEEDBACK_EVENTS = {
  submitted: { label: "Feedback successfully submitted", to: "user" }, acknowledged: { label: "Feedback acknowledged", to: "user" }, assigned: { label: "Feedback assigned", to: "user" }, status: { label: "Status changed", to: "user" },
  info: { label: "Additional information requested", to: "user" }, reply: { label: "Administrator response received", to: "user" }, resolved: { label: "Feedback resolved", to: "user" }, closed: { label: "Feedback closed or rejected", to: "user" },
  received: { label: "New feedback arrived", to: "team" }, answered: { label: "The user answered or added something", to: "team" }, responsible: { label: "Feedback assigned to a person", to: "team" },
} as const satisfies Record<string, { label: string; to: "user" | "team" }>;
export type FeedbackEvent = keyof typeof FEEDBACK_EVENTS;
export const FEEDBACK_EVENT_KEYS = Object.keys(FEEDBACK_EVENTS) as FeedbackEvent[];
/** text: the line in the notification centre. subject and body: the e-mail. */
export interface FeedbackTemplate { inApp: boolean; email: boolean; text: string; subject: string; body: string }
export const FEEDBACK_VARIABLES = ["reference", "title", "category", "status", "name", "message"] as const;

// ---------------------------------------------------------------- the rest
export const FEEDBACK_FILE_KINDS = { images: "Pictures (PNG, JPG, GIF, WebP)", pdf: "PDF", documents: "Word, Excel, PowerPoint, text and CSV", video: "Videos (MP4, WebM, MOV)" } as const;
export type FeedbackFileKind = keyof typeof FEEDBACK_FILE_KINDS;
export const FEEDBACK_MAX_MB = 8;
const KIND_OF: [FeedbackFileKind, RegExp][] = [["images", /\.(png|jpe?g|gif|webp)$/i], ["pdf", /\.pdf$/i], ["documents", /\.(docx|xlsx|pptx|txt|csv)$/i], ["video", /\.(mp4|webm|mov)$/i]];
export const feedbackFileKind = (name: string): FeedbackFileKind | null => KIND_OF.find(([, r]) => r.test(name))?.[0] ?? null;
export const feedbackAccept = (kinds: readonly FeedbackFileKind[]) => kinds.flatMap((k) => ({ images: [".png", ".jpg", ".jpeg", ".gif", ".webp"], pdf: [".pdf"], documents: [".docx", ".xlsx", ".pptx", ".txt", ".csv"], video: [".mp4", ".webm", ".mov"] })[k]).join(",");

export const FEEDBACK_PARTS = { trend: "Submissions per month", categories: "Categories", satisfaction: "Satisfaction ratings", modules: "Parts of the application", speed: "Speed of answers" } as const;
export type FeedbackPart = keyof typeof FEEDBACK_PARTS;
export interface FeedbackQuick { key: string; text: string; category: string; emoji: string; active: boolean }
export interface FeedbackConfig {
  texts: { headline: string; message: string; motto: string; objective: string; thanksTitle: string; thanksText: string };
  categories: FeedbackCategory[]; fields: FeedbackField[]; quick: FeedbackQuick[]; statuses: FeedbackStatus[]; priorities: FeedbackPriority[];
  /** labels: from the best to the worst */
  ratings: { stars: boolean; emoji: boolean; words: boolean; labels: string[] };
  anonymous: boolean; technical: boolean;
  files: { maxMb: number; maxCount: number; kinds: FeedbackFileKind[]; recordingSeconds: number };
  users: { addInfo: boolean; reply: boolean; documents: boolean; withdraw: boolean; reopen: boolean; reopenDays: number };
  events: Record<FeedbackEvent, FeedbackTemplate>;
  shortcut: { label: string; side: "end" | "start" };
  /** 0: kept until somebody deletes it */
  retention: { months: number; filesMonths: number };
  dashboard: { parts: FeedbackPart[]; /** People of a company who look after its feedback also see the figures */ company: boolean };
  /** People who work on feedback without an account in the Console */
  team: { key: string; name: string; email: string }[];
}

/** The parts of the application a person can choose, with the pages they stand for: the form opens with the part it was opened from. */
export const FEEDBACK_MODULES: [string, string[]][] = [
  ["Home and Overview", ["/", "/tasks", "/activities", "/notifications", "/feedback"]], ["Work Status and Team Status", ["/work", "/team-status"]], ["My Profile and account", ["/profile", "/account", "/access/mine"]], ["Bids and requests", ["/bids", "/rfqs", "/rfq", "/approvals", "/submissions", "/schedule", "/negotiations", "/contracts"]],
  ["Follow-ups", ["/follow-up-center", "/follow-up-tasks", "/follow-ups"]], ["Rate cards and pricing", ["/rate-cards", "/ratecards"]], ["Clients", ["/clients", "/dashboards/clients", "/onboarding/clients"]], ["Vendors", ["/vendors", "/dashboards/vendors", "/onboarding/vendors"]],
  ["Dashboards", ["/dashboards"]], ["Projects and SampTrek", ["/projects", "/dashboards/projects", "/workload"]], ["Analytics and reports", ["/analytics", "/bi", "/reports", "/insights"]], ["Performance and revenue", ["/performance", "/productivity"]],
  ["Templates and design", ["/studio", "/templates", "/branding", "/terms"]], ["E-mail", ["/email", "/settings/inbox", "/settings/email"]], ["SampConnect chat", ["/chat-directory", "/support"]], ["People, teams and access", ["/people", "/teams", "/team", "/access", "/invitations"]],
  ["Company Setup and plan", ["/company"]], ["Integrations", ["/integrations"]], ["Master Data and imports", ["/master-data"]], ["Settings and system", ["/settings", "/system", "/workflows", "/activity"]], ["Whole application", []],
];
/** The part a page belongs to: the longest matching beginning wins. */
export function moduleOfRoute(route: string): string | null {
  const path = `/${route.replace(/^\/?(app|console)(?=\/|$)/, "").replace(/^\/+/, "").replace(/[?#].*$/, "")}`; let hit: string | null = null, n = 0;
  for (const [name, starts] of FEEDBACK_MODULES) for (const x of starts) if ((path === x || (x !== "/" && path.startsWith(`${x}/`))) && x.length > n) { hit = name; n = x.length; }
  return hit;
}

const c = (key: string, name: string, text: string, icon: FeedbackIcon, tone: string, kind: FeedbackKind): FeedbackCategory => ({ key, name, text, icon, tone, kind, active: true });
const fd = (key: string, label: string, help = "", o: Partial<FeedbackField> = {}): FeedbackField => ({ key, label, help, type: "text", options: [], required: false, active: true, categories: [], ...o });
const st = (key: string, name: string, text: string, tone: string, stage: FeedbackStage): FeedbackStatus => ({ key, name, text, tone, stage, active: true });
const ev = (text: string, subject: string, body: string, email = false): FeedbackTemplate => ({ inApp: true, email, text, subject, body });

export const DEFAULT_FEEDBACK: FeedbackConfig = {
  texts: {
    headline: "Your Voice Makes SampBidx Better!", message: "Have an idea, suggestion, question or something we should improve? We'd love to hear from you.", motto: "Every suggestion matters. Every improvement starts with your feedback.", objective: "Your Feedback. Your Ideas. Our Continuous Improvement.",
    thanksTitle: "Thank You for Sharing Your Feedback!", thanksText: "Your voice matters. We've successfully received your submission and our team will review it.",
  },
  categories: [
    c("general", "General Feedback", "Share overall thoughts and experiences using SampBidx.", "message", "#2563eb", "general"), c("feature", "Feature Request", "Suggest new features, tools or functionality.", "sparkles", "#7c3aed", "feature"),
    c("improvement", "Improvement Suggestions", "Recommend improvements to existing modules and workflows.", "trending-up", "#0f766e", "improvement"), c("bug", "Technical Issue / Bug Report", "Report errors, glitches, performance problems or unexpected behaviour.", "bug", "#dc2626", "bug"),
    c("question", "Ask a Question", "Ask anything related to SampBidx, its features or usage.", "help", "#0369a1", "question"), c("ui", "UI/UX Feedback", "Share suggestions regarding application design, navigation and usability.", "palette", "#be185d", "ui"),
    c("performance", "Performance Feedback", "Report slow loading, delays or other performance-related issues.", "gauge", "#c2410c", "performance"), c("praise", "Appreciation / Compliment", "Appreciate a feature, team member or overall experience.", "heart", "#e11d48", "praise"),
    c("other", "Other", "Submit anything that does not fit the above categories.", "shapes", "#475569", "other"),
  ],
  fields: [
    fd("title", "Feedback title", "A few words that say what it is about.", { required: true }), fd("subject", "Subject", "For example the screen, report or client step you were working on."), fd("module", "Module or section", "The part of SampBidx your feedback is about.", { type: "choice", options: FEEDBACK_MODULES.map(([n]) => n) }),
    fd("description", "Detailed description", "Please do not enter passwords or card numbers.", { type: "long", required: true }),
    fd("steps", "Steps to reproduce", "What did you do before it happened?", { type: "long", required: true, categories: ["bug"] }), fd("expected", "Expected behaviour", "", { type: "long", categories: ["bug"] }), fd("actual", "Actual behaviour", "", { type: "long", categories: ["bug"] }),
    fd("frequency", "How often does it happen?", "", { type: "choice", options: ["Every time", "Often", "Sometimes", "Only once"], categories: ["bug", "performance"] }), fd("delay", "How long do you wait?", "", { type: "choice", options: ["Up to 5 seconds", "5 to 15 seconds", "15 to 60 seconds", "More than a minute", "It never finishes"], categories: ["performance"] }),
    fd("benefit", "How would it help you?", "What could you do better or faster with it?", { type: "long", categories: ["feature", "improvement"] }), fd("appreciated", "Who or what do you want to thank?", "", { categories: ["praise"] }),
    fd("rating", "How is your experience with SampBidx?", ""), fd("priority", "Priority", "How much it holds up your work.", { type: "choice", categories: ["feature", "improvement", "bug", "question", "ui", "performance"] }),
    fd("files", "Screenshots and files", ""), fd("recording", "Screen recording", "Shows what happens on your screen. You choose which window is recorded.", { categories: ["bug", "ui", "performance"] }),
  ],
  quick: [
    { key: "perfect", text: "Something is working perfectly", category: "praise", emoji: "🎉", active: true }, { key: "improve", text: "Something needs improvement", category: "improvement", emoji: "🛠️", active: true }, { key: "problem", text: "I found a problem", category: "bug", emoji: "🐞", active: true },
    { key: "idea", text: "I have a new idea", category: "feature", emoji: "💡", active: true }, { key: "help", text: "I need help", category: "question", emoji: "🙋", active: true },
  ],
  statuses: [
    st("SUBMITTED", "Submitted", "Saved and waiting for somebody to look at it.", "#2563eb", "new"), st("ACKNOWLEDGED", "Acknowledged", "Somebody has read it.", "#0891b2", "review"), st("UNDER_REVIEW", "Under Review", "It is being looked into.", "#7c3aed", "review"), st("ASSIGNED", "Assigned", "Somebody is responsible for it.", "#4f46e5", "review"),
    st("IN_PROGRESS", "In Progress", "Work on it has begun.", "#c2410c", "progress"), st("AWAITING_USER", "Awaiting User Response", "The team needs an answer from you.", "#b45309", "waiting"), st("PLANNED", "Planned for Future Release", "It is on the list for a later version.", "#0f766e", "planned"),
    st("RESOLVED", "Resolved", "It was answered or solved.", "#15803d", "resolved"), st("REJECTED", "Rejected", "It will not be done; the reason is in the history.", "#b91c1c", "rejected"), st("CLOSED", "Closed", "Nothing more will happen.", "#475569", "closed"), st("WITHDRAWN", "Withdrawn", "Taken back by the person who sent it.", "#64748b", "withdrawn"),
  ],
  priorities: [{ key: "LOW", name: "Low", tone: "#475569", active: true, critical: false }, { key: "MEDIUM", name: "Medium", tone: "#0369a1", active: true, critical: false }, { key: "HIGH", name: "High", tone: "#c2410c", active: true, critical: false }, { key: "CRITICAL", name: "Critical", tone: "#b91c1c", active: true, critical: true }],
  ratings: { stars: true, emoji: true, words: true, labels: ["Excellent", "Good", "Average", "Poor", "Very Poor"] },
  anonymous: false, technical: true,
  files: { maxMb: 8, maxCount: 5, kinds: ["images", "pdf", "documents", "video"], recordingSeconds: 60 },
  users: { addInfo: true, reply: true, documents: true, withdraw: true, reopen: true, reopenDays: 30 },
  events: {
    submitted: ev("We received your feedback {reference}: {title}", "We received your feedback {reference}", "Thank you for your feedback \"{title}\".\n\nIt is saved under the reference {reference}. Our team will look at it.", true), acknowledged: ev("Your feedback {reference} was read by our team", "Your feedback {reference} was read", "Our team has read your feedback \"{title}\"."),
    assigned: ev("Somebody is now responsible for your feedback {reference}", "Your feedback {reference} was assigned", "Somebody is now responsible for your feedback \"{title}\"."), status: ev("Your feedback {reference} is now: {status}", "Your feedback {reference} is now: {status}", "The status of your feedback \"{title}\" changed to {status}."),
    info: ev("We have a question about your feedback {reference}", "We need more information about {reference}", "We have a question about your feedback \"{title}\":\n\n{message}\n\nPlease open the feedback to answer.", true), reply: ev("New answer to your feedback {reference}", "Answer to your feedback {reference}", "There is an answer to your feedback \"{title}\":\n\n{message}", true),
    resolved: ev("Your feedback {reference} was resolved", "Your feedback {reference} was resolved", "Your feedback \"{title}\" was resolved:\n\n{message}", true), closed: ev("Your feedback {reference} is now: {status}", "Your feedback {reference} is now: {status}", "Your feedback \"{title}\" is now {status}.\n\n{message}"),
    received: ev("New feedback {reference} ({category}): {title}", "New feedback {reference}: {title}", "New feedback arrived.\n\nCategory: {category}\nTitle: {title}"), answered: ev("New message on feedback {reference}", "New message on feedback {reference}", "There is a new message on \"{title}\":\n\n{message}"),
    responsible: ev("Feedback {reference} was assigned to you: {title}", "Feedback {reference} was assigned to you", "You are now responsible for \"{title}\" ({category}).", true),
  },
  shortcut: { label: "Feedback", side: "end" }, retention: { months: 0, filesMonths: 0 }, dashboard: { parts: ["trend", "categories", "satisfaction", "modules", "speed"], company: true }, team: [],
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
/** Stored settings with everything a later version added. Lists count as they are stored; only what the program itself needs is put back. */
export function feedbackConfig(stored: unknown): FeedbackConfig {
  const s = obj(stored), d = DEFAULT_FEEDBACK; const part = <K extends keyof FeedbackConfig>(k: K) => ({ ...(d[k] as object), ...obj(s[k]) }) as FeedbackConfig[K];
  const list = <T extends { key: string }>(k: "categories" | "fields" | "quick" | "statuses" | "priorities" | "team", need: string[] = []): T[] => { const own = Array.isArray(s[k]) ? (s[k] as T[]) : null; if (!own) return d[k] as unknown as T[]; return [...own, ...(d[k] as unknown as T[]).filter((x) => need.includes(x.key) && !own.some((o) => o.key === x.key))]; };
  return {
    texts: part("texts"), categories: list("categories"), fields: list("fields", [...FEEDBACK_BUILTIN]), quick: list("quick"), statuses: list("statuses", d.statuses.map((x) => x.key)), priorities: list("priorities"), team: list("team"),
    ratings: part("ratings"), files: part("files"), users: part("users"), shortcut: part("shortcut"), retention: part("retention"), dashboard: part("dashboard"),
    anonymous: typeof s.anonymous === "boolean" ? s.anonymous : d.anonymous, technical: typeof s.technical === "boolean" ? s.technical : d.technical,
    events: Object.fromEntries(FEEDBACK_EVENT_KEYS.map((k) => [k, { ...d.events[k], ...obj(obj(s.events)[k]) }])) as unknown as FeedbackConfig["events"],
  };
}

/** What keeps settings from being saved. Empty: they are fine. */
export function feedbackProblems(x: FeedbackConfig): { path: string; message: string }[] {
  const out: { path: string; message: string }[] = []; const bad = (path: string, message: string) => out.push({ path, message });
  const twice = (path: string, l: { key: string }[]) => { if (new Set(l.map((i) => i.key)).size !== l.length) bad(path, "Two entries have the same key"); };
  for (const k of ["categories", "fields", "quick", "statuses", "priorities", "team"] as const) twice(k, x[k]);
  if (!x.categories.some((i) => i.active)) bad("categories", "At least one category must be on");
  if (!x.priorities.some((i) => i.active)) bad("priorities", "At least one priority must be on");
  for (const k of FEEDBACK_BUILTIN) if (!x.fields.some((i) => i.key === k)) bad("fields", `The field ${k} cannot be deleted. Switch it off instead`);
  const text = x.fields.find((i) => i.key === "description"); if (text && (!text.active || !text.required || text.categories.length)) bad("fields", "The description is always needed");
  for (const i of x.fields) if (!isBuiltinField(i.key) && i.type === "choice" && i.options.length < 2) bad("fields", `${i.label}: enter at least two choices`);
  for (const k of FEEDBACK_FIXED_STATUS) if (!x.statuses.find((i) => i.key === k)?.active) bad("statuses", `${DEFAULT_FEEDBACK.statuses.find((i) => i.key === k)!.name} is needed by the workflow and stays on`);
  for (const i of x.statuses) { const own = DEFAULT_FEEDBACK.statuses.find((d) => d.key === i.key); if (own && own.stage !== i.stage) bad("statuses", `${i.name}: the stage of a built-in status stays as it is`); if (!own && i.stage === "withdrawn") bad("statuses", `${i.name}: only the user can withdraw`); }
  const cats = new Set(x.categories.map((i) => i.key)); for (const q of x.quick) if (!cats.has(q.category)) bad("quick", `${q.text}: choose a category`);
  for (const k of FEEDBACK_EVENT_KEYS) for (const v of [x.events[k].text, x.events[k].subject, x.events[k].body]) for (const m of v.matchAll(/\{(\w+)\}/g)) if (!(FEEDBACK_VARIABLES as readonly string[]).includes(m[1])) bad(`events.${k}`, `${FEEDBACK_EVENTS[k].label}: {${m[1]}} is not known`);
  return out;
}

/** The fields of the form for one category, in their order. */
export const fieldsOfCategory = (x: Pick<FeedbackConfig, "fields">, category: string) => x.fields.filter((f) => f.active && (!f.categories.length || f.categories.includes(category)));
export const statusOf = (x: Pick<FeedbackConfig, "statuses">, key: string): FeedbackStatus => x.statuses.find((s) => s.key === key) ?? { key, name: key, text: "", tone: "#475569", stage: "review", active: false };
export const isDone = (x: Pick<FeedbackConfig, "statuses">, key: string) => FEEDBACK_DONE.includes(statusOf(x, key).stage);
export const statusKeys = (x: Pick<FeedbackConfig, "statuses">, stages: readonly FeedbackStage[]) => x.statuses.filter((s) => stages.includes(s.stage)).map((s) => s.key);

/** Checks one answer. Returns the value to store (null: nothing given), or what is wrong. */
export function checkAnswer(f: Pick<FeedbackField, "type" | "options" | "required">, raw: unknown): { value: string | number | boolean | null } | { problem: string } {
  const s = typeof raw === "string" ? raw.trim() : raw;
  if (s === undefined || s === null || s === "") return f.required ? { problem: "Please fill this in" } : { value: null };
  if (f.type === "yesno") return typeof s === "boolean" ? { value: s } : { problem: "Choose yes or no" };
  if (f.type === "number") { const n = Number(s); return Number.isFinite(n) && Math.abs(n) < 1e12 ? { value: n } : { problem: "Enter a number" }; }
  if (typeof s !== "string") return { problem: "Enter a text" };
  if (f.type === "date") return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(+new Date(s)) ? { value: s } : { problem: "Choose a date" };
  if (f.type === "choice") return f.options.includes(s) ? { value: s } : { problem: "Choose one of the list" };
  const max = f.type === "long" ? 5000 : 300; return s.length > max ? { problem: `At most ${max} characters` } : { value: s };
}
/** Fills the words in braces. */
export const fillFeedback = (text: string, v: Partial<Record<(typeof FEEDBACK_VARIABLES)[number], string>>) => text.replace(/\{(\w+)\}/g, (all, k: string) => ((FEEDBACK_VARIABLES as readonly string[]).includes(k) ? v[k as "title"] ?? "" : all));

// ---------------------------------------------------------------- figures
export const isNegative = (kind: string, rating: number | null) => kind === "bug" || kind === "performance" || (rating !== null && rating <= 2);
export const isPositive = (kind: string, rating: number | null) => (kind === "praise" && (rating === null || rating >= 3)) || (rating !== null && rating >= 4);
const STOP = new Set("the and for with that this from have has was are but not you your can cannot could would should when what which there here into about very some more also than then they them their will just only does did our out all any its sampbidx please like need want".split(" "));
/** The words of a text that say what it is about, for finding similar submissions. */
export function feedbackWords(text: string): Set<string> {
  return new Set(text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.replace(/(ing|ed|es|s)$/, "")).filter((w) => w.length > 2));
}
/** How much two texts have in common, from 0 to 1. */
export function similarity(a: Set<string>, b: Set<string>): number { if (!a.size || !b.size) return 0; let n = 0; for (const w of a) if (b.has(w)) n++; return n / Math.min(a.size, b.size) * Math.min(1, n / 2); }

/** Takes out what looks like a password, an access token, a private key or a card number. Such things never belong into feedback. */
export function withoutSecrets(text: string): string {
  const gone = "[removed]";
  return text
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, gone)
    .replace(/\beyJ[\w-]{8,}\.[\w-]{8,}(\.[\w-]*)?/g, gone).replace(/\b(bearer)\s+[\w.~+/=-]{12,}/gi, `$1 ${gone}`)
    .replace(/\b(sk|pk|ghp|gho|xox[abp]|AKIA)[-_]?[A-Za-z0-9_-]{16,}\b/g, gone)
    .replace(/\b(password|passwort|passcode|pwd|api[ _-]?key|secret|token|otp)(\s*(?:[:=]|\bis\b)\s*)(["']?)(?=[^\s"']*[\d!@#$%^&*_+=])[^\s"']{6,}\3/gi, `$1$2${gone}`)
    .replace(/\b\d(?:[ -]?\d){12,18}\b/g, (m) => { const d = m.replace(/\D/g, ""); let s = 0; for (let i = 0; i < d.length; i++) { let n = +d[d.length - 1 - i]; if (i % 2) { n *= 2; if (n > 9) n -= 9; } s += n; } return s % 10 === 0 && /[1-9]/.test(d) ? gone : m; });
}
