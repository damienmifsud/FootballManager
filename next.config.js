/** @type {import('next').NextConfig} */
module.exports = {
  reactStrictMode: true,
  // pdf.js reads an emailed plan's words on the server (lib/pdfText.js). It
  // loads its worker file by itself at run time, so it is left as it is in
  // node_modules, and the self-contained build is told to take all of it.
  serverExternalPackages: ["pdfjs-dist"],
  outputFileTracingIncludes: { "/api/session-plan/inbox": ["./node_modules/pdfjs-dist/legacy/build/*.mjs"], "/api/session-plan/inbox/notify": ["./node_modules/pdfjs-dist/legacy/build/*.mjs"], "/api/sync": ["./node_modules/pdfjs-dist/legacy/build/*.mjs"] },
  // Azure App Service (the development site, .github/workflows/azure-dev.yml)
  // runs a self-contained build: .next/standalone holds server.js and only
  // the node_modules the site uses, so the upload is small and starts fast.
  // Render and local builds are unchanged.
  ...(process.env.NEXT_STANDALONE === "1" ? { output: "standalone" } : {}),
  // Every browser gets the page's title, manifest link and icon tags inside
  // <head>, in the first HTML. Left alone, Next promises that only to the
  // crawlers on its own list: for everyone else it may stream them into
  // <body> instead (it did for phones on /login and /teams), where a phone
  // doesn't look when the site is added to its home screen. The cost is that
  // a page waits for its tags before it starts, so keep what they wait for
  // quick (app/layout.jsx: the request's address, nothing fetched).
  htmlLimitedBots: /.*/,
  // Strict-Transport-Security on everything the app answers, the middleware's
  // redirects and 401s included: once a browser has seen it over HTTPS, it
  // goes straight to https:// for that address for a year, and never sends a
  // plain-HTTP request (sign-in included) that someone on the network could
  // answer instead. Browsers ignore it on plain HTTP, so local `next dev` on
  // http://localhost is unaffected.
  //
  // Deliberately without includeSubDomains or preload, both hard to undo:
  // includeSubDomains would make every subdomain of the address HTTPS-only
  // for a year, and preload writes footballmgr.au into the browsers' built-in
  // list for months. Both matter only on footballmgr.au itself, which the app
  // never answers: Render's edge redirects it to www before the app sees it.
  // Add them only when every footballmgr.au subdomain is known to be
  // HTTPS-only for good.
  async headers() {
    return [
      { source: "/:path*", headers: [{ key: "Strict-Transport-Security", value: "max-age=31536000" }] },
      // The page where a person lets an AI assistant act for them, and
      // /connect, where personal tokens are shown: never inside another
      // site's frame, so no one can dress them up and trick a click.
      { source: "/oauth/:path*", headers: [{ key: "X-Frame-Options", value: "DENY" }, { key: "Content-Security-Policy", value: "frame-ancestors 'none'" }, { key: "Referrer-Policy", value: "same-origin" }] },
      { source: "/connect", headers: [{ key: "X-Frame-Options", value: "DENY" }, { key: "Content-Security-Policy", value: "frame-ancestors 'none'" }, { key: "Referrer-Policy", value: "same-origin" }] }
    ];
  }
};
