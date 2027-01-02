/**
 * The public website: what it is made of and how each part is described.
 *
 * Everything a visitor reads is an entry of one of these kinds or one of the settings groups. The API checks what is
 * saved against the fields below, and the Console builds its forms from the same list, so a new kind or field needs no
 * second form and no second check.
 */
export type SiteFieldType = "text" | "long" | "rich" | "slug" | "url" | "image" | "icon" | "color" | "choice" | "toggle" | "number" | "date" | "words" | "points" | "buttons" | "steps" | "frames" | "refs" | "features" | "email";
export interface SiteField {
  key: string; label: string; type: SiteFieldType; required?: boolean; max?: number; min?: number; hint?: string;
  choices?: readonly (readonly [string, string])[];
  /** refs: the kind that can be chosen; `one` for a single entry */
  of?: string; one?: boolean;
  /** text: what it has to look like, and what to say when it does not */
  like?: readonly [RegExp, string];
}
export type SiteGroup = "content" | "support" | "commercial" | "config";
export interface SiteKind { key: string; one: string; many: string; group: SiteGroup; text: string; /** The field that names an entry */ title: string; fields: SiteField[]; /** Where the entry can be seen */ page: string }

const f = (key: string, label: string, type: SiteFieldType, o: Partial<SiteField> = {}): SiteField => ({ key, label, type, ...o });
const NEEDS = f("needs", "Shown only while these features are on", "features", { hint: "When one of them is switched off for the whole platform, this entry leaves the website by itself." });
const ICON = f("icon", "Icon", "icon");
/** What search engines read about an entry with a page of its own. Empty fields follow the title and the description. */
const SEO: SiteField[] = [
  f("focus", "What people search for", "words", { max: 8, hint: "The first one is the main search term of this page, the others are close to it. Used by the SEO check. One per line." }),
  f("seoTitle", "Title in search results", "text", { max: 70, hint: "Leave empty to use the title. 30 to 60 characters work best." }), f("seoText", "Description in search results", "long", { max: 170, hint: "Leave empty to use the description. 70 to 160 characters work best." }),
  f("canonical", "Main address", "url", { hint: "Only when the same text also stands at another address. Leave empty for this page itself." }), f("social", "Picture when a link is shared", "image"), f("hide", "Keep out of search engines", "toggle"),
];
const SLUG = (hint: string, required = false) => f("slug", "Address", "slug", { max: 80, required, hint });
const KEYWORDS = f("keywords", "Other words people search for", "words", { hint: "Separate with commas" });

export const SCREEN_TONES = [["ember", "Warm"], ["sky", "Sky"], ["sage", "Sage"], ["sand", "Sand"], ["rose", "Rose"], ["slate", "Slate"], ["night", "Night"]] as const;
export const SECTION_LAYOUTS = [
  ["hero", "Opening with product picture"], ["strip", "Line of short facts"], ["film", "Brand film"], ["usps", "Reasons to choose SampBidx"], ["workspaces", "Workspaces"], ["showcase", "Dashboard showcase"], ["modules", "Modules"], ["features", "Highlighted features"], ["problems", "Problems and answers"],
  ["workflow", "The way of a bid"], ["solutions", "Solutions"], ["compare", "Before and after"], ["demos", "Guided demos"], ["family", "Our ecosystem"], ["pricing", "Plans"], ["faq", "Frequent questions"], ["help", "Help Centre"], ["text", "Text with a picture"], ["closing", "Closing call"],
] as const;

