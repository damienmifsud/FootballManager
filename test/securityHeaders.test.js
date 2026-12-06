import { describe, it, expect } from "vitest";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import { modifyRouteRegex } from "next/dist/lib/redirect-status";

// The headers next.config.js puts on everything the app answers. Render's
// edge answers footballmgr.au itself (its redirect to www) and every
// plain-HTTP request without reaching the app, so those are not covered here.
describe("Strict-Transport-Security", () => {
  const config = async () => (await import("@/next.config.js")).default;

  // A year, and no more than that: includeSubDomains would bind every
  // subdomain to HTTPS for the same year, and preload puts the domain in the
  // browsers' own list for months. Both are hard to undo, so adding either
  // is a decision for the owner (next.config.js says why), not a tidy-up.
  it("is sent for a year, for the address it came from only, and is not offered for preloading", async () => {
    expect(await (await config()).headers()).toEqual([
      { source: "/:path*", headers: [{ key: "Strict-Transport-Security", value: "max-age=31536000" }] }
    ]);
  });

  // Matched the way Next matches a headers() source (its router-utils/
  // filesystem.js buildCustomRoute): strict, case-insensitive, with an
  // optional trailing slash added, which is how "/" itself is covered.
  it("covers every path: pages, sign-in, the API, the manifest, the icons and Next's own files", async () => {
    const [{ source }] = await (await config()).headers();
    const matches = getPathMatch(source, { strict: true, removeUnnamedParams: true, regexModifier: (re) => modifyRouteRegex(re) });
    for (const path of [
      "/", "/login", "/teams", "/admin", "/league", "/api/auth/session", "/api/data",
      "/api/auth/callback/google", "/api/calendar", "/api/sync", "/manifest.webmanifest",
      "/icons/icon-192.png", "/icons/apple-180.png", "/favicon.ico", "/_next/static/chunks/main.js",
      "/LOGIN", "/no/such/page"
    ]) expect(matches(path), path).not.toBe(false);
  });

  it("leaves the rest of next.config.js as it was", async () => {
    const { headers, ...rest } = await config();
    expect(typeof headers).toBe("function");
    expect(rest).toEqual({ reactStrictMode: true, htmlLimitedBots: /.*/ });
  });
});
