/**
 * The welcome experience: what the Console Admin can set, what one person gets of it, and which words come next.
 * Pure functions. The API works out the welcome of a person with `welcomeFor`, so nobody receives a step, a message or a
 * module they have no access to; the browser only plays what it is given.
 */
export const WELCOME_LEVELS = ["console", "super", "admin", "member"] as const;
export type WelcomeLevel = (typeof WELCOME_LEVELS)[number];
export const DAY_PARTS = ["morning", "afternoon", "evening", "night"] as const;
export type DayPart = (typeof DAY_PARTS)[number];
export const WELCOME_TRANSITIONS = ["cinematic", "fade", "zoom", "slide"] as const;
export type WelcomeTransition = (typeof WELCOME_TRANSITIONS)[number];
export const WELCOME_MODES = ["full", "short", "off"] as const;
export type WelcomeMode = (typeof WELCOME_MODES)[number];

/** Raised when the welcome gets a new design. Settings saved before take over the new standard values where the Console had kept the old ones. */
export const WELCOME_DESIGN = 2;

/** Parts of the animation that can be switched one by one. */
export const WELCOME_ELEMENTS = {
  film: { name: "Opening film", hint: "Loose requests move through a beam of light and find their place." },
  reveal: { name: "Light on the logo", hint: "The logo appears as the light passes over it." },
  story: { name: "Steps of a bid", hint: "The steps from request to result, as large words over the film. Makes the welcome longer." },
  photo: { name: "Photo or initials", hint: "The picture from the person's own profile." },
  role: { name: "Role and organisation", hint: "Above the greeting." },
  date: { name: "Date and time", hint: "In the person's own time zone." },
} as const;
export type WelcomeElement = keyof typeof WELCOME_ELEMENTS;

export interface StageDef { key: string; title: string; text: string; /** One of these features opens the step. Empty: always */ needs: string[]; console?: boolean }
/** The steps of the story. A step is only told to people who have the feature behind it. */
export const WELCOME_STAGES: StageDef[] = [
  { key: "rfq", title: "A request arrives", text: "Every RFQ lands in one place.", needs: ["rfqs"] },
  { key: "bids", title: "It becomes a bid", text: "Assigned, dated and in view.", needs: ["bids"] },
  { key: "partners", title: "Clients and vendors join", text: "The right people beside every bid.", needs: ["clients", "vendors"] },
  { key: "quotation", title: "The quotation takes shape", text: "Priced, designed and ready to read.", needs: ["pdf_documents"] },
  { key: "approval", title: "Reviewed and approved", text: "The right person signs it off.", needs: ["approvals"] },
  { key: "followup", title: "Sent and followed up", text: "No quotation is left without an answer.", needs: ["submissions", "follow_up_tasks", "follow_ups"] },
  { key: "analytics", title: "Results you can see", text: "Deadlines, progress and performance.", needs: ["bi", "bid_dashboard", "team_performance"] },
  { key: "c_clients", title: "Every organisation", text: "Clients and their people in one place.", needs: [], console: true },
  { key: "c_plans", title: "Plans and features", text: "Decide what each organisation can use.", needs: [], console: true },
  { key: "c_access", title: "Access and security", text: "Who may do what, checked every time.", needs: [], console: true },
  { key: "c_health", title: "The platform at work", text: "Activity, storage and backups.", needs: [], console: true },
];
const STAGE = new Map(WELCOME_STAGES.map((s) => [s.key, s]));
export const stagesOfLevel = (l: WelcomeLevel) => WELCOME_STAGES.filter((s) => !!s.console === (l === "console"));

