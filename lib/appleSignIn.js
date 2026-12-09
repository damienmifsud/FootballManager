// Sign in with Apple (auth.js). Node only: it signs with node:crypto.
//
// Apple has no lasting client secret. It takes a short-lived one, a JWT signed
// with a key made in the Apple Developer account, which lasts six months at
// most. So the site is given the key, not a secret, and makes the secret
// itself: there is nothing to renew.
//
// Four settings switch it on, all from the Apple Developer account:
//   AUTH_APPLE_ID           the Services ID's identifier (like au.footballmgr.signin)
//   AUTH_APPLE_TEAM_ID      the 10-character Team ID
//   AUTH_APPLE_KEY_ID       the 10-character Key ID of a "Sign in with Apple" key
//   AUTH_APPLE_PRIVATE_KEY  the .p8 file's contents (with real line breaks, or
//                           "\n" where they were, for hosts that keep one line)
import { createPrivateKey, sign } from "node:crypto";

const AUDIENCE = "https://appleid.apple.com";
const DAY = 24 * 60 * 60;
export const SECRET_LASTS = 30 * DAY; // Apple allows up to six months
const REMAKE_AFTER = DAY;

// The four settings, or null when any is missing.
export function appleSettings(env = process.env) {
  const clientId = String(env?.AUTH_APPLE_ID || "").trim();
  const teamId = String(env?.AUTH_APPLE_TEAM_ID || "").trim();
  const keyId = String(env?.AUTH_APPLE_KEY_ID || "").trim();
  const privateKey = String(env?.AUTH_APPLE_PRIVATE_KEY || "").replace(/\\n/g, "\n").trim();
  return clientId && teamId && keyId && privateKey ? { clientId, teamId, keyId, privateKey } : null;
}

const b64 = (value) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");

// The client secret Apple asks for: an ES256 JWT from the team, for the
// Services ID, signed with the key. Throws when the key can't be read.
export function makeAppleSecret({ clientId, teamId, keyId, privateKey }, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  const head = b64({ alg: "ES256", kid: keyId }) + "." + b64({ iss: teamId, iat, exp: iat + SECRET_LASTS, aud: AUDIENCE, sub: clientId });
  const signature = sign("sha256", Buffer.from(head), { key: createPrivateKey(privateKey), dsaEncoding: "ieee-p1363" });
  return head + "." + signature.toString("base64url");
}

// The secret to use now: made once, kept, and made again a day later, long
// before it runs out. Null when Apple sign-in isn't set up, or the key can't
// be read (logged once, without the key), so the other ways in keep working.
let kept = null;
let warned = false;
export function appleSecret(env = process.env, now = Date.now()) {
  const settings = appleSettings(env);
  if (!settings) return null;
  const tag = [settings.clientId, settings.teamId, settings.keyId, settings.privateKey.length].join("|");
  if (kept && kept.tag === tag && now - kept.at < REMAKE_AFTER * 1000 && now >= kept.at) return kept.secret;
  try {
    kept = { tag, at: now, secret: makeAppleSecret(settings, now) };
    return kept.secret;
  } catch (e) {
    if (!warned) console.error("Apple sign-in is off: AUTH_APPLE_PRIVATE_KEY couldn't be read (" + (e?.code || e?.name || "error") + ")");
    warned = true;
    return null;
  }
}

// Apple sends the person back with a form posted from appleid.apple.com, and a
// browser leaves "Lax" cookies off that. Auth.js already relaxes its one-time
// checks for it; the cookie that remembers where sign-in should finish (an AI
// assistant's consent page, /connect) needs the same, or an Apple sign-in
// always finishes at "/". It holds only an address, which Auth.js checks is
// this site's before using it. Only over https, where browsers accept it.
export function appleCookies(env = process.env) {
  const raw = String(env?.AUTH_URL || env?.NEXTAUTH_URL || "").trim();
  if (!raw.toLowerCase().startsWith("https://")) return {};
  return { callbackUrl: { options: { sameSite: "none", secure: true } } };
}

// An address Apple made up for someone who chose "Hide My Email". It is on no
// team, as the club has their real one.
export const isAppleRelay = (email) => /@privaterelay\.appleid\.com$/i.test(String(email || "").trim());
