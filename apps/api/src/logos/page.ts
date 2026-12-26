import { Parser } from "htmlparser2";

/** One picture a page offers as its logo. A higher score is tried first. */
export interface Candidate { url: string; score: number; kind: string }
export interface PageFacts { candidates: Candidate[]; /** Names the page gives itself */ names: string[]; manifest: string | null }

const LOGO = /(^|[^a-z])logo|logo([^a-z]|$)|brand-?(mark|image|img)|site-?(title|brand)|navbar-?brand/i;
/** Logos of others: customers, partners, awards, payment and social pictures. */
const OTHERS = /client|customer|partner|award|sponsor|member|certif|badge|payment|visa|mastercard|paypal|facebook|twitter|linkedin|instagram|youtube|whatsapp|app-?store|google-?play|cookie|onetrust|flag|trust/i;
const MAX_DATA = 400_000;

function sizeOf(sizes?: string) { return Math.max(0, ...(sizes ?? "").split(/\s+/).map((x) => Number(/^(\d+)x\d+$/i.exec(x)?.[1] ?? 0))); }
/** The sharpest picture of a srcset. */
function best(srcset?: string) {
  const l = (srcset ?? "").split(/,\s+/).map((x) => x.trim().split(/\s+/)).filter((x) => x[0]).map(([u, d]) => ({ u, n: parseFloat(d ?? "1") || 1 })).sort((a, b) => b.n - a.n);
  return l[0]?.u;
}

/** Logos inside schema.org data. `image` is not read: it is usually a photograph. */
function fromJson(text: string, add: (url: unknown, score: number, kind: string) => void, names: string[]) {
  let root: unknown; try { root = JSON.parse(text); } catch { return; }
  const link = (v: unknown): unknown => (Array.isArray(v) ? link(v[0]) : v && typeof v === "object" ? link((v as Record<string, unknown>).url ?? (v as Record<string, unknown>).contentUrl) : v);
  const seen = (v: unknown, depth: number) => {
    if (!v || typeof v !== "object" || depth > 6) return;
    if (Array.isArray(v)) { for (const x of v.slice(0, 50)) seen(x, depth + 1); return; }
    const o = v as Record<string, unknown>; const type = [o["@type"]].flat().join(" ");
    if (/Organization|Business|Corporation|Company|WebSite|Store|Brand/i.test(type)) { if (typeof o.name === "string") names.push(o.name); if (o.logo) add(link(o.logo), 100, "schema.org logo"); }
    for (const [k, x] of Object.entries(o)) if (["@graph", "publisher", "mainEntity", "about"].includes(k)) seen(x, depth + 1);
  };
  seen(root, 0);
}