export const SITE_KINDS: SiteKind[] = [
  { key: "SECTION", one: "Homepage section", many: "Homepage sections", group: "content", title: "title", page: "/", text: "The homepage from top to bottom. Change the order, hide a section or add one.", fields: [
    f("layout", "Kind of section", "choice", { choices: SECTION_LAYOUTS, required: true }), f("eyebrow", "Small line above", "text", { max: 80 }), f("title", "Headline", "text", { required: true, max: 160 }), f("text", "Text", "long", { max: 900 }),
    f("buttons", "Buttons", "buttons", { max: 4 }), f("points", "Points", "points", { max: 8, hint: "A short title and, if you like, a line of text" }), f("image", "Picture", "image"), NEEDS,
  ] },
  { key: "FEATURE_GROUP", one: "Feature category", many: "Feature categories", group: "content", title: "title", page: "/features", text: "The categories of the Features page. A category with an address has a page of its own.", fields: [
    f("title", "Name", "text", { required: true, max: 80 }), f("text", "Description", "long", { max: 400 }), SLUG("Opens under /features/. Leave empty for a category without its own page."), ICON, f("image", "Picture", "image"), f("screen", "Screen shown beside it", "refs", { of: "SCREEN", one: true }), f("module", "Show as a module on the homepage", "toggle"),
    f("headline", "Headline of the page", "text", { max: 120 }), f("body", "Text of the page", "rich", { max: 8000 }), f("faqs", "Questions on the page", "refs", { of: "FAQ", max: 6 }), f("related", "Related solutions", "refs", { of: "SOLUTION", max: 4 }), ...SEO,
  ] },
  { key: "FEATURE", one: "Product feature", many: "Product features", group: "content", title: "title", page: "/features", text: "What SampBidx can do. Only features that are switched on for the platform are shown.", fields: [
    f("title", "Name", "text", { required: true, max: 80 }), f("text", "Description", "long", { required: true, max: 400 }), f("group", "Category", "refs", { of: "FEATURE_GROUP", one: true, required: true }), ICON,
    f("points", "Details", "words", { max: 8, hint: "One detail per line" }), f("home", "Show on the homepage", "toggle"), NEEDS,
  ] },
  { key: "USP", one: "Reason to choose SampBidx", many: "Reasons to choose SampBidx", group: "content", title: "title", page: "/", text: "What makes SampBidx different. Each one is a tile that turns over, with the real screen one click away.", fields: [
    f("title", "Title", "text", { required: true, max: 90 }), f("text", "What SampBidx does", "long", { required: true, max: 360 }), f("problem", "The problem it solves", "long", { max: 260 }), f("points", "Details", "words", { max: 6, hint: "One per line" }), ICON, f("image", "Screen", "image"),
    f("href", "Page that says more", "url"), NEEDS,
  ] },
  { key: "WORKSPACE", one: "Workspace", many: "Workspaces", group: "content", title: "title", page: "/#workspaces", text: "The workspaces of SampBidx: who works in them and what they see and decide. Shown on the homepage.", fields: [
    f("title", "Name", "text", { required: true, max: 80 }), f("type", "Who works in it", "choice", { required: true, choices: [["team", "Your own people"], ["outside", "Clients and vendors"]] }), f("who", "For whom", "text", { required: true, max: 80 }), f("text", "Description", "long", { required: true, max: 400 }),
    f("sees", "What one sees", "text", { max: 160 }), f("decides", "What one decides", "text", { max: 160 }), f("image", "Screen", "image"), f("second", "Second screen", "image", { hint: "Visitors switch between the two" }), f("secondName", "Name of the second screen", "text", { max: 40 }), NEEDS,
  ] },
  { key: "STEP", one: "Workflow step", many: "Workflow steps", group: "content", title: "title", page: "/how-it-works", text: "The way of a bid from the first request to the result.", fields: [
    f("title", "Title", "text", { required: true, max: 80 }), f("text", "Short explanation", "long", { required: true, max: 260 }), f("points", "Details", "words", { max: 6, hint: "One detail per line" }), ICON, f("who", "Who does it", "text", { max: 80 }), f("image", "Screen", "image"), NEEDS,
  ] },
  { key: "SOLUTION", one: "Solution", many: "Solutions", group: "content", title: "title", page: "/solutions", text: "Who SampBidx is for and what it solves for them. A solution with an address has a page of its own.", fields: [
    f("title", "Title", "text", { required: true, max: 90 }), f("text", "Description", "long", { required: true, max: 500 }), f("type", "Kind", "choice", { required: true, choices: [["industry", "Industry"], ["role", "Role or company"]] }), SLUG("Opens under /solutions/. Leave empty for a solution without its own page."), f("points", "What it gives you", "words", { max: 8, hint: "One per line" }), ICON, f("image", "Screen", "image"),
    f("headline", "Headline of the page", "text", { max: 120 }), f("body", "Text of the page", "rich", { max: 8000 }), f("faqs", "Questions on the page", "refs", { of: "FAQ", max: 6 }), f("groups", "Features that matter here", "refs", { of: "FEATURE_GROUP", max: 4 }), ...SEO, NEEDS,
  ] },
  { key: "SCREEN", one: "Product screen", many: "Product screens", group: "content", title: "title", page: "/product-tour", text: "Pictures of the real application for the product tour. Never show the data of a real client.", fields: [
    f("title", "Name of the screen", "text", { required: true, max: 80 }), f("text", "What one sees", "long", { required: true, max: 400 }), f("points", "Details", "words", { max: 6, hint: "One per line" }), f("who", "Who uses it", "text", { max: 80 }), f("image", "Picture", "image", { required: true }), f("dark", "Picture for dark mode", "image"), f("tone", "Background", "choice", { choices: SCREEN_TONES, hint: "The colour of the room the screen stands in" }), f("home", "Show on the homepage", "toggle"), NEEDS,
  ] },
  { key: "APP", one: "Samp application", many: "Our ecosystem", group: "content", title: "title", page: "/#family", text: "The applications of the Samp family with their official logo. Without an address the tile stands there without a link.", fields: [
    f("title", "Name", "text", { required: true, max: 40 }), f("app", "Logo", "choice", { required: true, choices: [["sampforce", "SampForce"], ["sampconnect", "SampConnect"], ["sampcrew", "SampCrew"], ["sampcode", "SampCode"], ["samptrek", "SampTrek"], ["sampbidx", "SampBidx"]] }), f("text", "What it is for", "long", { required: true, max: 260 }), f("href", "Website", "url", { hint: "The official address of the application, such as https://example.com" }),
  ] },
  { key: "DEMO", one: "Product demo", many: "Product demos", group: "content", title: "title", page: "/product-tour#demos", text: "A guided demo plays a few real screens with captions. Add a video address and the video is shown instead.", fields: [
    f("title", "Title", "text", { required: true, max: 90 }), f("text", "Description", "long", { max: 300 }), f("video", "Video address", "url", { hint: "YouTube, Vimeo, or an address that ends in .mp4 or .webm. Leave empty to play the pictures below." }), f("image", "Cover picture", "image"), f("frames", "Pictures with captions", "frames", { max: 12 }), f("home", "Show on the homepage", "toggle"), NEEDS,
  ] },
  { key: "UPDATE", one: "Product update", many: "Product updates", group: "commercial", title: "title", page: "/updates", text: "News about SampBidx, newest first.", fields: [
    f("title", "Title", "text", { required: true, max: 120 }), f("date", "Date", "date", { required: true }), f("tag", "Label", "text", { max: 30 }), f("text", "Text", "rich", { required: true, max: 3000 }), f("image", "Picture", "image"), NEEDS,
  ] },
  { key: "BANNER", one: "Banner", many: "Banners", group: "commercial", title: "title", page: "/", text: "A line on top of every page. Only the first one that is due is shown.", fields: [
    f("title", "Text", "text", { required: true, max: 160 }), f("button", "Link text", "text", { max: 40 }), f("href", "Link", "url"), f("from", "First day", "date"), f("to", "Last day", "date"),
  ] },
  { key: "COMPARE", one: "Comparison line", many: "Before and after", group: "commercial", title: "title", page: "/", text: "How work changes: scattered files and mailboxes beside SampBidx. Do not name other companies.", fields: [
    f("title", "Subject", "text", { required: true, max: 80 }), f("before", "Without SampBidx", "text", { required: true, max: 160 }), f("after", "With SampBidx", "text", { required: true, max: 160 }), NEEDS,
  ] },
  { key: "FAQ_CATEGORY", one: "Question category", many: "Question categories", group: "support", title: "title", page: "/faq", text: "The categories of the support chat and the FAQ page.", fields: [
    f("title", "Name", "text", { required: true, max: 60 }), f("text", "Description", "text", { max: 160 }), ICON,
  ] },
  { key: "FAQ", one: "Question", many: "Questions and answers", group: "support", title: "title", page: "/faq", text: "The answers of the support chat and the FAQ page.", fields: [
    f("title", "Question", "text", { required: true, max: 200 }), f("text", "Answer", "rich", { required: true, max: 2500 }), f("category", "Category", "refs", { of: "FAQ_CATEGORY", one: true, required: true }), f("home", "Show on the homepage", "toggle"), f("related", "Related questions", "refs", { of: "FAQ", max: 6 }), f("articles", "Articles that say more", "refs", { of: "ARTICLE", max: 4 }), KEYWORDS, NEEDS,
  ] },
  { key: "ARTICLE_CATEGORY", one: "Article category", many: "Article categories", group: "support", title: "title", page: "/help", text: "The shelves of the Help Centre.", fields: [
    f("title", "Name", "text", { required: true, max: 60 }), f("text", "Description", "text", { max: 200 }), ICON, f("image", "Picture", "image"),
  ] },
  { key: "ARTICLE", one: "Article", many: "Articles", group: "support", title: "title", page: "/knowledge-base", text: "Step-by-step guides of the Help Centre.", fields: [
    f("title", "Title", "text", { required: true, max: 120 }), f("slug", "Address", "slug", { required: true, max: 80, hint: "Last part of the web address" }), f("summary", "Short description", "long", { required: true, max: 300 }), f("category", "Category", "refs", { of: "ARTICLE_CATEGORY", one: true, required: true }), f("role", "Who it is for", "text", { max: 80 }),
    f("intro", "Introduction", "rich", { max: 3000 }), f("image", "Picture", "image"), f("steps", "Steps", "steps", { max: 20 }), f("outro", "Good to know", "rich", { max: 3000 }), f("related", "Related articles", "refs", { of: "ARTICLE", max: 5 }), KEYWORDS, ...SEO, NEEDS,
  ] },
  { key: "LINK", one: "Navigation link", many: "Navigation and footer links", group: "config", title: "title", page: "/", text: "The links of the menu, the Resources list and the footer.", fields: [
    f("title", "Text", "text", { required: true, max: 40 }), f("href", "Link", "url", { required: true }), f("place", "Where", "choice", { required: true, choices: [["menu", "Main menu"], ["resources", "Menu, under Help & Support"], ["product", "Footer, Product"], ["features", "Footer, Features"], ["industries", "Footer, Industries"], ["support", "Footer, Support"], ["company", "Footer, Company"]] }), f("text", "Description", "text", { max: 100, hint: "Shown under Help & Support" }), ICON,
  ] },
  { key: "PAGE", one: "Legal or text page", many: "Legal and text pages", group: "config", title: "title", page: "/privacy-policy", text: "Privacy policy, terms and other pages of text.", fields: [
    f("title", "Title", "text", { required: true, max: 120 }), f("slug", "Address", "slug", { required: true, max: 60, hint: "about, security, privacy-policy and terms have their own address; others open under /pages/" }), f("summary", "Short description", "long", { max: 300 }), f("body", "Text", "rich", { required: true, max: 40000 }), f("updated", "Valid from", "date"), f("footer", "Show in the footer", "toggle"), ...SEO,
  ] },
  { key: "REDIRECT", one: "Redirect", many: "Redirects", group: "config", title: "from", page: "/", text: "Sends an old address to the right page, so links and search results keep working. A change of an address adds one by itself.", fields: [
    f("from", "Old address", "url", { required: true, hint: "Only the part after the domain, such as /old-page" }), f("to", "New address", "url", { required: true }), f("type", "Kind", "choice", { required: true, choices: [["permanent", "Moved for good"], ["temporary", "For a short time"]] }),
  ] },
];
/** Kinds whose entries have a page of their own, and where it opens. */
export const SITE_ENTRY_PAGES: Record<string, string> = { FEATURE_GROUP: "/features/", SOLUTION: "/solutions/", ARTICLE: "/knowledge-base/", PAGE: "/pages/" };
export const entryPath = (kind: string, slug: string): string => (!slug || !SITE_ENTRY_PAGES[kind] ? "" : kind === "PAGE" && ["terms", "privacy-policy", "about", "security"].includes(slug) ? `/${slug}` : `${SITE_ENTRY_PAGES[kind]}${slug}`);
export const siteKind = (k: string) => SITE_KINDS.find((x) => x.key === k);

