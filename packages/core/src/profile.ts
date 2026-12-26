/** The personal profile: what it holds, who may see which part of it, how complete it is and how it looks. */

export const SHARE = ["ME", "TEAM", "ORG"] as const;
/** ME: only the person. TEAM: their team and the administrators who look after it. ORG: everyone in the organisation. */
export type Share = (typeof SHARE)[number];
/** How the person looking at a profile stands to its owner. */
export type Viewer = "SELF" | "TEAM" | "ORG";
export const maySee = (v: Viewer, s: Share) => v === "SELF" || s === "ORG" || (s === "TEAM" && v === "TEAM");

/** Personal details. All of them are private until the person shares them. */
export const PRIVATE_FIELDS = ["email", "phone", "altPhone", "dob", "age", "gender", "country", "state", "city", "location", "employeeCode"] as const;
export type PrivateField = (typeof PRIVATE_FIELDS)[number];
export const FIELD_LABEL: Record<PrivateField | "lastActive", string> = { email: "Email address", phone: "Phone number", altPhone: "Alternate contact number", dob: "Date of birth", age: "Age", gender: "Gender", country: "Country", state: "State", city: "City", location: "Current location", employeeCode: "Employee ID", lastActive: "Last active time" };

export const PROFILE_SECTIONS = ["about", "skills", "experience", "responsibilities", "achievements", "education", "certifications", "training", "languages", "interests", "personal"] as const;
export type ProfileSection = (typeof PROFILE_SECTIONS)[number];
export const SECTION_LABEL: Record<ProfileSection, string> = { about: "About me", skills: "My Skills & Abilities", experience: "Work experience", responsibilities: "Current responsibilities", achievements: "Achievements", education: "Education", certifications: "Certifications", training: "Training", languages: "Languages", interests: "Interests & hobbies", personal: "Personal information" };
export const LIST_SECTIONS = ["experience", "responsibilities", "achievements", "education", "certifications", "training", "languages", "interests"] as const;
export type ListSection = (typeof LIST_SECTIONS)[number];

/** Rich text parts of About me with their length limits (visible characters). */
export const ABOUT_PARTS = [
  { key: "intro", label: "Professional introduction", max: 600, hint: "Two or three sentences a new colleague should read first." },
  { key: "bio", label: "Personal bio", max: 2000, hint: "Who you are, in your own words." },
  { key: "background", label: "Professional background", max: 2000, hint: "Where you come from professionally." },
  { key: "areas", label: "Areas of interest", max: 1000, hint: "Topics and markets you like to work on." },
  { key: "objectives", label: "Career objectives", max: 1000, hint: "What you want to learn or reach next." },
  { key: "more", label: "Additional information", max: 1000, hint: "Anything else colleagues should know." },
] as const;
export type AboutPart = (typeof ABOUT_PARTS)[number]["key"];

export const SKILL_LEVELS = ["Beginner", "Basic", "Intermediate", "Advanced", "Expert"] as const;
export const SKILL_CATEGORIES = ["Research", "Business", "Technology", "Communication", "Other"] as const;
export type SkillCategory = (typeof SKILL_CATEGORIES)[number];
export const SKILL_LIBRARY: { name: string; category: SkillCategory }[] = [
  ...["Market Research", "Questionnaire Design", "Survey Programming", "Data Analysis", "Qualitative Research", "Quantitative Research", "Sampling", "Fieldwork Management", "Moderation", "Report Writing", "Statistics", "Panel Management", "Feasibility Analysis"].map((name) => ({ name, category: "Research" as const })),
  ...["Vendor Management", "Business Development", "Project Management", "Client Coordination", "Bid Management", "Pricing & Costing", "Negotiation", "Procurement", "Sales", "Contract Management", "Budgeting", "Team Leadership"].map((name) => ({ name, category: "Business" as const })),
  ...["Technical Skills", "Microsoft Excel", "Power BI", "SPSS", "SQL", "Python", "Automation", "Quality Assurance"].map((name) => ({ name, category: "Technology" as const })),
  ...["Communication", "Presentation", "Business Writing", "Translation", "Training & Coaching", "Problem Solving", "Time Management"].map((name) => ({ name, category: "Communication" as const })),
];
export const LANGUAGE_LEVELS = ["Basic", "Conversational", "Fluent", "Native"] as const;
export const GENDERS = ["Woman", "Man", "Non-binary", "Prefer to self-describe", "Prefer not to say"] as const;

