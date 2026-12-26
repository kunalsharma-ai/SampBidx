import { BadRequestException } from "@nestjs/common";
import { lookup as dnsLookup } from "dns";
import http from "http";
import https from "https";
import { BlockList, isIP, type LookupFunction } from "net";
import { brotliDecompressSync, gunzipSync, inflateSync } from "zlib";

const blocked = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]] as const) blocked.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 128], ["::1", 128], ["64:ff9b::", 96], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["2001:db8::", 32], ["2002::", 16]] as const) blocked.addSubnet(net, bits, "ipv6");

/** True for private, local, reserved and multicast addresses, including IPv4 written inside IPv6. */
export function isInternalAddress(ip: string): boolean {
  const v = isIP(ip);
  if (!v) return true;
  // BlockList also matches ::ffff:a.b.c.d against the IPv4 ranges
  return blocked.check(ip, v === 4 ? "ipv4" : "ipv6");
}

const allowPrivate = () => process.env.INTEGRATIONS_ALLOW_PRIVATE === "true";
const bad = (message: string) => new BadRequestException({ message, fields: [{ path: "url", message }] });

/** `http` also accepts plain http, for public pages that carry no secret. */
export function checkPullUrl(raw: string, http = process.env.INTEGRATIONS_ALLOW_HTTP === "true"): URL {
  let url: URL;
  try { url = new URL(raw); } catch { throw bad("Enter a valid web address"); }
  if (url.protocol !== "https:" && !(http && url.protocol === "http:")) throw bad("The address must start with https://");
  if (url.username || url.password) throw bad("Do not put a password in the address. Use the key header.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!allowPrivate() && (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local") || (isIP(host) && isInternalAddress(host)))) throw bad("Internal network addresses are not allowed");
  return url;
}

/** Checks the address the connection is really made to, so a host cannot change its address after the check. */
const guardedLookup: LookupFunction = (host, options, cb) => {
  dnsLookup(host, { ...options, all: true }, (err, list) => {
    if (err) return cb(err, "", 0);
    if (!allowPrivate() && list.some((a) => isInternalAddress(a.address))) return cb(Object.assign(new Error("Internal network addresses are not allowed"), { code: "EBLOCKED" }), "", 0);
    if (options.all) (cb as unknown as (e: null, l: typeof list) => void)(null, list);
    else cb(null, list[0].address, list[0].family);
  });
};

/** GET with every protection: no redirects, a time limit and a size limit. `who` names the other side in messages. */
export function fetchBytes(raw: string, headers: Record<string, string>, maxBytes: number, timeoutMs = 30_000, who = "The server"): Promise<{ data: Buffer; mime: string | null }> {
  const url = checkPullUrl(raw);
  return new Promise((resolve, reject) => {
    const req = (url.protocol === "https:" ? https : http).request(url, { method: "GET", headers: { accept: "*/*", "user-agent": "SampBidX", ...headers }, lookup: guardedLookup, agent: false }, (res) => {
      const status = res.statusCode ?? 0;
      const stop = (m: string) => { req.destroy(); reject(new Error(m)); };
      if (status >= 300 && status < 400) return stop("The address redirects elsewhere. Enter the final address.");
      if (status !== 200) return stop(`${who} answered HTTP ${status}`);
      const chunks: Buffer[] = []; let size = 0;
      res.on("data", (c: Buffer) => { size += c.length; if (size > maxBytes) stop("The answer is too large"); else chunks.push(c); });
      res.on("error", reject);
      res.on("end", () => resolve({ data: Buffer.concat(chunks), mime: res.headers["content-type"]?.split(";")[0].trim() || null }));
    });
    const timer = setTimeout(() => { req.destroy(); reject(new Error(`${who} did not answer within ${Math.round(timeoutMs / 1000)} seconds`)); }, timeoutMs);
    req.on("close", () => clearTimeout(timer));
    req.on("error", reject);
    req.end();
  });
}

/** The same for an address that answers with JSON. */
export async function fetchJson(raw: string, headers: Record<string, string>, maxBytes: number, timeoutMs = 30_000): Promise<unknown> {
  const { data } = await fetchBytes(raw, { accept: "application/json", ...headers }, maxBytes, timeoutMs, "The form's server");
  try { return JSON.parse(data.toString("utf8")); } catch { throw new Error("The form's server did not answer with JSON"); }
}

export interface WebAnswer { data: Buffer; mime: string; url: string }
const unpack = (b: Buffer, how: string | undefined, max: number) => (how === "gzip" || how === "x-gzip" ? gunzipSync(b, { maxOutputLength: max }) : how === "br" ? brotliDecompressSync(b, { maxOutputLength: max }) : how === "deflate" ? inflateSync(b, { maxOutputLength: max }) : b);

/**
 * Reads one public page or picture of a website. Every hop of a redirect is checked like the first address: http or https on
 * the usual ports, no password, and never an internal address, looked up at the moment of the connection.
 */
export async function fetchPublic(raw: string, o: { accept: string; maxBytes: number; /** Moment everything must be finished */ until: number; timeoutMs?: number; hops?: number }): Promise<WebAnswer> {
  let next = raw;
  for (let hop = 0; hop <= (o.hops ?? 4); hop++) {
    const url = checkPullUrl(next, true);
    if (!allowPrivate() && url.port) throw new Error("Only the usual web ports are read");
    const left = Math.min(o.timeoutMs ?? 8_000, o.until - Date.now()); if (left <= 0) throw new Error("The website took too long to answer");
    const r = await new Promise<WebAnswer | string>((resolve, reject) => {
      const req = (url.protocol === "https:" ? https : http).request(url, { method: "GET", headers: { accept: o.accept, "accept-encoding": "gzip, br", "accept-language": "en,*;q=0.5", "user-agent": "Mozilla/5.0 (compatible; SampBidxLogo/1.0)" }, lookup: guardedLookup, agent: false }, (res) => {
        const status = res.statusCode ?? 0; const to = res.headers.location;
        const stop = (e: Error) => { req.destroy(); reject(e); };
        if (status >= 300 && status < 400 && to) { req.destroy(); try { return resolve(new URL(to, url).href); } catch { return reject(new Error("The website redirects to an address that cannot be read")); } }
        if (status !== 200) return stop(Object.assign(new Error(`The website answered HTTP ${status}`), { status }));
        const chunks: Buffer[] = []; let size = 0;
        res.on("data", (c: Buffer) => { size += c.length; if (size > o.maxBytes) stop(new Error("The answer is too large")); else chunks.push(c); });
        res.on("error", reject);
        res.on("end", () => { try { resolve({ data: unpack(Buffer.concat(chunks), res.headers["content-encoding"]?.trim().toLowerCase(), o.maxBytes * 2), mime: (res.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase(), url: url.href }); } catch { reject(new Error("The answer could not be unpacked")); } });
      });
      const timer = setTimeout(() => { req.destroy(); reject(new Error("The website took too long to answer")); }, left);
      req.on("close", () => clearTimeout(timer)); req.on("error", reject); req.end();
    });
    if (typeof r !== "string") return r;
    next = r;
  }
  throw new Error("The website redirects too often");
}