/** Complete looks of the public website: ground, text, line and accent belong together, so each one stays readable by itself. `rooms` are the full colours behind white text: the opening and the three workspaces. */
export const SITE_THEMES = [
  { key: "white", name: "SampBidx", dark: false, c: ["#3338d6", "#ff8a2b", "#0e93b8", "#7b46d1"], ground: "#ffffff", tint: "#f2f4ff", card: "#ffffff", ink: "#12143a", mut: "#50567a", line: "#dce1f7", accent: "#3338d6", btn: "#ff8a2b", btnInk: "#1f0d00", night: "#0c0e30", auth: "royal", rooms: ["#2b37d9", "#0a6c8c", "#6a2fb5", "#1a62b8"] },
  { key: "midnight", name: "Midnight", dark: true, c: ["#a9b0ff", "#ff9a4d", "#4fd6c4", "#ff7fae"], ground: "#0a0c22", tint: "#111436", card: "#191d47", ink: "#f3f4ff", mut: "#b2b8e0", line: "#2b3067", accent: "#aab1ff", btn: "#ff9a4d", btnInk: "#1f0d00", night: "#06071a", auth: "ink", rooms: ["#1d2482", "#0a4a48", "#4a1a75", "#651740"] },
  { key: "royal", name: "Royal Blue", dark: false, c: ["#0a5fc4", "#ffc23d", "#12a0c9", "#e2603a"], ground: "#fbfdff", tint: "#e9f4ff", card: "#ffffff", ink: "#06264a", mut: "#45607f", line: "#cce0f4", accent: "#0a5bbd", btn: "#ffc23d", btnInk: "#261800", night: "#041c38", auth: "royal", rooms: ["#0a4fa8", "#0a6276", "#3a3fb8", "#a3371f"] },
  { key: "lavender", name: "Lavender", dark: false, c: ["#6d2fd0", "#ffab4a", "#c93a9c", "#4a6be8"], ground: "#fdfbff", tint: "#f3edff", card: "#ffffff", ink: "#241548", mut: "#62567f", line: "#e2d7f8", accent: "#6d2fd0", btn: "#ffab4a", btnInk: "#241000", night: "#190c38", auth: "violet", rooms: ["#6426c4", "#a02684", "#3a3fc4", "#0b625b"] },
  { key: "emerald", name: "Emerald", dark: false, c: ["#08704f", "#ffc247", "#2c8fb5", "#86a32a"], ground: "#fbfefc", tint: "#e8f7ef", card: "#ffffff", ink: "#06291f", mut: "#46645a", line: "#c9e4d7", accent: "#08704f", btn: "#ffc247", btnInk: "#241800", night: "#041f17", auth: "teal", rooms: ["#076650", "#0b4f7a", "#3f6212", "#8a3b12"] },
  { key: "neutral", name: "Warm Sand", dark: false, c: ["#a8391a", "#ffc857", "#b0406a", "#2b8a80"], ground: "#fffaf3", tint: "#fbeede", card: "#ffffff", ink: "#331a12", mut: "#6d5148", line: "#ead5c0", accent: "#a8391a", btn: "#ffc857", btnInk: "#2b1700", night: "#2a130c", auth: "ink", rooms: ["#a8391a", "#7a2b52", "#0b5a5a", "#854700"] },
  { key: "graphite", name: "Graphite", dark: true, c: ["#ffb37a", "#ff8a2b", "#8ec9e8", "#c9a7f0"], ground: "#15171b", tint: "#1c2026", card: "#262b33", ink: "#f1f3f6", mut: "#b3bac5", line: "#3b424d", accent: "#ffb37a", btn: "#ff8a2b", btnInk: "#1f0d00", night: "#0e1013", auth: "steel", rooms: ["#2b3746", "#1f403c", "#40304f", "#4d322b"] },
] as const;
/** Themes of the first website, so that a saved choice still leads to a look that comes close. */
const OLD_THEMES: Record<string, string> = { navy: "midnight", purple: "lavender", teal: "emerald", sunset: "neutral" };
export const siteTheme = (k: unknown): string => { const t = OLD_THEMES[String(k)] ?? String(k); return SITE_THEMES.some((x) => x.key === t) ? t : SITE_THEMES[0].key; };
export type SiteThemeKey = (typeof SITE_THEMES)[number]["key"];