export const PROFILE_LAYOUTS = [{ key: "classic", name: "Classic", text: "Details beside your story" }, { key: "spotlight", name: "Spotlight", text: "Centred, with a large picture" }, { key: "timeline", name: "Timeline", text: "One calm column" }] as const;
export const PROFILE_THEMES = [
  { key: "violet", name: "Violet", a: "#6d4aff", b: "#d6409f" }, { key: "ocean", name: "Ocean", a: "#0369a1", b: "#0891b2" }, { key: "forest", name: "Forest", a: "#15803d", b: "#0f766e" }, { key: "sunset", name: "Sunset", a: "#c2410c", b: "#be123c" },
  { key: "royal", name: "Royal", a: "#1d4ed8", b: "#6d28d9" }, { key: "rose", name: "Rose", a: "#be185d", b: "#9d174d" }, { key: "gold", name: "Gold", a: "#a16207", b: "#b45309" }, { key: "graphite", name: "Graphite", a: "#334155", b: "#475569" },
] as const;
export const PROFILE_CARDS = [{ key: "soft", name: "Soft" }, { key: "outline", name: "Outline" }, { key: "tinted", name: "Tinted" }] as const;
export const PROFILE_BANNERS = [{ key: "aurora", name: "Aurora" }, { key: "waves", name: "Waves" }, { key: "mesh", name: "Mesh" }, { key: "peaks", name: "Peaks" }, { key: "orbits", name: "Orbits" }, { key: "grid", name: "Grid" }, { key: "confetti", name: "Confetti" }, { key: "plain", name: "Plain" }] as const;

export interface ProfileFile { id: string; name: string }
export interface Skill { id: string; name: string; category: SkillCategory; level: number; years: number | null; note: string; top: boolean; file: ProfileFile | null }
/** One entry of a list section. `from` and `to` are YYYY-MM. */
export interface ProfileEntry { id: string; title: string; org: string; from: string; to: string; current: boolean; note: string; level: string; file: ProfileFile | null }
export interface ProfileLook { layout: string; theme: string; card: string; banner: string }
export interface ProfileData {
  displayName: string; headline: string;
  dob: string; gender: string; genderText: string; altPhone: string; country: string; state: string; city: string; location: string;
  about: Record<AboutPart, string>;
  skills: Skill[]; lists: Record<ListSection, ProfileEntry[]>;
  look: ProfileLook; sections: { order: ProfileSection[]; hidden: ProfileSection[] };
  visibility: Record<PrivateField | "lastActive" | Exclude<ProfileSection, "personal">, Share>;
}
/** Kept encrypted in the database. */
export const SEALED_FIELDS = ["dob", "gender", "genderText", "altPhone", "country", "state", "city", "location"] as const;

const VISIBILITY_KEYS = [...PRIVATE_FIELDS, "lastActive", ...PROFILE_SECTIONS.filter((s) => s !== "personal")] as (keyof ProfileData["visibility"])[];
export const defaultVisibility = (k: string): Share => ((PRIVATE_FIELDS as readonly string[]).includes(k) ? "ME" : "ORG");

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const lines = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r/g, "").trim().slice(0, max) : "");
const oneOf = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
const month = (v: unknown) => (typeof v === "string" && /^(19|20)\d{2}-(0[1-9]|1[0-2])$/.test(v) ? v : "");
const file = (v: unknown): ProfileFile | null => { const f = obj(v); return typeof f.id === "string" && /^[\w-]{1,64}$/.test(f.id) ? { id: f.id, name: text(f.name, 200) } : null; };
const ident = (v: unknown, i: number, used: Set<string>) => { let id = typeof v === "string" && /^[\w-]{1,40}$/.test(v) ? v : `e${i}`; while (used.has(id)) id += "x"; used.add(id); return id; };

