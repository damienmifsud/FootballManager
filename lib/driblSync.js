// The browser's part of the Dribl sync (see lib/dribl.js and /api/dribl).
//
// Asks the server what to fetch, fetches each competition's draw from Dribl
// here in the browser, and posts the games back to be applied. Someone who
// cannot post the result is given nothing to fetch, so this does nothing for
// a parent. `force` skips the 15-minute throttle (the Sync button); without it
// this is the quiet sync a coach's visit sets off.
//
// Resolves to { skipped } when there was nothing to do, otherwise to
// { changes, created, failed, synced }: `failed` names each draw Dribl would
// not give ([{ name, error }]), while the others are still applied; `synced`
// is how many draws were. Rejects only when the server refuses the result.
//
// Dribl's club list (lib/dribl.js fetchDriblClubs) is read too, once for each
// match centre the draws came from, and posted alongside as `clubs`, for the
// club logo library. It is only ever extra: a list that cannot be read is
// left out, and the draws are posted just the same.
import { fetchDribl, fetchDriblClubs, driblClubsUrl, MAX_CLUBS } from "@/lib/dribl";
import { pageHeaders } from "@/lib/pageView";

// The page's team and hat (lib/pageView.js) go to our own server, never to
// Dribl: the asking and the posting back are for the page's team, whatever
// another tab has chosen since. They're taken once, as a sync starts, so its
// posting back names the team its asking did, even if the page that started
// it has been left since.

async function clubListsFor(sources, fetchImpl) {
  try {
    const seen = new Set(), clubs = [];
    for (const s of sources) {
      const url = driblClubsUrl(s.url);
      if (!url || seen.has(url)) continue;
      seen.add(url);
      try { clubs.push(...(await fetchDriblClubs({ url: s.url }, fetchImpl)).clubs); } catch {}
    }
    return clubs.slice(0, MAX_CLUBS || 1000);
  } catch {
    return [];
  }
}

// `named`: the headers of the page the sync is for (lib/pageView.js), given by
// a page that knows its own, as the sync can go on after it has been left;
// without, the page view as it is when the sync starts.
export async function syncDribl({ force = false, fetchImpl = globalThis.fetch, named = pageHeaders() } = {}) {
  const res = await fetchImpl("/api/dribl", { cache: "no-store", ...(Object.keys(named).length ? { headers: named } : {}) });
  if (!res.ok) return { skipped: "unavailable" };
  const asked = await res.json();
  const sources = Array.isArray(asked?.sources) ? asked.sources : [];
  if (!sources.length) return { skipped: "no dribl draws" };
  if (!force && !asked.due) return { skipped: "recent" };

  const draws = [], failed = [], read = [];
  for (const s of sources) {
    try { draws.push({ comp: s.comp, records: await fetchDribl({ url: s.url, team: s.team }, fetchImpl) }); read.push(s); }
    catch (e) { failed.push({ name: s.name, error: String(e?.message || e) }); }
  }
  if (!draws.length) return { changes: [], created: 0, failed, synced: 0 };
  const clubs = await clubListsFor(read, fetchImpl);

  const post = await fetchImpl("/api/dribl", { method: "POST", headers: { "Content-Type": "application/json", ...named }, body: JSON.stringify({ draws, ...(clubs.length ? { clubs } : {}) }) });
  let out = null;
  try { out = await post.json(); } catch {}
  if (!post.ok) throw new Error((out && typeof out.error === "string" && out.error) || `Dribl sync failed (${post.status})`);
  return { changes: Array.isArray(out?.changes) ? out.changes : [], created: Number(out?.created) || 0, failed, synced: draws.length };
}