/** Pages with a title and a description of their own for search engines. */
export const SITE_PAGES = [
  ["home", "/", "Home"], ["features", "/features", "Features"], ["solutions", "/solutions", "Solutions"], ["how", "/how-it-works", "How it works"], ["tour", "/product-tour", "Product tour"], ["pricing", "/pricing", "Pricing"],
  ["faq", "/faq", "FAQs"], ["help", "/help", "Help Centre"], ["knowledge", "/knowledge-base", "Knowledge base"], ["updates", "/updates", "Product updates"], ["contact", "/contact", "Contact"],
  ["demo", "/book-a-demo", "Book a demo"],
] as const;

export interface SiteSettingGroup { key: string; name: string; group: SiteGroup | "design"; text: string; fields: SiteField[] }
const PAGES_ON = SITE_PAGES.filter(([k]) => k !== "home");
export const SITE_SETTINGS: SiteSettingGroup[] = [
  { key: "look", name: "Colours, mode and movement", group: "design", text: "How the website looks at first. Visitors can choose their own unless you switch that off.", fields: [
    f("theme", "Colour theme at first", "choice", { choices: SITE_THEMES.map((t) => [t.key, t.name] as const), required: true }), f("themes", "Themes visitors can choose", "choice", { choices: SITE_THEMES.map((t) => [t.key, t.name] as const), max: 7 }), f("mode", "Devices in dark mode", "choice", { required: true, choices: [["light", "Get the theme above too"], ["system", "Get Midnight Dark at first"]] }),
    f("mayChoose", "Visitors may choose the theme", "toggle"), f("accent", "Own main colour", "color", { hint: "Replaces the main colour of the first theme. Leave empty for the original." }), f("motion", "Movement", "choice", { required: true, choices: [["full", "Full"], ["calm", "Calm"], ["off", "None"]] }),
    f("font", "Typography", "choice", { required: true, choices: [["modern", "Modern"], ["technical", "Technical"], ["friendly", "Friendly"], ["classic", "Classic"]] }),
  ] },
  { key: "brand", name: "Logo and name", group: "design", text: "Leave the pictures empty to use the official SampBidx logos.", fields: [
    f("name", "Name of the product", "text", { required: true, max: 40 }), f("tagline", "Line in the footer", "long", { max: 240 }), f("logoLight", "Logo for light backgrounds", "image"), f("logoDark", "Logo for dark backgrounds", "image"),
  ] },
  { key: "buttons", name: "Main buttons", group: "config", text: "The two buttons in the header, on every page.", fields: [
    f("login", "Login", "text", { required: true, max: 24 }), f("signup", "Create account", "text", { required: true, max: 30 }), f("showSignup", "Show the button for new accounts", "toggle"),
  ] },
  { key: "support", name: "Support chat and e-mail", group: "support", text: "Where questions go and what the support chat says.", fields: [
    f("email", "E-mail address for enquiries", "email", { hint: "Leave empty to use the support e-mail of Console Settings" }), f("salesEmail", "E-mail address for sales and demo requests", "email", { hint: "Leave empty to use the address above" }), f("chat", "Show the Help & Support button", "toggle"), f("welcome", "Welcome message", "long", { required: true, max: 300 }), f("note", "Line about how the chat works", "text", { required: true, max: 160 }), f("answerTime", "When people can expect an answer", "text", { max: 120, hint: "For example: We usually answer within one working day. Shown after an enquiry. Leave empty to promise nothing." }),
  ] },
  { key: "film", name: "Brand film", group: "design", text: "The film in the section \"Brand film\". It never starts with sound by itself.", fields: [
    f("video", "Address of the film", "url", { required: true, hint: "An address that ends in .mp4 or .webm, or a YouTube or Vimeo address" }), f("small", "Smaller version for phones", "url"), f("image", "Picture before it starts", "image"), f("name", "Name of the film", "text", { required: true, max: 90 }), f("length", "Length in seconds", "number", { max: 3600 }), f("story", "The film in words", "long", { max: 1500, hint: "For people who cannot see or hear it, and for search engines" }),
  ] },
  { key: "connect", name: "SampConnect Chat button", group: "support", text: "The second button in the corner of the website. It opens the team chat of SampConnect; people without an account there can leave a message instead.", fields: [
    f("on", "Show the SampConnect Chat button", "toggle"), f("href", "Address that opens", "url", { hint: "The address of SampConnect, or the link of your team's channel" }), f("title", "Headline", "text", { required: true, max: 80 }), f("text", "Text", "long", { required: true, max: 300 }),
  ] },
  { key: "forms", name: "Enquiry and demo forms", group: "support", text: "Which forms are open and what they ask.", fields: [
    f("support", "Support enquiries", "toggle"), f("demo", "Demo requests", "toggle"), f("sales", "Contact sales", "toggle"), f("files", "People may add files", "toggle"), f("company", "Ask for the company", "toggle"), f("phone", "Ask for a phone number", "toggle"), f("thanks", "Message after sending", "long", { required: true, max: 300 }),
  ] },
  { key: "pricing", name: "Pricing page", group: "commercial", text: "Names, prices, limits and features come from Plans and Pricing. Here you decide which plans the public sees.", fields: [
    f("showFree", "Show the plan of new accounts", "toggle", { hint: "Shown only while public sign-up is open" }), f("plans", "Plans on the website", "words", { max: 100 }), f("highlight", "Recommended plan", "text", { max: 60 }), f("prices", "Show prices", "toggle", { hint: "Off: the plans show \"Contact sales\" instead of an amount" }), f("title", "Headline", "text", { required: true, max: 120 }), f("text", "Text", "long", { max: 400 }), f("note", "Billing terms below the plans", "long", { max: 600 }),
  ] },
  { key: "seo", name: "Search engines", group: "config", text: "Title and description of each page in search results and when a link is shared.", fields: [
    f("index", "Search engines may list the website", "toggle"), f("image", "Picture when a link is shared", "image"),
    ...SITE_PAGES.flatMap(([k, , n]) => [f(`${k}Title`, `${n}: title`, "text", { required: true, max: 70 }), f(`${k}Text`, `${n}: description`, "long", { required: true, max: 170 }), f(`${k}Focus`, `${n}: what people search for`, "words", { max: 8, hint: "The first one is the main search term. One per line." }), f(`${k}Hide`, `${n}: keep out of search engines`, "toggle")]),
  ] },
  { key: "tracking", name: "Google, Bing and visitor counting", group: "config", text: "Connects the website with your own accounts. Visitors are counted only after they agree in the cookie notice, which appears as soon as an Analytics or Tag Manager number is saved.", fields: [
    f("google", "Google Search Console: verification code", "text", { max: 120, like: [/^[\w-]+$/, "Paste only the code between the quotation marks of \"content\""], hint: "Search Console, Settings, Ownership verification, HTML tag: only the value of \"content\"" }), f("bing", "Bing Webmaster Tools: verification code", "text", { max: 120, like: [/^[\w-]+$/, "Paste only the code between the quotation marks of \"content\""], hint: "The value of \"content\" of the tag msvalidate.01" }),
    f("ga", "Google Analytics 4: measurement ID", "text", { max: 20, like: [/^G-[A-Z0-9]{4,}$/, "A measurement ID looks like G-AB12CD34EF"], hint: "Starts with G-" }), f("gtm", "Google Tag Manager: container ID", "text", { max: 20, like: [/^GTM-[A-Z0-9]{4,}$/, "A container ID looks like GTM-AB12CD3"], hint: "Starts with GTM-. When it is set, load Analytics from the container and leave the field above empty." }), f("notice", "Text of the cookie notice", "long", { required: true, max: 300 }),
  ] },
  { key: "contact", name: "Contact information", group: "config", text: "Shown on the Contact page and in the footer. Empty lines are left out.", fields: [
    f("company", "Company", "text", { max: 120 }), f("email", "Public e-mail address", "email"), f("phone", "Phone", "text", { max: 40 }), f("address", "Address", "long", { max: 300 }), f("hours", "Hours", "text", { max: 120 }),
  ] },
  { key: "social", name: "Social media", group: "config", text: "Full addresses. Empty ones are left out.", fields: [f("linkedin", "LinkedIn", "url"), f("youtube", "YouTube", "url"), f("facebook", "Facebook", "url"), f("instagram", "Instagram", "url"), f("x", "X", "url")] },
  { key: "pages", name: "Pages that are open", group: "config", text: "A closed page answers \"not found\" and leaves the menu, the footer and the sitemap. The homepage is always open unless the whole website is off.", fields: [
    f("on", "Public website", "toggle", { hint: "Off: the address opens the sign-in page, as it did before" }), ...PAGES_ON.map(([k, p, n]) => f(k, n, "toggle", { hint: p })),
  ] },
];
export const siteSetting = (k: string) => SITE_SETTINGS.find((x) => x.key === k);