/** Brings anything into the shape of a profile: unknown keys go, texts are cut, choices fall back to their default. Rich text is cleaned by the caller. */
export function sanitizeProfile(raw: unknown, cleanHtml: (html: string) => string = (h) => h): ProfileData {
  const r = obj(raw), about = obj(r.about), lists = obj(r.lists), look = obj(r.look), sec = obj(r.sections), vis = obj(r.visibility);
  const skillIds = new Set<string>(), names = new Set<string>();
  const order = [...new Set(arr(sec.order).filter((x): x is ProfileSection => (PROFILE_SECTIONS as readonly unknown[]).includes(x)))];
  return {
    displayName: text(r.displayName, 60), headline: text(r.headline, 140),
    dob: typeof r.dob === "string" && dobProblem(r.dob) === null ? r.dob : "", gender: oneOf(r.gender, ["", ...GENDERS], ""), genderText: r.gender === "Prefer to self-describe" ? text(r.genderText, 60) : "",
    altPhone: text(r.altPhone, 40), country: /^[A-Z]{2}$/.test(String(r.country ?? "")) ? String(r.country) : "", state: text(r.state, 80), city: text(r.city, 80), location: text(r.location, 120),
    about: Object.fromEntries(ABOUT_PARTS.map((p) => [p.key, typeof about[p.key] === "string" ? cleanHtml((about[p.key] as string).slice(0, 40_000)) : ""])) as ProfileData["about"],
    skills: arr(r.skills).map(obj).flatMap((s, i) => {
      const name = text(s.name, 60); if (!name || names.has(name.toLowerCase())) return []; names.add(name.toLowerCase());
      const level = Math.round(Number(s.level)), years = s.years === null || s.years === "" || s.years === undefined ? null : Number(s.years);
      return [{ id: ident(s.id, i, skillIds), name, category: oneOf(s.category, SKILL_CATEGORIES, "Other"), level: level >= 1 && level <= 5 ? level : 3, years: years !== null && years >= 0 && years <= 70 ? Math.round(years * 2) / 2 : null, note: lines(s.note, 400), top: s.top === true, file: file(s.file) }];
    }).slice(0, 60),
    lists: Object.fromEntries(LIST_SECTIONS.map((k) => {
      const ids = new Set<string>();
      return [k, arr(lists[k]).map(obj).flatMap((e, i) => {
        const title = text(e.title, 160); if (!title) return [];
        const from = month(e.from), current = e.current === true, to = current ? "" : month(e.to);
        return [{ id: ident(e.id, i, ids), title, org: text(e.org, 160), from, to: from && to && to < from ? "" : to, current, note: lines(e.note, 1200), level: k === "languages" ? oneOf(e.level, LANGUAGE_LEVELS, "Conversational") : "", file: file(e.file) }];
      }).slice(0, 40)];
    })) as unknown as ProfileData["lists"],
    look: { layout: oneOf(look.layout, PROFILE_LAYOUTS.map((x) => x.key), "classic"), theme: oneOf(look.theme, PROFILE_THEMES.map((x) => x.key), "violet"), card: oneOf(look.card, PROFILE_CARDS.map((x) => x.key), "soft"), banner: oneOf(look.banner, PROFILE_BANNERS.map((x) => x.key), "aurora") },
    sections: { order: [...order, ...PROFILE_SECTIONS.filter((s) => !order.includes(s))], hidden: PROFILE_SECTIONS.filter((s) => arr(sec.hidden).includes(s)) },
    visibility: Object.fromEntries(VISIBILITY_KEYS.map((k) => [k, oneOf(vis[k], SHARE, defaultVisibility(k))])) as ProfileData["visibility"],
  };
}

