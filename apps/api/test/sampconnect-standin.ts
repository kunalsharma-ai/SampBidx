import { createServer, type Server } from "http";
import type { AddressInfo } from "net";

/**
 * A stand-in SampConnect for tests: the partner API, the launch route and a small page that behaves like the embedded app.
 * Paths, bodies and errors follow SampConnect's own code (packages/contracts/src/partner.ts).
 */
export interface Org { tenantId: string; name: string; status: string; owner: string; key: string; plan?: Record<string, unknown>; people: Map<string, Record<string, any>> }

export async function startStandIn(port = 0) {
  const s = {
    url: "", base: "", server: null as unknown as Server,
    partnerKey: "pk_sampbidx_0123456789", product: "sampbidx", origins: ["https://bids.example.com"], webUrl: null as string | null,
    /** Set to answer every call with this */
    down: null as null | { status: number; code: string; message: string; details?: unknown },
    orgProblem: null as null | { status: number; code: string; message: string; details?: unknown },
    planRoute: true, knowsMode: true, prefix: "/api", loseKeyOnce: false,
    unverified: new Set<string>(),
    orgs: new Map<string, Org>(), signedOut: [] as string[],
    hits: [] as { method: string; path: string; body: any; auth: string }[],
    of: (path: RegExp, method?: string) => s.hits.filter((h) => path.test(h.path) && (!method || h.method === method)),
    stop: () => new Promise<void>((r) => { s.server.closeAllConnections(); s.server.close(() => r()); }),
  };
  let n = 0;
  s.server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const path = (req.url ?? "").split("?")[0], body = raw ? JSON.parse(raw) : {}, method = req.method ?? "", auth = (req.headers.authorization ?? "").slice(7);
      const send = (status: number, x: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(x)); };
      const fail = (status: number, code: string, message: string, details?: unknown) => send(status, { error: { code, message, details } });
      if (path === "/launch") { res.writeHead(200, { "content-type": "text/html" }); return res.end(PAGE); }
      s.hits.push({ method, path, body, auth });
      if (s.down) return fail(s.down.status, s.down.code, s.down.message, s.down.details);
      const nest = () => send(404, { message: `Cannot ${method} ${path}`, error: "Not Found", statusCode: 404 });
      if (!path.startsWith(`${s.prefix}/v1/`)) return nest();
      const p = path.slice(s.prefix.length);

      if (p.startsWith("/v1/partner/")) {
        if (auth !== s.partnerKey) return fail(401, "UNAUTHENTICATED", "Invalid or revoked partner key");
        if (p === "/v1/partner/me") return send(200, { partnerId: "p1", product: s.product, name: "SampBidx", origins: s.origins, orgCount: s.orgs.size, webUrl: s.webUrl ?? s.url });
        const [, id, rest = ""] = /^\/v1\/partner\/orgs\/([^/]+)(.*)$/.exec(p) ?? [];
        const org = s.orgs.get(id ?? "");
        if (method === "PUT" && id && !rest) {
          if (s.orgProblem) return fail(s.orgProblem.status, s.orgProblem.code, s.orgProblem.message, s.orgProblem.details);
          const created = !org, o = org ?? { tenantId: `sc-${++n}`, name: "", status: "", owner: "", key: "", people: new Map() };
          Object.assign(o, { name: body.name, status: body.status, owner: body.owner.externalUserId });
          const issue = created || body.issueModuleKey;
          if (issue) o.key = `sk_sampbidx_${o.tenantId}_${++n}`;
          s.orgs.set(id, o);
          if (s.loseKeyOnce && created) { s.loseKeyOnce = false; return req.socket.destroy(); }
          return send(200, { externalOrgId: id, tenantId: o.tenantId, slug: "x", name: o.name, status: o.status, created, ownerUserId: "u", moduleKey: issue ? { connectApiKey: o.key, signingSecret: "whsec_0123456789abcdefghij" } : null });
        }
        if (!org) return fail(404, "NOT_FOUND", "Organization not found");
        if (method === "PUT" && rest === "/plan") { if (!s.planRoute) return nest(); org.plan = body; return send(200, { stage: "active", access: "full", endsAt: body.endsAt }); }
        if (method === "PUT" && rest === "/people") {
          if (body.people.length > 100 || body.people.some((x: { email: string }) => !/^\S+@\S+\.\S+$/.test(x.email))) return fail(400, "VALIDATION_FAILED", "Request validation failed");
          return send(200, { results: body.people.map((x: Record<string, any>) => {
            if (s.unverified.has(x.email)) return { externalUserId: x.externalUserId, userId: null, outcome: "failed", error: "This email already has a SampConnect account and the email is not verified yet." };
            const had = org.people.has(x.externalUserId);
            org.people.set(x.externalUserId, x);
            return { externalUserId: x.externalUserId, userId: `sc-${x.externalUserId}`, outcome: x.status !== "active" ? "deactivated" : had ? "updated" : "created", error: null };
          }) });
        }
        const out = /^\/people\/([^/]+)\/sign-out$/.exec(rest);
        if (out) { s.signedOut.push(decodeURIComponent(out[1])); return send(200, { externalUserId: out[1], ended: 1 }); }
        return nest();
      }
      const org = [...s.orgs.values()].find((o) => o.key && o.key === auth);
      if (!org) return fail(401, "UNAUTHENTICATED", "Invalid or revoked Connect API key");
      if (p === "/v1/integration/me") return send(200, { module: "sampbidx", moduleName: "SampBidX", tenantId: org.tenantId, tenantName: org.name });
      if (p === "/v1/integration/launch") {
        if (body.mode && !s.knowsMode) return fail(400, "VALIDATION_FAILED", "Unrecognized key: mode");
        if (org.people.get(body.user.externalUserId)?.status !== "active") return fail(404, "NOT_FOUND", "Connect user for this person not found");
        const who = body.withUser ? `&with=${encodeURIComponent(org.people.get(body.withUser.externalUserId)?.name ?? "")}` : "";
        return send(201, { code: `c${++n}`, expiresAt: new Date(Date.now() + 60_000).toISOString(), userId: "u", url: `${s.webUrl ?? s.url}/launch#code=c${n}&u=u${who}${body.view === "embed" ? "&embed=1" : ""}` });
      }
      return nest();
    });
  });
  await new Promise<void>((r) => s.server.listen(port, "127.0.0.1", () => r()));
  s.url = `http://127.0.0.1:${(s.server.address() as AddressInfo).port}`;
  s.base = `${s.url}${s.prefix}`;
  return s;
}