export type SiteData = Record<string, unknown>;
export interface SiteButton { label: string; href: string; look: "main" | "soft" | "plain" }
export interface SitePoint { title: string; text: string }
export interface SiteStep { title: string; text: string; image: string }
export interface SiteFrame { image: string; title: string; text: string; /** Where to look, in percent of the picture; empty for the whole picture */ x: number | null; y: number | null }

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, max) : ""); // eslint-disable-line no-control-regex
/** An address on this website, or a full web, mail or phone address. Nothing that could run a script. */
export const safeHref = (v: unknown): string => { const s = str(v, 500); return /^(\/(?!\/)[^\s\\]*|#[\w-]*|https?:\/\/[^\s\\]+|mailto:[^\s]+|tel:[+\d\s()-]+)$/i.test(s) ? s : ""; };
/** Pictures come from the website itself: the ones that ship with it, or uploaded in the Console. */
export const safeImage = (v: unknown): string => { const s = str(v, 300); return /^\/(site|art|brand|apps)\/[\w./@-]+$/.test(s) && !s.includes("..") ? s : /^\/api\/public\/site\/media\/[\w-]+$/.test(s) ? s : ""; };
const slugOf = (v: unknown, max: number) => str(v, 200).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, max);
const pct = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Math.min(100, Math.max(0, Math.round(Number(v)))));
const listOf = (v: unknown, max: number): SiteData[] => (Array.isArray(v) ? v : []).filter((x) => x && typeof x === "object").slice(0, max) as SiteData[];