/** Reads what a page declares about its logo. Nothing on the page is run. */
export function readPage(html: string, pageUrl: string): PageFacts {
  let base = pageUrl; const found: Candidate[] = []; const names: string[] = []; let manifest: string | null = null;
  const add = (raw: unknown, score: number, kind: string) => {
    if (typeof raw !== "string" || !raw.trim()) return; const v = raw.trim();
    if (/^data:/i.test(v)) { if (/^data:image\//i.test(v) && v.length < MAX_DATA) found.push({ url: v, score, kind }); return; }
    try { const u = new URL(v, base); u.hash = ""; if (/^https?:$/.test(u.protocol)) found.push({ url: u.href, score, kind }); } catch { /* not an address */ }
  };
  const stack: { tag: string; head: boolean; logo: boolean; others: boolean }[] = []; const VOID = new Set(["img", "link", "meta", "br", "hr", "input", "source", "base", "area", "col", "embed", "track", "wbr"]);
  let text = ""; let taking: "title" | "json" | null = null; let imgs = 0; let inSvg = 0;
  const home = (href?: string) => { if (!href) return false; try { const u = new URL(href, base), p = new URL(pageUrl); return u.host.replace(/^www\./, "") === p.host.replace(/^www\./, "") && (u.pathname === "/" || u.pathname === p.pathname || /^\/([a-z]{2}(-[a-z]{2})?)?\/?$/i.test(u.pathname)); } catch { return false; } };
  const p = new Parser({
    onopentag(tag, a) {
      const up = stack[stack.length - 1]; const words = `${a.class ?? ""} ${a.id ?? ""}`;
      const here = { tag, head: !!up?.head || tag === "header" || tag === "nav" || /(^|[\s_-])(header|navbar|topbar|masthead)([\s_-]|$)/i.test(words), logo: !!up?.logo || (tag !== "body" && tag !== "html" && LOGO.test(words)) || (tag === "a" && home(a.href)), others: !!up?.others || tag === "footer" || (tag !== "body" && tag !== "html" && OTHERS.test(words)) };
      if (!VOID.has(tag)) stack.push(here);
      if (tag === "svg") inSvg++;
      if (tag === "base" && a.href) try { base = new URL(a.href, pageUrl).href; } catch { /* keep the page */ }
      if (tag === "title" && !inSvg && !names.length) { taking = "title"; text = ""; }
      if (tag === "script" && /^application\/ld\+json/i.test(a.type ?? "")) { taking = "json"; text = ""; }
      if (tag === "meta") {
        const k = (a.property ?? a.name ?? a.itemprop ?? "").toLowerCase(), v = a.content;
        if (k === "og:logo" || (a.itemprop ?? "").toLowerCase() === "logo") add(v, 96, "declared logo");
        else if ((k === "og:image" || k === "og:image:url" || k === "twitter:image") && v && /logo/i.test(v)) add(v, 66, "preview picture");
        else if (k === "msapplication-tileimage") add(v, 52, "tile icon");
        else if (["og:site_name", "application-name", "apple-mobile-web-app-title"].includes(k) && v) names.push(v);
      }
      if (tag === "link") {
        const rel = (a.rel ?? "").toLowerCase(), n = sizeOf(a.sizes);
        if (rel.includes("apple-touch-icon")) add(a.href, 74 + (n >= 120 ? 2 : 0), "app icon");
        else if (/(^|\s)icon(\s|$)/.test(rel)) add(a.href, /svg/i.test(`${a.type ?? ""} ${a.href ?? ""}`) ? 72 : n >= 96 ? 70 : n >= 48 ? 56 : 40, "site icon");
        else if (rel === "manifest" && a.href) try { manifest = new URL(a.href, base).href; } catch { /* none */ }
        if ((a.itemprop ?? "").toLowerCase() === "logo") add(a.href, 96, "declared logo");
      }
      if (tag === "img" && imgs < 400) {
        imgs++; const src = [a["data-src"], a["data-lazy-src"], best(a.srcset ?? a["data-srcset"]), a.src].find((x) => x && !/^data:image\/(gif|svg\+xml)[^,]{0,40},.{0,300}$/i.test(x));
        const about = `${words} ${a.alt ?? ""} ${/^data:/i.test(src ?? "") ? "" : (src ?? "").split("/").pop()}`;
        const isLogo = here.logo || LOGO.test(about); const other = here.others || OTHERS.test(about);
        if ((a.itemprop ?? "").toLowerCase() === "logo") add(src, 98, "declared logo");
        else if (isLogo && !other) add(src, here.head ? 92 : up?.logo && imgs <= 3 ? 84 : imgs <= 3 ? 68 : 30, "logo on the page");
      }
    },
    ontext(t) { if (taking && text.length < 400_000) text += t; },
    onclosetag(tag) {
      if (tag === "svg" && inSvg) inSvg--;
      if (tag === "title" && taking === "title") { if (text.trim()) names.push(text.trim().slice(0, 300)); taking = null; }
      if (tag === "script" && taking === "json") { fromJson(text, add, names); taking = null; }
      if (VOID.has(tag)) return; const i = stack.map((x) => x.tag).lastIndexOf(tag); if (i >= 0) stack.length = i;
    },
  }, { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true });
  p.write(html); p.end();
  // Usual places, tried only after everything the page declares
  for (const [path, s] of [["/logo.svg", 36], ["/logo.png", 35], ["/apple-touch-icon.png", 34], ["/favicon.ico", 20]] as const) try { add(new URL(path, pageUrl).href, s, "usual place"); } catch { /* none */ }
  const once = new Map<string, Candidate>(); for (const c of found) { const o = once.get(c.url); if (!o || o.score < c.score) once.set(c.url, c); }
  return { candidates: [...once.values()].sort((a, b) => b.score - a.score), names: names.slice(0, 20), manifest };
}

/** The largest icons of a web app manifest. */
export function readManifest(json: string, url: string): Candidate[] {
  try {
    const icons = (JSON.parse(json) as { icons?: { src?: string; sizes?: string; purpose?: string }[] }).icons ?? [];
    return icons.filter((i) => i.src && !/^(maskable|monochrome)$/.test(i.purpose ?? "")).map((i) => ({ url: new URL(i.src!, url).href, n: sizeOf(i.sizes) })).filter((i) => i.n >= 96 && /^https?:/.test(i.url)).sort((a, b) => b.n - a.n).slice(0, 2).map((i) => ({ url: i.url, score: 71, kind: "app icon" }));
  } catch { return []; }
}

/** What robots.txt says about one path, for every program ("*") or for ours by name. The longest rule wins. */
export function robotsAllow(txt: string, path: string): boolean {
  const groups: { agents: string[]; rules: [boolean, string][] }[] = []; let open = false;
  for (const line of txt.split(/\r?\n/)) {
    const m = /^\s*(user-agent|allow|disallow)\s*:\s*([^#]*)/i.exec(line); if (!m) continue; const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === "user-agent") { if (!open) groups.push({ agents: [], rules: [] }); groups[groups.length - 1].agents.push(v.toLowerCase()); open = true; } else { open = false; if (groups.length && v) groups[groups.length - 1].rules.push([k === "allow", v]); }
  }
  const own = groups.filter((g) => g.agents.some((a) => a.includes("sampbidx"))); const rules = (own.length ? own : groups.filter((g) => g.agents.includes("*"))).flatMap((g) => g.rules);
  // Plain comparison instead of a regular expression made from foreign text
  const hits = (rule: string) => { const end = rule.endsWith("$"); const parts = (end ? rule.slice(0, -1) : rule).split("*"); let at = 0; for (let i = 0; i < parts.length; i++) { const x = i === 0 ? (path.startsWith(parts[0]) ? 0 : -1) : path.indexOf(parts[i], at); if (x < 0) return false; at = x + parts[i].length; } return !end || at === path.length || parts[parts.length - 1] === ""; };
  let win: [boolean, string] = [true, ""]; for (const r of rules) if (hits(r[1]) && (r[1].length > win[1].length || (r[1].length === win[1].length && r[0]))) win = r;
  return win[0];
}