/** Why a date of birth cannot be right, or null. An empty one is fine. */
export function dobProblem(dob: string, today = new Date()): string | null {
  if (!dob) return null;
  const d = new Date(`${dob}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== dob) return "Enter a real date";
  if (d > today) return "The date of birth is in the future";
  const age = ageOn(dob, today) as number;
  return age < 14 ? "The date of birth gives an age below 14" : age > 110 ? "The date of birth gives an age above 110" : null;
}

/** Full years. Someone born on 29 February turns a year older on 1 March in other years. */
export function ageOn(dob: string | null | undefined, today = new Date()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob ?? ""); if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const had = today.getUTCMonth() + 1 > mo || (today.getUTCMonth() + 1 === mo && today.getUTCDate() >= d);
  return today.getUTCFullYear() - y - (had ? 0 : 1);
}

export const plainOf = (html: string) => html.replace(/<(br|\/p|\/li|\/h3|\/blockquote)[^>]*>/gi, " ").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();

/** Parts that belong to the account, kept outside the profile itself. */
export interface ProfileAccount { id: string; name: string; email: string; phone: string | null; title: string | null; department: string | null; employeeCode: string | null; role: string | null; team: { id: string; name: string } | null; workspace: string | null; photo: string | null; banner: string | null }

/** Everything one viewer may see, and nothing else. Used by the server for every profile it hands out, and by the preview. */
export interface ProfileView {
  id: string; name: string; fullName: string; title: string | null; department: string | null; role: string | null; team: { id: string; name: string } | null; workspace: string | null; photo: string | null; banner: string | null;
  headline: string; look: ProfileLook; order: ProfileSection[];
  personal: Partial<Record<PrivateField, string>>; about: Partial<Record<AboutPart, string>>; skills: Skill[]; lists: Partial<Record<ListSection, ProfileEntry[]>>;
  /** Only for the owner: who sees each part */
  sharing?: ProfileData["visibility"];
}
export function viewProfile(p: ProfileData, a: ProfileAccount, viewer: Viewer, today = new Date()): ProfileView {
  const shows = (s: ProfileSection) => !p.sections.hidden.includes(s) && (s === "personal" || maySee(viewer, p.visibility[s]));
  const age = ageOn(p.dob, today);
  const all: Record<PrivateField, string> = { email: a.email, phone: a.phone ?? "", altPhone: p.altPhone, dob: p.dob, age: age === null ? "" : String(age), gender: p.gender === "Prefer to self-describe" ? p.genderText : p.gender, country: p.country, state: p.state, city: p.city, location: p.location, employeeCode: a.employeeCode ?? "" };
  const lists = Object.fromEntries(LIST_SECTIONS.filter((k) => shows(k) && p.lists[k].length).map((k) => [k, p.lists[k]]));
  return {
    id: a.id, name: p.displayName || a.name, fullName: a.name, title: a.title, department: a.department, role: a.role, team: a.team, workspace: a.workspace, photo: a.photo, banner: a.banner,
    headline: p.headline, look: p.look, order: p.sections.order.filter(shows),
    personal: shows("personal") ? Object.fromEntries(PRIVATE_FIELDS.filter((k) => all[k] && maySee(viewer, p.visibility[k])).map((k) => [k, all[k]])) : {},
    about: shows("about") ? Object.fromEntries(ABOUT_PARTS.filter((x) => plainOf(p.about[x.key])).map((x) => [x.key, p.about[x.key]])) : {},
    skills: shows("skills") ? p.skills : [], lists,
    ...(viewer === "SELF" ? { sharing: p.visibility } : {}),
  };
}

export interface CompletionStep { key: string; label: string; points: number; done: boolean; /** Part of the editor that fills it */ at: string }
/** How complete a profile is. Private details count as well: filling them in never means sharing them. */
export function profileCompletion(p: ProfileData, a: Pick<ProfileAccount, "phone" | "title" | "department" | "photo" | "banner">): { percent: number; steps: CompletionStep[] } {
  const s = (key: string, label: string, points: number, done: boolean, at: string): CompletionStep => ({ key, label, points, done, at });
  const steps = [
    s("photo", "Add your profile picture", 15, !!a.photo, "photo"), s("banner", "Choose a banner", 5, !!a.banner || p.look.banner !== "aurora", "look"),
    s("headline", "Write a headline", 10, !!p.headline, "personal"), s("about", "Tell something about yourself", 15, !!plainOf(p.about.intro) || !!plainOf(p.about.bio), "about"),
    s("title", "Add your designation", 5, !!a.title, "personal"), s("department", "Add your department", 5, !!a.department, "personal"),
    s("phone", "Add your phone number", 5, !!a.phone, "personal"), s("dob", "Add your date of birth", 5, !!p.dob, "personal"), s("country", "Add your country", 5, !!p.country, "personal"),
    s("skills", "Add at least three skills", 15, p.skills.length >= 3, "skills"), s("experience", "Add work experience", 5, p.lists.experience.length > 0, "experience"),
    s("education", "Add your education", 5, p.lists.education.length > 0, "education"), s("languages", "Add the languages you speak", 5, p.lists.languages.length > 0, "languages"),
  ];
  return { percent: steps.reduce((n, x) => n + (x.done ? x.points : 0), 0), steps };
}

/** Files a profile refers to: certificates of skills and entries. */
export const profileFiles = (p: ProfileData) => [...p.skills.map((s) => s.file), ...LIST_SECTIONS.flatMap((k) => p.lists[k].map((e) => e.file))].filter((f): f is ProfileFile => !!f).map((f) => f.id);