export interface SiteProblem { path: string; message: string }
/** Keeps only known fields in a clean form, and says what is missing or wrong. */
export function cleanSite(fields: SiteField[], raw: unknown): { data: SiteData; problems: SiteProblem[] } {
  const r = (raw && typeof raw === "object" ? raw : {}) as SiteData, data: SiteData = {}, problems: SiteProblem[] = [];
  const bad = (x: SiteField, message: string) => problems.push({ path: x.key, message });
  for (const x of fields) {
    const v = r[x.key], given = typeof v === "string" && v.trim() !== "";
    switch (x.type) {
      case "toggle": data[x.key] = v === true; break;
      case "number": data[x.key] = Number.isFinite(Number(v)) && v !== "" && v !== null ? Math.min(x.max ?? 1e9, Math.max(x.min ?? 0, Number(v))) : null; break;
      case "slug": data[x.key] = slugOf(v, x.max ?? 80); break;
      case "url": data[x.key] = safeHref(v); if (given && !data[x.key]) bad(x, "Use an address such as /pricing or https://example.com"); break;
      case "image": data[x.key] = safeImage(v); if (given && !data[x.key]) bad(x, "Choose a picture from the media library"); break;
      case "email": { const s = str(v, 200).toLowerCase(); data[x.key] = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : ""; if (given && !data[x.key]) bad(x, "This is not an e-mail address"); break; }
      case "color": { const s = str(v, 9).toLowerCase(); data[x.key] = /^#[0-9a-f]{6}$/.test(s) ? s : ""; if (given && !data[x.key]) bad(x, "Use a colour such as #2459e0"); break; }
      case "date": { const s = str(v, 10); data[x.key] = /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(+new Date(s)) ? s : ""; if (given && !data[x.key]) bad(x, "This is not a date"); break; }
      case "choice": { const ok = (x.choices ?? []).map((c) => c[0]); data[x.key] = x.max ? (Array.isArray(v) ? [...new Set(v.map(String))] : []).filter((k) => ok.includes(k)) : ok.includes(String(v)) ? String(v) : ""; break; }
      case "refs": { const l = [...new Set((Array.isArray(v) ? v : v ? [v] : []).map((k) => str(k, 60)).filter(Boolean))].slice(0, x.one ? 1 : x.max ?? 10); data[x.key] = x.one ? l[0] ?? "" : l; break; }
      case "words": case "features": data[x.key] = [...new Set((Array.isArray(v) ? v : []).map((k) => str(k, 200)).filter(Boolean))].slice(0, x.max ?? 30); break;
      case "points": data[x.key] = listOf(v, x.max ?? 8).map((p) => ({ title: str(p.title, 120), text: str(p.text, 400) })).filter((p) => p.title); break;
      case "buttons": data[x.key] = listOf(v, x.max ?? 4).map((p) => ({ label: str(p.label, 40), href: safeHref(p.href), look: ["main", "soft", "plain"].includes(String(p.look)) ? p.look : "soft" })).filter((p) => p.label && p.href); if (listOf(v, 9).some((p) => str(p.label, 40) && !safeHref(p.href))) bad(x, "Every button needs a link such as /signup"); break;
      case "steps": data[x.key] = listOf(v, x.max ?? 20).map((p) => ({ title: str(p.title, 160), text: str(p.text, 1500), image: safeImage(p.image) })).filter((p) => p.title || p.text); break;
      case "frames": data[x.key] = listOf(v, x.max ?? 12).map((p) => ({ image: safeImage(p.image), title: str(p.title, 90), text: str(p.text, 260), x: pct(p.x), y: pct(p.y) })).filter((p) => p.image); break;
      default: data[x.key] = str(v, x.max ?? 500); if (x.like && data[x.key] && !x.like[0].test(data[x.key] as string)) bad(x, x.like[1]);
    }
    const now = data[x.key];
    if (x.required && (now === "" || now === null || (Array.isArray(now) && !now.length)) && !problems.some((p) => p.path === x.key)) bad(x, `${x.label} is missing`);
  }
  return { data, problems };
}

/** The words of an entry, for the search. */
export function siteWords(d: SiteData): string {
  const out: string[] = []; const walk = (v: unknown) => { if (typeof v === "string") { if (!/^\/|^https?:|^[0-9a-f-]{36}$/.test(v)) out.push(v); } else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === "object") Object.values(v).forEach(walk); };
  for (const [k, v] of Object.entries(d)) if (!["needs", "icon", "image", "category", "related", "articles", "slug", "focus", "seoTitle", "seoText", "canonical", "social", "type", "tone", "app", "faqs", "groups", "screen", "dark"].includes(k)) walk(v);
  return out.join(" ");
}