export interface WelcomeMessage { id: string; text: string; part: DayPart | "any"; level: WelcomeLevel | "any"; /** Key of a step: only shown to people who have it */ about: string | null; on: boolean }
export interface WelcomeSettings {
  design: number;
  enabled: boolean; seconds: number; transition: WelcomeTransition;
  /** How it plays for people who have not chosen themselves */
  start: WelcomeMode; allowOwn: boolean;
  /** Plays again when the application is opened after a break of this many hours; 0 only after signing in */
  pauseHours: number; order: "mixed" | "turn";
  elements: Record<WelcomeElement, boolean>;
  tagline: string;
  stages: Record<string, { on: boolean; title: string; text: string }>;
  workspaces: Record<WelcomeLevel, { on: boolean; lead: string; without: string[] }>;
  headlines: Record<DayPart, string[]>;
  messages: WelcomeMessage[];
  media: { logoLight: string | null; logoDark: string | null; background: string | null };
}

const m = (id: string, text: string, level: WelcomeMessage["level"] = "any", part: WelcomeMessage["part"] = "any", about: string | null = null): WelcomeMessage => ({ id, text, part, level, about, on: true });
export const DEFAULT_WELCOME: WelcomeSettings = {
  design: WELCOME_DESIGN, enabled: true, seconds: 5, transition: "cinematic", start: "full", allowOwn: true, pauseHours: 8, order: "mixed",
  elements: Object.fromEntries(Object.keys(WELCOME_ELEMENTS).map((k) => [k, k !== "story"])) as Record<WelcomeElement, boolean>,
  tagline: "Welcome to a smarter way of working.",
  stages: Object.fromEntries(WELCOME_STAGES.map((s) => [s.key, { on: true, title: s.title, text: s.text }])),
  workspaces: {
    console: { on: true, lead: "The platform, under your control", without: [] },
    super: { on: true, lead: "Your whole bidding business in one view", without: [] },
    admin: { on: true, lead: "One team, every bid, every deadline", without: [] },
    member: { on: true, lead: "From request to result, step by step", without: [] },
  },
  headlines: {
    morning: ["Welcome back, {name}!", "Good morning, {name}!"],
    afternoon: ["Welcome back, {name}!", "Good afternoon, {name}!"],
    evening: ["Welcome back, {name}!", "Good evening, {name}!"],
    night: ["Welcome back, {name}!"],
  },
  messages: [
    m("big_win", "Your opportunities. Your strategy. Your next big win."),
    m("opportunities", "Ready to turn opportunities into successful bids?", "any", "any", "bids"),
    m("next", "Your next opportunity starts here.", "any", "any", "bids"), m("count", "Your workspace is ready. Let's make every bid count.", "any", "any", "bids"), m("strategy", "Every opportunity deserves the right strategy.", "any", "any", "bids"),
    m("fresh", "A clear start makes a strong day.", "any", "morning"), m("halfway", "Half the day is still yours.", "any", "afternoon"), m("close", "A good hour to close what is still open.", "any", "evening"), m("late", "Working late? Everything is where you left it.", "any", "night"),
    m("s_control", "Your organisation, your people and your bids, all in view.", "super"), m("s_direction", "Set the direction. Your teams will follow it.", "super"), m("s_numbers", "Clear numbers make confident decisions.", "super", "any", "analytics"),
    m("a_team", "Your team is ready. Give every bid the right owner.", "admin", "any", "bids"), m("a_review", "A careful review wins trust before the price does.", "admin", "any", "approval"), m("a_deadline", "Keep every deadline in sight.", "admin"),
    m("m_steps", "One bid at a time, done well.", "member", "any", "bids"), m("m_follow", "A friendly follow-up often decides a bid.", "member", "any", "followup"), m("m_request", "Every request is a chance to show what you can do.", "member", "any", "rfq"),
    m("c_ready", "The platform is ready for you.", "console"), m("c_clients", "Every organisation counts on a platform that just works.", "console"),
  ],
  media: { logoLight: null, logoDark: null, background: null },
};
export const WELCOME_LIMITS = { headline: 60, message: 140, tagline: 90, lead: 70, stageTitle: 40, stageText: 80, messages: 60, headlines: 6, seconds: [3, 10] as const, pauses: [0, 1, 4, 8, 12, 24] };

