import { NextResponse } from "next/server";
import { getData, addAskLog } from "@/lib/store";
import { askLogEntry, ASK_LOG_MAX } from "@/lib/askLog";
import { askTeamData, brisbaneToday } from "@/lib/askContext";
import { withCompetitionFormats } from "@/lib/competitions";

export const dynamic = "force-dynamic";

// Model selection: if ANTHROPIC_MODEL is set, use it. Otherwise auto-discover a
// current Sonnet from the account's available models (cached), so model-name
// changes never break the feature and you only ever set the API key.
let _modelCache = { id: null, at: 0 };
async function pickModel() {
  if (process.env.ANTHROPIC_MODEL) return process.env.ANTHROPIC_MODEL;
  if (_modelCache.id && Date.now() - _modelCache.at < 6 * 3600 * 1000) return _modelCache.id;
  try {
    const r = await fetch("https://api.anthropic.com/v1/models?limit=100", {
      headers: { "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" }
    });
    if (r.ok) {
      const j = await r.json();
      const ids = (j.data || []).map((m) => m.id);
      // Prefer the newest Sonnet; fall back to Haiku, then anything available.
      const sonnets = ids.filter((id) => /sonnet/i.test(id)).sort().reverse();
      const haikus = ids.filter((id) => /haiku/i.test(id)).sort().reverse();
      const chosen = sonnets[0] || haikus[0] || ids[0];
      if (chosen) { _modelCache = { id: chosen, at: Date.now() }; return chosen; }
    }
  } catch {}
  // Last-resort default if discovery fails.
  return "claude-sonnet-4-20250514";
}

// Who is asking, on which team. A read: any hat may ask (parents, viewers and
// club admins included), and a super admin "viewing as" someone gets that
// person's team. Returns the viewer, or { error, message } to send back.
//
// The team is the one the asking page names for itself, or the cookies'
// (lib/viewer.js), in team-code mode too: there a page opened with one
// team's code is refused once another team's code has been entered, rather
// than answered from that team. Team-code mode has no roles, so there the
// asker is the code, not a coach (lib/askLog.js).
async function resolveTeam(req) {
  const { resolveViewer } = await import("@/lib/viewer");
  const v = await resolveViewer(req);
  return v.mode === "code" ? { mode: "code", team: v.team } : v;
}

// Every question asked is kept with who asked it (lib/askLog.js), for the
// super admin's Questions section. Keeping it never holds up or fails the
// answer: a store that is down loses the entry, not the reply.
async function keep(team, make) {
  try {
    const entry = make();
    if (entry) await addAskLog(team.slug, entry, ASK_LOG_MAX);
  } catch {}
}

export async function POST(req) {
  const v = await resolveTeam(req);
  if (v.error) return NextResponse.json({ error: v.message }, { status: v.error });
  const team = v.team;
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: "The assistant isn't configured yet (no API key set)." }, { status: 503 });

  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  const question = (body.question || "").toString().slice(0, 1000);
  if (!question.trim()) return NextResponse.json({ error: "empty question" }, { status: 400 });

  const data = await getData(team.slug);
  if (!data) return NextResponse.json({ error: "no team data" }, { status: 409 });

  const docs = (data.knowledge || []);
  let budget = 120000;
  const uploaded = docs.map((d) => {
    if (budget <= 0) return "";
    const slice = (d.text || "").slice(0, budget);
    budget -= slice.length;
    return `### Document: ${d.name}\n${slice}`;
  }).filter(Boolean).join("\n\n");
  // The rules Ask knows are the documents the coach loaded, and nothing built
  // in: a team's program (an academy, a club league, a tournament) has its own.
  const docText = uploaded;

  const ageGroup = String(data.team?.ageGroup || "").trim();
  const division = String(data.team?.division || "").trim();
  const thisTeam = [ageGroup, division].filter(Boolean).join(" ") || "a junior team";
  const system =
    `You are the friendly assistant for "${team.name}", an Olympic FC junior football team in Brisbane. ` +
    `THIS TEAM IS: ${thisTeam}. ` +
    `CRITICAL — AGE GROUP QUALIFICATION: the TEAM DOCUMENTS may cover several different age groups and programs whose rules DIFFER ` +
    `(team sizes, ball sizes and game lengths change with age, and an academy, a club league or a tournament each has its own rules of competition). ` +
    `Before answering any rules/format/policy question: (1) determine which age group, program or competition the question is about — default to this team's (${ageGroup || "its age group"}) unless the person clearly asks about another; ` +
    `(2) answer ONLY from the section of the documents that applies to it; ` +
    `(3) ALWAYS state which age group, program or competition your answer applies to (e.g. "For U10…"), and if the documents show a different rule for a nearby age group, you may briefly note the difference. ` +
    `If the documents don't cover the asked age group, say so rather than borrowing another age group's rule. ` +
    `Answer using ONLY (1) the TEAM DOCUMENTS and (2) the LIVE TEAM DATA below. If the answer isn't in either, say you don't have that information and suggest checking with the coach — never invent rules, dates or policies. ` +
    `The LIVE TEAM DATA starts with today's date: use it to work out "this week", "this Saturday", the next game or the last one. It lists every game, played and to come, with its date, kick-off, ground, result or that it was called off, and for a coming game when to arrive, the kit to wear and who is on each duty. ` +
    `For a question about a game, give its day and date, kick-off and ground, and name the opponent as the data does. ` +
    `A coming game in a competition with a format of its own lists it (players a side, the periods and their length): that is how that game is played. ` +
    `When you use a document, mention its name. Keep answers short, warm and clear.`;

  const history = Array.isArray(body.history) ? body.history.slice(-6).map((m) => ({
    role: m.role === "you" ? "user" : "assistant",
    content: String(m.text || "").slice(0, 2000)
  })) : [];

  const userContent =
    `TEAM DOCUMENTS:\n${docText || "(none provided)"}\n\n` +
    `LIVE TEAM DATA:\n${askTeamData(withCompetitionFormats(data, team), brisbaneToday())}\n\n` +
    `QUESTION: ${question}`;

  try {
    const model = await pickModel();
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json"
      },
      body: JSON.stringify({
        model,
        max_tokens: 1000,
        system,
        messages: [...history, { role: "user", content: userContent }]
      })
    });
    if (!r.ok) {
      const detail = await r.text().catch(() => "");
      await keep(team, () => askLogEntry({ question, how: "failed", viewer: v }));
      return NextResponse.json({ error: `Assistant error (${r.status})`, model, detail: detail.slice(0, 300) }, { status: 502 });
    }
    const j = await r.json();
    const answer = (j.content || []).filter((b) => b.type === "text").map((b) => b.text).join("\n").trim() || "I'm not sure how to answer that.";
    await keep(team, () => askLogEntry({ question, answer, how: "assistant", viewer: v }));
    return NextResponse.json({ answer });
  } catch (e) {
    await keep(team, () => askLogEntry({ question, how: "failed", viewer: v }));
    return NextResponse.json({ error: "Could not reach the assistant." }, { status: 502 });
  }
}
