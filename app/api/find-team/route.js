import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { readLibrary } from "@/lib/clubLogoStore";
import { countHit } from "@/lib/store";
import { addressGroup } from "@/lib/mcp/oauth";
import { buildIndex, findTeams, findClubs } from "@/lib/teamFinder";

export const dynamic = "force-dynamic";

// "Find your team" / "Find your club" on the public site's register form
// (lib/teamFinder.js). Open to anyone (PUBLIC_PATHS, lib/access.js).
//
// GET ?q=olympic u9&kind=team|club
//   { results: [{ name, club, age, gender, olympic }] } for teams,
//   { results: [{ name, olympic }] } for clubs: at most 5, none under 2
//   characters. Names, age groups and crests only, as any draw on Squadi shows.
//   429 when one address searches too often. It never asks Squadi: it reads
//   the index of the draws the app has already synced, built once a day.

export const SEARCHES_PER_ADDRESS = 120;
export const SEARCH_SECONDS = 10 * 60;
const INDEX_MS = 24 * 3600 * 1000;

let index = null, builtAt = 0;
async function currentIndex() {
  if (!index || Date.now() - builtAt > INDEX_MS) {
    index = buildIndex(await readLibrary());
    builtAt = Date.now();
  }
  return index;
}
export function forgetIndex() { index = null; builtAt = 0; }

const json = (body, status = 200, extra = {}) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", ...extra } });
const sender = (req) => {
  const fwd = req.headers.get("x-forwarded-for") || "";
  const who = addressGroup(fwd.split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown");
  return createHash("sha256").update(who).digest("hex").slice(0, 24);
};

export async function GET(req) {
  const url = new URL(req.url);
  const kind = url.searchParams.get("kind") === "club" ? "club" : "team";
  const q = url.searchParams.get("q") || "";
  // A count that can't be read never stops a search.
  const hits = await countHit(`find:from:${sender(req)}`, SEARCH_SECONDS).catch(() => 0);
  if (hits > SEARCHES_PER_ADDRESS) return json({ error: "too many" }, 429);
  let idx;
  try {
    idx = await currentIndex();
  } catch {
    return json({ error: "unavailable" }, 503);
  }
  return json({ results: kind === "club" ? findClubs(idx, q) : findTeams(idx, q) });
}
