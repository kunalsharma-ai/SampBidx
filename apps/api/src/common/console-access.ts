import { isIP } from "node:net";

/**
 * Optional network restriction for the Console Admin (CONSOLE_ALLOWED_IPS, comma separated
 * addresses or IPv4 CIDR ranges). Empty means no restriction beyond the separate Console URL.
 */
function v4(ip: string) {
  return ip.split(".").reduce((a, o) => (a << 8) + Number(o), 0) >>> 0;
}

export function consoleIpAllowed(ipRaw: string | undefined, list = process.env.CONSOLE_ALLOWED_IPS ?? ""): boolean {
  const rules = list.split(",").map((s) => s.trim()).filter(Boolean);
  if (!rules.length) return true;
  if (!ipRaw) return false;
  const ip = ipRaw.startsWith("::ffff:") ? ipRaw.slice(7) : ipRaw;
  return rules.some((r) => {
    if (!r.includes("/")) return r === ip;
    const [base, bitsRaw] = r.split("/");
    const bits = Number(bitsRaw);
    if (isIP(base) !== 4 || isIP(ip) !== 4 || !(bits >= 0 && bits <= 32)) return false;
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (v4(base) & mask) === (v4(ip) & mask);
  });
}