const UUID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;
const line = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const oneOf = <T,>(v: unknown, all: readonly T[], other: T) => (all.includes(v as T) ? (v as T) : other);
const flag = (v: unknown, other: boolean) => (typeof v === "boolean" ? v : other);

/** What the first design used as standard. Where it still stands unchanged, the new standard takes its place; own words of the Console stay. */
const FIRST = { seconds: 8, tagline: "Every industry. Every bid. One intelligent platform.", hello: { morning: "Good morning, {name}!", afternoon: "Good afternoon, {name}!", evening: "Good evening, {name}!", night: "" } as Record<DayPart, string> };
function renew(r: Record<string, unknown>): Record<string, unknown> {
  if (!Object.keys(r).length || Number(r.design) >= WELCOME_DESIGN) return r;
  const hl = obj(r.headlines), d = DEFAULT_WELCOME, old = (p: DayPart) => JSON.stringify(hl[p]) === JSON.stringify(FIRST.hello[p] ? [FIRST.hello[p], "Welcome back, {name}!"] : d.headlines[p]);
  const list = Array.isArray(r.messages) ? (r.messages as { id?: unknown }[]) : null, untouched = list?.some((x) => x?.id === "opportunities") && !list.some((x) => x?.id === "big_win");
  return { ...r, elements: { ...obj(r.elements), story: false }, ...(Number(r.seconds) === FIRST.seconds ? { seconds: d.seconds } : {}), ...(r.tagline === FIRST.tagline ? { tagline: d.tagline } : {}), headlines: Object.fromEntries(DAY_PARTS.map((p) => [p, old(p) ? d.headlines[p] : hl[p]])), ...(untouched ? { messages: [d.messages[0], ...list!] } : {}) };
}

/** Turns whatever was stored or sent into complete settings. What is missing comes from the defaults; an empty list of messages stays empty. */
export function cleanWelcome(raw: unknown): WelcomeSettings {
  const r = renew(obj(raw)), d = DEFAULT_WELCOME, L = WELCOME_LIMITS;
  const el = obj(r.elements), st = obj(r.stages), ws = obj(r.workspaces), hl = obj(r.headlines), md = obj(r.media);
  const seconds = Number(r.seconds), ids = new Set<string>();
  const file = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : null);
  return {
    design: WELCOME_DESIGN,
    enabled: flag(r.enabled, d.enabled), transition: oneOf(r.transition, WELCOME_TRANSITIONS, d.transition), start: oneOf(r.start, WELCOME_MODES, d.start), allowOwn: flag(r.allowOwn, d.allowOwn),
    seconds: r.seconds != null && Number.isFinite(seconds) ? Math.min(L.seconds[1], Math.max(L.seconds[0], Math.round(seconds * 2) / 2)) : d.seconds,
    pauseHours: oneOf(r.pauseHours, L.pauses, d.pauseHours), order: oneOf(r.order, ["mixed", "turn"] as const, d.order),
    elements: Object.fromEntries((Object.keys(WELCOME_ELEMENTS) as WelcomeElement[]).map((k) => [k, flag(el[k], d.elements[k])])) as Record<WelcomeElement, boolean>,
    tagline: r.tagline === undefined ? d.tagline : line(r.tagline, L.tagline),
    stages: Object.fromEntries(WELCOME_STAGES.map((s) => { const x = obj(st[s.key]); return [s.key, { on: flag(x.on, true), title: line(x.title, L.stageTitle) || s.title, text: x.text === undefined ? s.text : line(x.text, L.stageText) }]; })),
    workspaces: Object.fromEntries(WELCOME_LEVELS.map((l) => { const x = obj(ws[l]); return [l, { on: flag(x.on, true), lead: x.lead === undefined ? d.workspaces[l].lead : line(x.lead, L.lead), without: Array.isArray(x.without) ? stagesOfLevel(l).map((s) => s.key).filter((k) => (x.without as unknown[]).includes(k)) : [] }]; })) as WelcomeSettings["workspaces"],
    headlines: Object.fromEntries(DAY_PARTS.map((p) => { const list = Array.isArray(hl[p]) ? (hl[p] as unknown[]).map((x) => line(x, L.headline)).filter(Boolean).slice(0, L.headlines) : []; return [p, list.length ? [...new Set(list)] : d.headlines[p]]; })) as Record<DayPart, string[]>,
    messages: !Array.isArray(r.messages) ? d.messages : r.messages.slice(0, L.messages).flatMap((x, i) => {
      const v = obj(x), text = line(v.text, L.message); if (!text) return [];
      let id = typeof v.id === "string" && /^[\w-]{1,40}$/.test(v.id) ? v.id : `m${i + 1}`; while (ids.has(id)) id = `${id.slice(0, 36)}_${i}`; ids.add(id);
      return [{ id, text, part: oneOf(v.part, ["any", ...DAY_PARTS] as const, "any"), level: oneOf(v.level, ["any", ...WELCOME_LEVELS] as const, "any"), about: typeof v.about === "string" && STAGE.has(v.about) ? v.about : null, on: flag(v.on, true) }];
    }),
    media: { logoLight: file(md.logoLight), logoDark: file(md.logoDark), background: file(md.background) },
  };
}

