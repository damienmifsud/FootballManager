// Where sign-in's one-time check cookies are kept.
//
// Sign-in can start on any footballmgr.au address (www.footballmgr.au, or a
// club's own, olympicfc.footballmgr.au), but Google and Microsoft always send
// the person back to AUTH_URL's address, where it finishes. Starting it leaves
// a one-time check (PKCE, state, nonce) in a cookie that finishing it must
// read. Kept by default for the address that started it only, a sign-in begun
// on www came back to olympicfc without it and failed. So when AUTH_URL is a
// footballmgr.au address, those three are kept for the whole domain.
//
// Nothing else moves: the session cookie stays with the address where sign-in
// finished, as before, so no one is signed out by this and signing out works
// as it did. The CSRF cookie keeps its __Host- name, which can't be shared.
// The check cookies are encrypted with AUTH_SECRET and last 15 minutes.
//
// Any other AUTH_URL (a development site on onrender.com, localhost) leaves
// Auth.js's defaults alone. onrender.com could not be shared anyway: browsers
// refuse a cookie for a domain on the public suffix list.
import { SITE_DOMAIN } from "@/lib/siteIdentity";

export const CHECK_COOKIES = ["pkceCodeVerifier", "state", "nonce"];

// The domain to keep the check cookies for, or null for Auth.js's default
// (the address that set them). Only an https AUTH_URL at footballmgr.au or
// one of its subdomains qualifies.
export function checkCookieDomain(env = process.env) {
  const raw = String(env?.AUTH_URL || env?.NEXTAUTH_URL || "").trim();
  if (!raw) return null;
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  return host === SITE_DOMAIN || host.endsWith("." + SITE_DOMAIN) ? SITE_DOMAIN : null;
}

// The `cookies` entry for the Auth.js config: deep-merged over its defaults,
// so only the domain of the three check cookies changes. Empty otherwise.
export function checkCookies(env = process.env) {
  const domain = checkCookieDomain(env);
  if (!domain) return {};
  return Object.fromEntries(CHECK_COOKIES.map((key) => [key, { options: { domain } }]));
}
