import { BadRequestException } from "@nestjs/common";
import { lookup as dnsLookup } from "dns";
import http from "http";
import https from "https";
import { BlockList, isIP, type LookupFunction } from "net";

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

export function checkPullUrl(raw: string): URL {
  let url: URL;
  try { url = new URL(raw); } catch { throw bad("Enter a valid web address"); }
  if (url.protocol !== "https:" && !(process.env.INTEGRATIONS_ALLOW_HTTP === "true" && url.protocol === "http:")) throw bad("The address must start with https://");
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