/** The earlier welcome greeting had one text per role. Texts the Console had written itself are kept. */
const OLD_TEXTS: Record<string, string> = { console: "Welcome to SampBidX Console Control. The platform is ready.", super: "Welcome back. Your organisation, people and bidding operations are ready.", admin: "Welcome back. Your teams and bidding operations are ready.", member: "Welcome back. Let's make today productive!" };
export function welcomeFromGreeting(raw: unknown): WelcomeSettings {
  const g = obj(raw), t = obj(g.messages);
  const own = WELCOME_LEVELS.flatMap((l) => { const text = line(t[l], WELCOME_LIMITS.message); return text && text !== OLD_TEXTS[l] ? [m(`own_${l}`, text, l)] : []; });
  return cleanWelcome({ enabled: g.enabled !== false, messages: [...own, ...DEFAULT_WELCOME.messages] });
}

export interface WelcomePlan {
  on: boolean; mode: WelcomeMode; seconds: number; transition: WelcomeTransition; pauseHours: number; order: WelcomeSettings["order"]; elements: Record<WelcomeElement, boolean>;
  tagline: string; lead: string; stages: { key: string; title: string; text: string }[]; headlines: Record<DayPart, string[]>; messages: { id: string; text: string; part: DayPart | "any"; own: boolean }[];
  media: WelcomeSettings["media"]; /** What the person chose; null follows the Console */ choice: WelcomeMode | null; mayChoose: boolean;
}
export interface WelcomeAsk { level: WelcomeLevel; /** Whether the person can use a feature */ can: (feature: string) => boolean; choice?: WelcomeMode | null; /** Feature and look allow it */ allowed?: boolean; mayChoose?: boolean }

/** The welcome of one person. Steps and messages of modules the person cannot use are left out here, before anything is sent. */
export function welcomeFor(s: WelcomeSettings, a: WelcomeAsk): WelcomePlan {
  const ws = s.workspaces[a.level], seen = (key: string) => { const st = STAGE.get(key); return !!st && !!st.console === (a.level === "console") && (!st.needs.length || st.needs.some(a.can)); };
  const mayChoose = s.allowOwn && a.mayChoose !== false, choice = mayChoose ? a.choice ?? null : null, mode = choice ?? s.start;
  const partner = (title: string) => (title !== "Clients and vendors join" ? title : !a.can("vendors") ? "The client joins" : !a.can("clients") ? "Vendors join" : title);
  return {
    on: s.enabled && ws.on && a.allowed !== false && mode !== "off", mode, seconds: s.seconds, transition: s.transition, pauseHours: s.pauseHours, order: s.order, elements: s.elements, tagline: s.tagline, lead: ws.lead,
    stages: s.elements.story ? stagesOfLevel(a.level).filter((x) => s.stages[x.key].on && !ws.without.includes(x.key) && seen(x.key)).map((x) => ({ key: x.key, title: x.key === "partners" ? partner(s.stages[x.key].title) : s.stages[x.key].title, text: s.stages[x.key].text })) : [],
    headlines: s.headlines, messages: s.messages.filter((x) => x.on && (x.level === "any" || x.level === a.level) && (!x.about || seen(x.about))).map((x) => ({ id: x.id, text: x.text, part: x.part, own: x.level !== "any" })),
    media: s.media, choice, mayChoose,
  };
}

