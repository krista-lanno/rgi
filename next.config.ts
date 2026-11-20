import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  poweredByHeader: false,
  // Ship SQL migrations with serverless functions (used when AUTO_MIGRATE=true or with PGlite).
  outputFileTracingIncludes: { "/**/*": ["./drizzle/**/*"] },
};

export default nextConfig;
