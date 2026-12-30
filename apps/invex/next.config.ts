import type { NextConfig } from "next";

const production = process.env.NODE_ENV === "production";

// Next's hydration and inline styles require inline content. Restrict external
// origins to the Turnstile widget and the private R2 upload endpoint.
const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' https://challenges.cloudflare.com https://*.r2.cloudflarestorage.com",
  "frame-src https://challenges.cloudflare.com",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "upgrade-insecure-requests",
].join("; ");

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["tesseract.js", "pdfjs-dist", "@napi-rs/canvas"],
  outputFileTracingIncludes: {
    "/api/invoices/convert-heic": ["./lib/heic-conversion-worker.cjs", "./node_modules/heic-decode/**/*", "./node_modules/libheif-js/**/*", "./node_modules/@napi-rs/**/*", "./node_modules/sharp/**/*", "./node_modules/@img/**/*"],
    "/api/invoices/extract": ["./node_modules/tesseract.js/**/*", "./node_modules/tesseract.js-core/**/*", "./node_modules/@tesseract.js-data/spa/4.0.0/*", "./node_modules/pdfjs-dist/legacy/build/*", "./node_modules/@napi-rs/**/*", "./node_modules/sharp/**/*", "./node_modules/@img/**/*"]
  },
  poweredByHeader: false,
  turbopack: { root: process.cwd() },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=()" },
        ...(production ? [
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
        ] : []),
      ],
    }];
  },
};

export default nextConfig;