/** Morning 5 to 11, afternoon 12 to 16, evening 17 to 21, otherwise night. */
export const dayPart = (hour: number): DayPart => (hour >= 5 && hour < 12 ? "morning" : hour >= 12 && hour < 17 ? "afternoon" : hour >= 17 && hour < 22 ? "evening" : "night");

/** Puts the first name in. Without a usable name the place disappears together with its comma: "Good morning, {name}!" becomes "Good morning!". */
export function nameParts(text: string, name: string | null): { before: string; name: string; after: string } {
  const i = text.indexOf("{name}"); if (i < 0) return { before: text, name: "", after: "" };
  const before = text.slice(0, i), after = text.slice(i + 6).replaceAll("{name}", name ?? "");
  return name ? { before, name, after } : { before: before.replace(/[\s,]+$/, "") + (before.trim() ? after : after.replace(/^[\s,]+/, "")), name: "", after: "" };
}

/**
 * The words of this time. Texts for the hour and for the role come up more often than general ones, and nothing comes back
 * before the others had their turn (`recent`, newest first). With "turn" the messages follow the order of the Console.
 */
export function pickWelcome(p: Pick<WelcomePlan, "headlines" | "messages" | "order">, hour: number, recent: string[] = [], random: () => number = Math.random): { headline: string; message: string; recent: string[] } {
  const part = dayPart(hour), pool = p.messages.filter((x) => x.part === "any" || x.part === part);
  let chosen = pool[0];
  if (pool.length > 1 && p.order === "turn") { const last = pool.findIndex((x) => x.id === recent.find((r) => pool.some((q) => q.id === r))); chosen = pool[(last + 1) % pool.length]; }
  else if (pool.length > 1) {
    const rest = pool.filter((x) => !recent.slice(0, Math.min(pool.length - 1, 6)).includes(x.id)), from = rest.length ? rest : pool, weight = (x: (typeof pool)[number]) => 1 + (x.own ? 1 : 0) + (x.part !== "any" ? 1 : 0);
    let at = random() * from.reduce((n, x) => n + weight(x), 0); chosen = from.find((x) => (at -= weight(x)) < 0) ?? from[from.length - 1];
  }
  const heads = p.headlines[part], fresh = heads.filter((h) => `h:${h}` !== recent.find((r) => r.startsWith("h:"))), list = fresh.length ? fresh : heads;
  // The first headline of a time of day is the main one and comes up more often.
  const headline = list[Math.min(list.length - 1, Math.floor(random() ** 1.6 * list.length))] ?? "Welcome back, {name}!";
  return { headline, message: chosen?.text ?? "", recent: [...(chosen ? [chosen.id] : []), `h:${headline}`, ...recent].slice(0, 14) };
}

/** A step that stands for less than this many seconds shows its title only: a second line could not be read. */
export const WELCOME_READ = 0.75;

/** Seconds of each act. The short one has no steps and never lasts longer than three and a half seconds. */
export function welcomeTiming(p: Pick<WelcomePlan, "seconds" | "mode">, steps: number, short = p.mode === "short"): { logo: number; step: number; greet: number; total: number } {
  if (short || !steps) { const total = short ? Math.min(3.5, p.seconds) : p.seconds; return { logo: total * (short ? 0.3 : 0.44), step: 0, greet: total * (short ? 0.7 : 0.56), total }; }
  const logo = p.seconds * 0.24, greet = Math.max(1.4, p.seconds * 0.34);
  return { logo, step: (p.seconds - logo - greet) / steps, greet, total: p.seconds };
}
