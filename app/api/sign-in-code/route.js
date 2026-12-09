import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { countHit, peekCount } from "@/lib/store";
import { brisbaneTodayISO } from "@/lib/visibility";
import { addressGroup } from "@/lib/mcp/oauth";
import { normaliseMobile } from "@/lib/mobile";
import { whatsappSetting, whatsappProblem, sendCode } from "@/lib/whatsapp";
import { isDevSite } from "@/lib/siteEnv";
import { emailForMobile, mobileAnswer, newCode, mobileKey } from "@/lib/mobileSignIn";
import { auth } from "@/auth";
import { isAdminEmail } from "@/lib/directory";

export const dynamic = "force-dynamic";

// Sends a sign-in code to a mobile on WhatsApp (lib/mobileSignIn.js). Open to
// anyone (PUBLIC_PATHS, lib/access.js): it is how someone signed out gets in.
//
// POST { mobile }
//   200 { ok: true }      a code was sent, OR the number can't sign in this
//                         way: the answer is the same, so the page can't be
//                         used to find out whose numbers the club holds.
//   400 { error: "mobile" }  not a mobile number
//   404                   WhatsApp sign-in isn't set up
//   429 { error: "wait" } too many codes asked for from one address, or for
//                         one number, in a short while
//   503 { error: "send" } the day's codes are used up, or WhatsApp refused
// GET ?mobile=  the super admin asks why a mobile gets no code: { mobile,
//   canSignIn, email?, why? }. For "a parent says no code came". 403 to
//   anyone else, as the reasons name emails, teams and players.
// Each code costs money, so they are capped three ways.
export const PER_ADDRESS = 10;
export const PER_MOBILE = 3;
export const WINDOW_SECONDS = 15 * 60;
export const DEFAULT_PER_DAY = 300;

const json = (body, status = 200) => NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
const hashOf = (s) => createHash("sha256").update(s).digest("hex").slice(0, 24);

function sender(req) {
  const fwd = req.headers.get("x-forwarded-for") || "";
  return hashOf(addressGroup(fwd.split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown"));
}

export function perDay(env = process.env) {
  const n = Number(env.WHATSAPP_CODES_PER_DAY);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_PER_DAY;
}

export async function POST(req) {
  if (!process.env.AUTH_SECRET || !whatsappSetting()) {
    // Half set up: say which setting is wrong, in the log, and on a
    // development site in the answer too, so it can be put right.
    const why = !process.env.AUTH_SECRET ? "AUTH_SECRET is missing" : whatsappProblem();
    if (why) console.error("WhatsApp sign-in is off: " + why);
    return json({ error: "off", ...(why && isDevSite() ? { why } : {}) }, 404);
  }
  let body = null;
  try { body = await req.json(); } catch { /* not JSON */ }
  const mobile = normaliseMobile(body?.mobile);
  if (!mobile) return json({ error: "mobile" }, 400);

  if ((await countHit(`signin:from:${sender(req)}`, WINDOW_SECONDS)) > PER_ADDRESS) return json({ error: "wait" }, 429);
  if ((await countHit(`signin:to:${mobileKey(mobile)}`, WINDOW_SECONDS)) > PER_MOBILE) return json({ error: "wait" }, 429);

  const email = await emailForMobile(mobile);
  if (!email) return json({ ok: true });

  const day = `signin:day:${brisbaneTodayISO()}`;
  if ((await peekCount(day)) >= perDay()) {
    console.error("sign-in code not sent: the day's codes are used up (WHATSAPP_CODES_PER_DAY)");
    return json({ error: "send" }, 503);
  }
  const code = await newCode(mobile);
  const result = await sendCode(mobile, code);
  if (result !== "sent") {
    console.error("sign-in code " + result);
    return json({ error: "send" }, 503);
  }
  await countHit(day, 2 * 24 * 3600);
  return json({ ok: true });
}

export async function GET(req) {
  const session = await auth();
  if (!isAdminEmail(session?.user?.email)) return json({ error: "forbidden" }, 403);
  const typed = new URL(req.url).searchParams.get("mobile");
  const answer = await mobileAnswer(typed);
  return json({
    mobile: normaliseMobile(typed),
    canSignIn: !!answer.email,
    ...(answer.email ? { email: answer.email } : { why: answer.why }),
    ...(whatsappSetting() ? {} : { whatsapp: "WhatsApp sign-in is off on this site: " + (whatsappProblem() || "its settings are missing") })
  });
}
