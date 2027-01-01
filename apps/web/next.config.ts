import type { NextConfig } from "next";
import { join } from "node:path";

const api = process.env.API_URL ?? "http://localhost:4000";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ["@sampbidx/core"],
  // Every form field gets its name in the feature registry, so that the Console Admin can hide, lock and rename it (docs/FEATURE-CONTROL.md)
  turbopack: { rules: { "*.tsx": { condition: { not: "foreign" }, loaders: [join(process.cwd(), "..", "..", "packages", "core", "registry", "field-loader.cjs")] } } },
  // Docker builds set NEXT_STANDALONE=1 to get a self-contained server (see Dockerfile).
  ...(process.env.NEXT_STANDALONE === "1" ? { output: "standalone" as const, outputFileTracingRoot: join(process.cwd(), "..", "..") } : {}),
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${api}/api/:path*` },
      // One-click opening from SampConnect: both addresses are answered by the API (docs/integrations/SAMPCONNECT-OPEN.md)
      ...["/sampconnect/open", "/sampconnect/open/finish"].map((source) => ({ source, destination: `${api}/api${source}` })),
    ];
  },
  /** The separate workspaces became one application. Bookmarks and links in old e-mails keep working. */
  async redirects() {
    return ["super", "manager", "exec"].flatMap((old) => [
      { source: `/${old}/workspaces`, destination: "/app/teams", permanent: false },
      { source: `/${old}/:path*`, destination: "/app/:path*", permanent: false },
    ]);
  },
  async headers() {
    return [
      // Only the shared onboarding form may stand inside another website (its embed code). It has no signed-in session to abuse.
      { source: "/((?!f/).*)", headers: [{ key: "X-Frame-Options", value: "DENY" }] },
      { source: "/site/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }] },
      { source: "/art/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=2592000" }] },
      {
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        // Permissions-Policy and frame-src are set in proxy.ts, in one place
      ],
      },
      { source: "/sampconnect/:path*", headers: [{ key: "Referrer-Policy", value: "no-referrer" }, { key: "Cache-Control", value: "no-store" }] },
    ];
  },
};
export default nextConfig;
