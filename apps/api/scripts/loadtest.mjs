// Load test: signs in, then hits read-heavy endpoints with C concurrent clients for D seconds each.
// Usage: node scripts/loadtest.mjs <base-url[,base-url...]> <email> <password> [concurrency=50] [seconds=15]
// Several base URLs (one per API instance) are used round-robin, like a load balancer would.
import http from "node:http";
const [bases = "http://localhost:4000/api", email, password, C = "50", D = "15"] = process.argv.slice(2);
const list = bases.split(","); let rr = 0; const base = list[0];
const conc = Number(C), secs = Number(D);
const agent = new http.Agent({ keepAlive: true, maxSockets: conc });
function req(method, path, body, cookie) {
  return new Promise((resolve) => {
    const u = new URL(list[rr++ % list.length] + path); const t0 = performance.now();
    const r = http.request(u, { method, agent, headers: { "content-type": "application/json", "x-sbx-csrf": "1", ...(cookie ? { cookie } : {}) } }, (res) => {
      let n = 0; res.on("data", (d) => (n += d.length)); res.on("end", () => resolve({ status: res.statusCode, ms: performance.now() - t0, bytes: n, cookie: res.headers["set-cookie"]?.[0]?.split(";")[0] }));
    });
    r.on("error", () => resolve({ status: 0, ms: performance.now() - t0, bytes: 0 }));
    if (body) r.write(JSON.stringify(body)); r.end();
  });
}
const pct = (a, p) => a[Math.min(a.length - 1, Math.floor(a.length * p))];
const login = await req("POST", "/auth/login", { email, password });
if (!login.cookie) { console.error("login failed", login.status); process.exit(1); }
const cookie = login.cookie;
const bids = await new Promise((res) => http.get(new URL(base + "/bids"), { headers: { cookie } }, (r) => { let s = ""; r.on("data", (d) => (s += d)); r.on("end", () => res(JSON.parse(s))); }));
const one = bids[0].id;
const targets = [["GET", "/auth/me"], ["GET", "/dashboard"], ["GET", "/bids"], ["GET", `/bids/${one}`], ["GET", "/rfqs"], ["GET", "/notifications"], ["GET", "/fx/rates"], ["POST", "/reports/run", { key: "pending" }]];
console.log(`| Endpoint | Requests | Req/s | p50 ms | p95 ms | p99 ms | Errors |`);
console.log(`|---|---|---|---|---|---|---|`);
for (const [m, p, body] of targets) {
  const lat = []; let errors = 0; const until = Date.now() + secs * 1000;
  await Promise.all(Array.from({ length: conc }, async () => { while (Date.now() < until) { const r = await req(m, p, body, cookie); lat.push(r.ms); if (r.status < 200 || r.status >= 300) errors++; } }));
  lat.sort((a, b) => a - b);
  console.log(`| ${m} ${p.replace(one, ":id")} | ${lat.length} | ${(lat.length / secs).toFixed(0)} | ${pct(lat, 0.5).toFixed(0)} | ${pct(lat, 0.95).toFixed(0)} | ${pct(lat, 0.99).toFixed(0)} | ${errors} |`);
}
agent.destroy();
