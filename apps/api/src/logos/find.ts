import { BadRequestException } from "@nestjs/common";
import { guessSites, namesCompany } from "@sampbidx/core";
import { fetchPublic, type WebAnswer } from "../onboarding/safe-fetch";
import { readManifest, readPage, robotsAllow, type Candidate, type PageFacts } from "./page";
import { drawLogo, type Picture } from "./picture";

/** How a request is made. Tests replace it. */
export type Get = (url: string, accept: string, maxBytes: number) => Promise<WebAnswer>;
export type Found = { state: "FOUND"; picture: Picture; from: string; kind: string } | { state: "NOT_FOUND"; note: string } | { state: "FAILED"; note: string };
const TOTAL_MS = 30_000, PAGE = 3_000_000, PICTURE = 4_000_000, MAX_PICTURES = 8;

/** One look at one website: everything has to be finished within half a minute. */
export const webGet = (): Get => { const until = Date.now() + TOTAL_MS; return (url, accept, maxBytes) => fetchPublic(url, { accept, maxBytes, until }); };
const HTML = "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1", IMAGE = "image/avif,image/webp,image/svg+xml,image/png,image/*;q=0.8,*/*;q=0.1";

/** A sentence for the person; never an address inside our network or a technical code. */
function plain(e: unknown): string {
  const x = e as { code?: string; message?: string; status?: number };
  if (e instanceof BadRequestException || x?.code === "EBLOCKED" || /Internal network/.test(x?.message ?? "")) return "This address is not a public website";
  if (x?.status === 401 || x?.status === 403 || x?.status === 429) return "The website does not let programs read it";
  if (x?.status) return `The website answered HTTP ${x.status}`;
  if (x?.code === "ENOTFOUND" || x?.code === "EAI_AGAIN" || x?.code === "ENODATA") return "The website address does not exist or cannot be found";
  if (/too long/.test(x?.message ?? "")) return "The website took too long to answer";
  if (/CERT|SSL|TLS|certificate/i.test(`${x?.code} ${x?.message}`)) return "The website's security certificate is not valid";
  return /^The (website|answer)|^Only the usual/.test(x?.message ?? "") ? x.message! : "The website did not answer";
}

/** Opens the page; an address without "www." or without https gets a second chance. */
async function openPage(raw: string, get: Get): Promise<{ page: WebAnswer; robots: (url: string) => Promise<boolean> }> {
  const u = new URL(raw); const tries = [u.href];
  if (!/^www\./.test(u.hostname) && u.hostname.split(".").length <= 3 && !/^[\d.]+$/.test(u.hostname)) { const w = new URL(u.href); w.hostname = `www.${u.hostname}`; tries.push(w.href); }
  if (u.protocol === "https:") { const p = new URL(u.href); p.protocol = "http:"; tries.push(p.href); }
  if (u.pathname !== "/") tries.push(`${u.origin}/`);
  const books = new Map<string, Promise<string>>();
  const robots = async (url: string) => { const x = new URL(url); if (!books.has(x.origin)) books.set(x.origin, get(`${x.origin}/robots.txt`, "text/plain", 500_000).then((r) => (/html/.test(r.mime) ? "" : r.data.toString("utf8"))).catch(() => "")); return robotsAllow(await books.get(x.origin)!, x.pathname + x.search); };
  let first: unknown;
  for (const t of tries) try {
    const page = await get(t, HTML, PAGE);
    if (!(await robots(page.url))) throw Object.assign(new Error("The website asks programs not to read it"), { closed: true });
    return { page, robots };
  } catch (e) { first ??= e; if ((e as { closed?: boolean }).closed || ((e as { status?: number }).status && ![404, 410].includes((e as { status: number }).status)) || (e as { code?: string }).code === "EBLOCKED" || /Internal network/.test((e as Error).message)) throw e; }
  throw first;
}

async function pictures(list: Candidate[], get: Get, robots: (url: string) => Promise<boolean>): Promise<Found> {
  let best: { p: Picture; c: Candidate; score: number } | null = null; let tried = 0;
  for (const c of list) {
    if (best && best.score >= c.score) break; if (tried >= MAX_PICTURES) break;
    try {
      let data: Buffer;
      if (c.url.startsWith("data:")) { const m = /^data:image\/[\w.+-]+((?:;[\w=-]+)*),(.*)$/is.exec(c.url); if (!m) continue; data = /;base64/i.test(m[1]) ? Buffer.from(m[2], "base64") : Buffer.from(decodeURIComponent(m[2])); }
      else { if (!(await robots(c.url))) continue; tried++; const r = await get(c.url, IMAGE, PICTURE); if (/^text\/html/.test(r.mime)) continue; data = r.data; }
      const p = await drawLogo(data); if (!p) continue; const score = c.score - p.minus; if (!best || score > best.score) best = { p, c, score };
    } catch { /* the next one may work */ }
  }
  return best ? { state: "FOUND", picture: best.p, from: best.c.url.startsWith("data:") ? "inside the page" : best.c.url.slice(0, 1000), kind: best.c.kind } : { state: "NOT_FOUND", note: "The website shows no usable logo" };
}

/** Reads the logo a website declares. */
export async function findLogo(site: string, get: Get = webGet()): Promise<Found> {
  try {
    const { page, robots } = await openPage(site, get);
    // The address may already be the picture
    if (/^image\//.test(page.mime)) { const p = await drawLogo(page.data); return p ? { state: "FOUND", picture: p, from: page.url, kind: "picture" } : { state: "NOT_FOUND", note: "The website shows no usable logo" }; }
    const facts = readPage(page.data.toString("utf8"), page.url); let list = facts.candidates;
    if (facts.manifest && (list[0]?.score ?? 0) < 90) try { const m = await get(facts.manifest, "application/json", 300_000); list = [...list, ...readManifest(m.data.toString("utf8"), m.url)].sort((a, b) => b.score - a.score); } catch { /* no manifest */ }
    return await pictures(list, get, robots);
  } catch (e) { return { state: "FAILED", note: plain(e) }; }
}

/** Looks for a website that carries exactly this company name. It is only proposed: a person confirms it. */
export async function suggestSite(name: string, country: string | null, get: Get = webGet()): Promise<string | null> {
  for (const g of guessSites(name, country)) try {
    const { page } = await openPage(g, get); const f: PageFacts = readPage(page.data.toString("utf8"), page.url);
    if (namesCompany(f.names, name)) return new URL(page.url).origin;
  } catch { /* nobody there */ }
  return null;
}
