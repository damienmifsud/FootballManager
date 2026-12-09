// Full Auth.js instance (Node runtime). Adds the Upstash adapter so the
// magic-link (Resend) provider can store verification tokens. Google/Microsoft
// work with JWT sessions and don't require the adapter.
//
// Apple is here too, not in auth.config.js: its client secret is made from a
// key with node:crypto (lib/appleSignIn.js), which edge middleware can't run.
// Middleware only reads the session, so it doesn't need the provider.
//
// The Resend (email) provider MUST be defined here, in the same config as the
// adapter — Auth.js refuses to initialise an email provider without an adapter
// (the MissingAdapter error). Google/Microsoft stay in auth.config.js so they
// remain available to edge middleware.
import NextAuth from "next-auth";
import { UpstashRedisAdapter } from "@auth/upstash-redis-adapter";
import { Redis } from "@upstash/redis";
import Resend from "next-auth/providers/resend";
import Apple from "next-auth/providers/apple";
import { appleSettings, appleSecret, appleCookies } from "@/lib/appleSignIn";
import { authConfig } from "@/auth.config";
import Credentials from "next-auth/providers/credentials";
import { currentCaller } from "@/lib/mcp/caller";
import { whatsappSetting } from "@/lib/whatsapp";
import { normaliseMobile } from "@/lib/mobile";
import { emailForMobile, checkCode, mobileStillBacks } from "@/lib/mobileSignIn";

let adapter;
if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
  const redis = new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN
  });
  adapter = UpstashRedisAdapter(redis);
}

// Magic-link (passwordless email) via Resend — defined here because it needs
// the adapter above. Lights up only when the Resend key is present.
const emailProviders = [];
if (process.env.AUTH_RESEND_KEY) {
  emailProviders.push(Resend({
    apiKey: process.env.AUTH_RESEND_KEY,
    from: process.env.AUTH_EMAIL_FROM || "login@resend.dev",
    // Link magic-link sign-in to an existing user with the same email
    // instead of refusing, matching the Google/Microsoft behaviour.
    allowDangerousEmailAccountLinking: true
  }));
}

// Apple, when its four settings are present. Its secret runs out, so the
// config is put together per request and the secret is whichever is current.
function appleProviders() {
  const settings = appleSettings();
  const clientSecret = settings && appleSecret();
  if (!clientSecret) return [];
  return [Apple({ clientId: settings.clientId, clientSecret, allowDangerousEmailAccountLinking: true })];
}

// A mobile number and a code sent to it on WhatsApp (lib/mobileSignIn.js),
// when WhatsApp's settings are present. The person signs in as the email
// beside that mobile on their record, and the session remembers the mobile.
function mobileProviders() {
  if (!whatsappSetting()) return [];
  return [Credentials({
    id: "whatsapp",
    name: "WhatsApp",
    credentials: { mobile: {}, code: {} },
    async authorize(given) {
      const mobile = normaliseMobile(given?.mobile);
      if (!mobile || !(await checkCode(mobile, given?.code))) return null;
      const email = await emailForMobile(mobile);
      return email ? { id: email, email, mobile } : null;
    }
  })];
}

const nextAuth = NextAuth(() => {
  const apple = appleProviders();
  return {
    ...authConfig,
    // Combine OAuth providers (from the edge-safe config) with Apple and the
    // email provider (defined here alongside the adapter).
    providers: [...authConfig.providers, ...apple, ...mobileProviders(), ...emailProviders],
    cookies: apple.length ? { ...authConfig.cookies, ...appleCookies() } : authConfig.cookies,
    adapter
  };
});
export const { handlers, signIn, signOut } = nextAuth;

// Who is signed in. While an AI assistant's tool call runs (app/api/mcp), the
// person its token belongs to is held in lib/mcp/caller.js, and a plain
// `auth()` answers with them, never with the cookies of the request being
// served: an assistant's request carries a token, not a sign-in cookie, and
// the site's routes then decide what that person may do exactly as they do
// for a browser. A caller with no email gets "nobody signed in". Every other
// call, and every call outside a tool, is Auth.js's own, unchanged.
//
// Signing in with an email is the only way into the site. Until AUTH_SECRET
// is set there are no sessions to read, so nobody is signed in: every page
// goes to the sign-in page and every route answers 401.
export function auth(...args) {
  if (!process.env.AUTH_SECRET) return Promise.resolve(null);
  if (args.length === 0) {
    const caller = currentCaller();
    if (caller) return Promise.resolve(caller.email ? { user: { email: caller.email } } : null);
  }
  const out = nextAuth.auth(...args);
  return typeof out?.then === "function" ? out.then(stillBacked) : out;
}

// A session made with a mobile lasts only while that mobile still signs in
// as its email (lib/mobileSignIn.js): otherwise nobody is signed in.
async function stillBacked(session) {
  if (!session || typeof session !== "object" || !session.viaMobile) return session;
  return (await mobileStillBacks(session.viaMobile, session.user?.email)) ? session : null;
}