/** The embedded app, as far as our page can notice it. `window.say(message)` lets a test speak as SampConnect. */
const PAGE = `<!doctype html><meta charset="utf-8"><title>SampConnect</title>
<style>body{font:14px system-ui;margin:0;background:#f8fafc;color:#0f172a}header{padding:14px 16px;background:#fff;border-bottom:1px solid #e2e8f0;font-weight:600}li{padding:12px 16px;border-bottom:1px solid #e2e8f0;list-style:none}ul{margin:0;padding:0}small{color:#64748b;display:block}</style>
<header>Messages</header><ul><li>Bid team<small>Stand-in page for tests</small></li><li id="with" hidden></li></ul><p id="got" style="padding:0 16px;color:#64748b"></p>
<script>
const h = new URLSearchParams(location.hash.slice(1)); history.replaceState(null, "", location.pathname);
window.got = []; window.code = h.get("code");
if (h.get("with")) { const w = document.getElementById("with"); w.hidden = false; w.textContent = "Chat with " + h.get("with"); }
window.say = (m) => parent.postMessage(m, "*");
addEventListener("message", (e) => { if (e.source !== parent) return; got.push(e.data); });
if (h.get("embed") && !window.name.includes("silent")) setTimeout(() => say({ type: "sampconnect:ready" }), 50);
</script>`;