const STOP = new Set("a an the is are was be to of in on at for and or do does did can could i my me we our you your it its this that with how what who when where which why will would should have has there from by as if so about please want need get".split(" "));
/** Rough word stems, so that "quotations" finds "quotation" and "assigning" finds "assign". */
const stem = (w: string) => (w.length > 4 ? w.replace(/(ations?|ings?|ies|ers?|ed|es|s)$/, (m) => (m === "ies" ? "y" : m.startsWith("ation") ? "ate" : "")).replace(/e$/, "") : w);
export const searchWords = (q: string) => [...new Set(q.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").split(" ").filter((w) => w.length > 1 && !STOP.has(w)).map(stem))];
/**
 * How well a text answers a question; 0 when it does not. The title counts most. At least half of the words that carry
 * meaning have to be found, so an unrelated question gets no answer instead of a wrong one.
 */
export function matchScore(q: string, doc: { title: string; keywords?: string; text: string }): number {
  const words = searchWords(q); if (!words.length) return 0;
  const t = searchWords(doc.title), k = searchWords(doc.keywords ?? ""), b = new Set(searchWords(doc.text)); const near = (l: string[], w: string) => l.some((x) => x === w || (w.length > 3 && x.startsWith(w)));
  let score = 0, found = 0; for (const w of words) { const s = (near(t, w) ? 5 : 0) + (near(k, w) ? 4 : 0) + (b.has(w) ? 1 : 0); if (s) { found++; score += s; } }
  return found / words.length < 0.5 ? 0 : score * (found / words.length) + (t.length ? (found / Math.max(t.length, words.length)) * 3 : 0);
}

export const ENQUIRY_KINDS = [["SUPPORT", "Support"], ["DEMO", "Demo request"], ["SALES", "Sales"]] as const;
/** What a demo request asks for, besides name, e-mail, company, phone and the requirements. */
export const DEMO_INDUSTRIES = ["Market research", "Digital marketing", "IT and software development", "Finance and accounts", "SaaS", "Another industry"] as const;
export const DEMO_TIMES = ["09:00 to 11:00", "11:00 to 13:00", "13:00 to 15:00", "15:00 to 17:00", "17:00 to 19:00"] as const;
export const DEMO_DAYS_AHEAD = 90;
export const ENQUIRY_STATES = [["NEW", "New"], ["OPEN", "In progress"], ["DONE", "Answered"], ["SPAM", "Spam"]] as const;
/** `total` keeps a message with its files inside the size a request may have. */
export const ENQUIRY_FILES = { count: 3, bytes: 5 * 1024 * 1024, total: 8 * 1024 * 1024, types: /\.(pdf|png|jpe?g|webp|gif|docx?|xlsx?|csv|txt)$/i };

/** What a visitor's browser receives. Entries carry only published content; nothing about who wrote it or what is hidden. */
export interface SiteItem { key: string; data: SiteData; updated: string }
export interface SitePlan { id: string; name: string; description: string; price: number | null; currency: string; cycle: string; cycleDays: number | null; trialDays: number; discount: number; users: number | null; storageGb: number | null; /** Shown instead of the price */ priceText: string; /** Selling points in plain words */ points: string[]; limits: { name: string; unit: string; value: number | null }[]; features: string[]; signup: boolean; highlight: boolean }
export interface SiteBundle {
  on: boolean; preview: boolean;
  entries: Record<string, SiteItem[]>;
  settings: Record<string, SiteData>;
  signup: boolean;
  plans: SitePlan[];
  /** Features that a plan can contain, in the order of the application */
  modules: { name: string; features: { key: string; name: string; text: string }[] }[];
  captcha: { provider: string; siteKey: string } | null;
}
export interface SiteHit { type: "faq" | "article"; key: string; title: string; text: string; href: string }
