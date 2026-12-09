import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { sanitizePlan, indexEntryOf, valueForAge, planFor, offerFor, libraryFor, cropStyle, sessionMeta, PLAN_MAX } from "@/lib/sessionPlan";

// lib/sessionPlan.js against the five Cycle 1 plans as the club's reader made
// them (lib/sessionPlans), each on the week printed on it.
const fixture = (name) => JSON.parse(fs.readFileSync(path.join(process.cwd(), "test", "fixtures", name), "utf8"));
const PLANS = [1, 2, 3, 4, 5].map((n) => JSON.parse(fs.readFileSync(path.join(process.cwd(), "lib", "sessionPlans", `session-plan-cycle1-week${n}.json`), "utf8")));
const LIBRARY = fixture("session-plan-library.json");
const INDEX = PLANS.map((p, i) => indexEntryOf(`p00000000000${i + 1}`, sanitizePlan(p)));
const copy = (v) => JSON.parse(JSON.stringify(v));

describe("sanitizePlan", () => {
  it("returns each of the five plans unchanged", () => {
    for (const p of PLANS) expect(sanitizePlan(copy(p))).toEqual(p);
  });

  it("drops keys it doesn't know, at every level", () => {
    const p = copy(PLANS[0]);
    p.hack = true; p.focus.hack = 1; p.sessions[0].hack = 1; p.sessions[0].blocks[0].hack = 1;
    p.sessions[0].blocks[0].setup.push({ k: "Secret", v: "x" });
    expect(sanitizePlan(p)).toEqual(PLANS[0]);
  });

  it("trims and caps what it keeps", () => {
    const p = copy(PLANS[0]);
    p.title = "  Cycle 1 · Week 1  ";
    p.sessions[0].blocks[0].rules = Array.from({ length: 30 }, (_, i) => "Rule " + i + " " + "x".repeat(900));
    p.sessions[0].blocks = Array.from({ length: 14 }, (_, i) => ({ ...p.sessions[0].blocks[0], n: i + 1 }));
    p.sessions = Array.from({ length: 11 }, (_, i) => ({ ...p.sessions[0], n: i + 1 }));
    const out = sanitizePlan(p);
    expect(out.title).toBe("Cycle 1 · Week 1");
    expect(out.sessions).toHaveLength(PLAN_MAX.sessions);
    expect(out.sessions[0].blocks).toHaveLength(PLAN_MAX.blocks);
    expect(out.sessions[0].blocks[0].rules).toHaveLength(PLAN_MAX.rules);
    expect(out.sessions[0].blocks[0].rules[0]).toHaveLength(PLAN_MAX.text);
  });

  it("keeps a box only when it lies inside the page", () => {
    const boxOf = (box) => { const p = copy(PLANS[0]); p.sessions[0].blocks[0].box = box; return sanitizePlan(p).sessions[0].blocks[0].box; };
    expect(boxOf([0.075, 0.36, 0.2281, 0.2867])).toEqual([0.075, 0.36, 0.2281, 0.2867]);
    expect(boxOf([0.9, 0.36, 0.2281, 0.2867])).toBeNull();
    expect(boxOf([-0.1, 0.36, 0.2, 0.2])).toBeNull();
    expect(boxOf([0.1, 0.1, 0, 0.2])).toBeNull();
    expect(boxOf([0.1, 0.1, "0.2", 0.2])).toBeNull();
    expect(boxOf("0.1,0.1,0.2,0.2")).toBeNull();
  });

  it("drops a block on a page the plan doesn't have, and a week that isn't a date", () => {
    const p = copy(PLANS[0]);
    p.sessions[0].blocks[0].page = 9;
    p.weekOf = "11 Jan";
    const out = sanitizePlan(p);
    expect(out.sessions[0].blocks[0].page).toBeUndefined();
    expect(out.sessions[0].blocks[0].box).toBeUndefined();
    expect(out.weekOf).toBeUndefined();
  });

  it("is null for anything that isn't a plan", () => {
    expect(sanitizePlan(null)).toBeNull();
    expect(sanitizePlan([])).toBeNull();
    expect(sanitizePlan({ ...PLANS[0], format: "something-else" })).toBeNull();
    expect(sanitizePlan({ ...PLANS[0], version: 2 })).toBeNull();
    expect(sanitizePlan({ ...PLANS[0], title: "" })).toBeNull();
    expect(sanitizePlan({ ...PLANS[0], sessions: [] })).toBeNull();
    expect(sanitizePlan(LIBRARY)).toBeNull();
  });
});

describe("the five plans", () => {
  it("block minutes add to 70, 70 and 75 for Weeks 1 to 4, and 75, 70 and 75 for Week 5", () => {
    const sums = PLANS.map((p) => p.sessions.map((s) => s.blocks.reduce((n, b) => n + b.mins, 0)));
    expect(sums).toEqual([[70, 70, 75], [70, 70, 75], [70, 70, 75], [70, 70, 75], [75, 70, 75]]);
  });

  it("each is 3 sessions, 11 blocks and 7 diagrams on 5 pages", () => {
    for (const p of PLANS) {
      const blocks = p.sessions.flatMap((s) => s.blocks);
      expect([p.sessions.length, blocks.length, blocks.filter((b) => b.box).length, p.source.pages]).toEqual([3, 11, 7, 5]);
    }
  });

  it("the library's five weeks are Mondays, seven days apart", () => {
    const weeks = LIBRARY.plans.map((p) => p.weekOf);
    expect(weeks).toEqual(["2027-01-11", "2027-01-18", "2027-01-25", "2027-02-01", "2027-02-08"]);
    for (const w of weeks) expect(new Date(w + "T00:00:00Z").getUTCDay()).toBe(1);
    expect(PLANS.map((p) => p.weekOf)).toEqual(weeks);
  });
});

describe("valueForAge", () => {
  const area = PLANS[0].sessions[0].blocks[0].setup.find((r) => r.k === "Area").v;
  const withDefault = { "U9–U10": "25 × 20m", default: "30 × 20m" };
  it("a line is the line", () => {
    expect(valueForAge("2 pitches of 4v2", "U9")).toBe("2 pitches of 4v2");
  });
  it("the band the team's age group is in", () => {
    expect(valueForAge(area, "U9")).toBe("25 × 20m");
    expect(valueForAge(area, "U10")).toBe("25 × 20m");
    expect(valueForAge(area, "U11")).toBe("30 × 25m");
    expect(valueForAge(area, "Under 12s")).toBe("30 × 25m");
  });
  it("the default for an age no band holds", () => {
    expect(valueForAge(withDefault, "U9")).toBe("25 × 20m");
    expect(valueForAge(withDefault, "U12")).toBe("30 × 20m");
  });
  it("every band for a team with no age group, or an age no band holds and no default", () => {
    expect(valueForAge(area, "")).toBe("U9–U10 25 × 20m · U11–U12 30 × 25m");
    expect(valueForAge(area, undefined)).toBe("U9–U10 25 × 20m · U11–U12 30 × 25m");
    expect(valueForAge(area, "U8")).toBe("U9–U10 25 × 20m · U11–U12 30 × 25m");
    expect(valueForAge(withDefault, "")).toBe("U9–U10 25 × 20m · 30 × 20m");
  });
});

// A team that trains Tuesday, Thursday and Saturday all year.
const weekly = (id, weekday, time) => ({ id, title: "Training", kind: "training", recur: "weekly", weekday, time });
const TEAM = { name: "U9 Academy", ageGroup: "U9", season: { startISO: "2027-01-01", endISO: "2027-12-31" } };
const DATA = { team: TEAM, sessions: [weekly("sat", 6, "08:00"), weekly("tue", 2, "16:30"), weekly("thu", 4, "16:30"), { id: "photo", kind: "event", recur: "once", dateISO: "2027-01-13", time: "08:00" }] };
const sess = (id) => DATA.sessions.find((s) => s.id === id);

describe("offerFor", () => {
  it("puts Week 1's three sessions on the three trainings of its week, in date order", () => {
    const offers = [["tue", "2027-01-12"], ["thu", "2027-01-14"], ["sat", "2027-01-16"]].map(([id, occ]) => offerFor(DATA, sess(id), occ, INDEX));
    expect(offers.map((o) => [o.plan, o.session, o.of.title])).toEqual([
      [INDEX[0].id, 1, "Passing & receiving to play forward"],
      [INDEX[0].id, 2, "Olympic Five, evasion & duels"],
      [INDEX[0].id, 3, "Game day · Use it"]
    ]);
  });

  it("each training is offered the plan of its own week", () => {
    expect(offerFor(DATA, sess("thu"), "2027-01-21", INDEX).entry.title).toBe("Cycle 1 · Week 2");
    expect(offerFor(DATA, sess("sat"), "2027-02-13", INDEX).entry.title).toBe("Cycle 1 · Week 5");
    expect(offerFor(DATA, sess("tue"), "2027-02-16", INDEX)).toBeNull();
    expect(offerFor(DATA, sess("tue"), "2027-01-05", INDEX)).toBeNull();
  });

  it("two trainings on one day go in time order", () => {
    const data = { team: TEAM, sessions: [{ id: "pm", kind: "training", recur: "once", dateISO: "2027-01-12", time: "17:00" }, { id: "am", kind: "training", recur: "once", dateISO: "2027-01-12", time: "07:00" }] };
    expect(offerFor(data, data.sessions[0], "2027-01-12", INDEX).session).toBe(2);
    expect(offerFor(data, data.sessions[1], "2027-01-12", INDEX).session).toBe(1);
  });

  it("is null for a week with four trainings: the plan has three sessions", () => {
    const data = { ...DATA, sessions: [...DATA.sessions, weekly("mon", 1, "16:30")] };
    expect(offerFor(data, sess("tue"), "2027-01-12", INDEX)).toBeNull();
  });

  it("is null for a plan with no week, an activity, and a date that isn't the training's", () => {
    const undated = INDEX.map(({ weekOf, ...p }) => p);
    expect(offerFor(DATA, sess("tue"), "2027-01-12", undated)).toBeNull();
    expect(offerFor(DATA, sess("photo"), "2027-01-13", INDEX)).toBeNull();
    expect(offerFor(DATA, sess("tue"), "2027-01-13", INDEX)).toBeNull();
    expect(offerFor(DATA, sess("tue"), "2027-01-12", [])).toBeNull();
  });

  it("only counts trainings inside the team's season", () => {
    const data = { team: { ...TEAM, season: { startISO: "2027-01-14", endISO: "2027-12-31" } }, sessions: DATA.sessions };
    // Tuesday the 12th is before the season, so Thursday is the week's first training.
    expect(offerFor(data, sess("thu"), "2027-01-14", INDEX).session).toBe(1);
  });
});

describe("planFor", () => {
  const s = { id: "tue", plans: { "2027-01-12": { plan: INDEX[0].id, session: 2 } } };
  it("the plan and session on a training", () => {
    const on = planFor(DATA, s, "2027-01-12", INDEX);
    expect([on.plan, on.session, on.of.title]).toEqual([INDEX[0].id, 2, "Olympic Five, evasion & duels"]);
    expect(sessionMeta(on.entry, on.of)).toBe("Session 2 of 3 · 75 min · 4 blocks");
  });
  it("null with nothing attached, or a plan that has been deleted", () => {
    expect(planFor(DATA, s, "2027-01-19", INDEX)).toBeNull();
    expect(planFor(DATA, { id: "tue" }, "2027-01-12", INDEX)).toBeNull();
    expect(planFor(DATA, s, "2027-01-12", INDEX.slice(1))).toBeNull();
    expect(planFor(DATA, s, "2027-01-12", null)).toBeNull();
  });
});

describe("libraryFor", () => {
  const titles = (list) => list.map((p) => p.week);
  const shuffled = [INDEX[3], INDEX[0], INDEX[4], INDEX[2], INDEX[1]];
  it("12 Jan: Week 1 now, four next", () => {
    const lib = libraryFor(shuffled, "2027-01-12");
    expect(lib.now.title).toBe("Cycle 1 · Week 1");
    expect(lib.next.map((p) => p.title)).toEqual(["Cycle 1 · Week 2", "Cycle 1 · Week 3", "Cycle 1 · Week 4", "Cycle 1 · Week 5"]);
    expect(lib.earlier).toEqual([]);
    expect(lib.undated).toEqual([]);
  });
  it("28 Jan: Week 3 now, Weeks 4 and 5 next, Weeks 2 and 1 earlier", () => {
    const lib = libraryFor(shuffled, "2027-01-28");
    expect(lib.now.title).toBe("Cycle 1 · Week 3");
    expect(lib.next.map((p) => p.title)).toEqual(["Cycle 1 · Week 4", "Cycle 1 · Week 5"]);
    expect(lib.earlier.map((p) => p.title)).toEqual(["Cycle 1 · Week 2", "Cycle 1 · Week 1"]);
  });
  it("16 Feb: none now, five earlier, Week 5 first", () => {
    const lib = libraryFor(shuffled, "2027-02-16");
    expect(lib.now).toBeNull();
    expect(lib.next).toEqual([]);
    expect(lib.earlier.map((p) => p.title)).toEqual(["Cycle 1 · Week 5", "Cycle 1 · Week 4", "Cycle 1 · Week 3", "Cycle 1 · Week 2", "Cycle 1 · Week 1"]);
  });
  it("a plan with no week sits apart", () => {
    const { weekOf, ...loose } = INDEX[0];
    const lib = libraryFor([loose, INDEX[1]], "2027-01-12");
    expect(lib.undated).toEqual([loose]);
    expect(lib.now).toBeNull();
    expect(titles(lib.next)).toEqual(titles([INDEX[1]]));
  });
});

describe("cropStyle", () => {
  it("a frame the shape of the box, and the page scaled and moved so the box fills it", () => {
    const st = cropStyle([0.075, 0.36, 0.2281, 0.2867], 1600, 900);
    expect(st.frame).toEqual({ aspectRatio: "365 / 258", overflow: "hidden" });
    expect(st.image.width).toBe("calc(100% / 0.2281)");
    expect(st.image.maxWidth).toBe("none");
    expect(st.image.transform).toBe("translate(calc(-100% * 0.075), calc(-100% * 0.36))");
  });
});

// ---- the club's and coaches' own, the focus, and a drafted session ----------
import { focusList, focusFor, focusOf, plansForFocus, weekStartISO, isClubPlan, sanitizeAnswers, buildDraftPrompt, planFromDraft, PLAN_FORMAT } from "@/lib/sessionPlan";

describe("a coach's own in the library's format", () => {
  it("a PDF for reference is its pages and one session with no blocks", () => {
    const p = sanitizePlan({ format: PLAN_FORMAT, version: 1, title: " My sheet ", reference: true, source: { file: "a.pdf", pages: 3 }, sessions: [{ junk: 1 }], focus: { skill: "Dribbling" } });
    expect(p).toEqual({ format: PLAN_FORMAT, version: 1, title: "My sheet", reference: true, ages: "", kit: [], source: { file: "a.pdf", pages: 3 }, focus: { skill: "Dribbling", points: [] },
      sessions: [{ n: 1, kind: "Reference", title: "My sheet", mins: 0, blocks: [] }] });
    const row = indexEntryOf("p00000000000a", p, { owner: "coach" });
    expect(row).toMatchObject({ owner: "coach", reference: true, pages: 3 });
    expect(isClubPlan(row)).toBe(false);
    expect(sessionMeta(row, row.sessions[0])).toBe("PDF for reference · 3 pages");
    // A plan that isn't a reference still needs a session with a block.
    expect(sanitizePlan({ format: PLAN_FORMAT, version: 1, title: "x", source: { pages: 3 } })).toBeNull();
  });

  it("a plan with no pages keeps no page or box on a block", () => {
    const p = copy(PLANS[0]);
    p.source.pages = 0;
    const out = sanitizePlan(p);
    expect(out.source.pages).toBe(0);
    expect(out.sessions.flatMap((s) => s.blocks).some((b) => "page" in b || "box" in b)).toBe(false);
  });

  it("rows are the club's unless they say otherwise", () => {
    expect(INDEX.every(isClubPlan)).toBe(true);
    expect(INDEX[0].owner).toBe("club");
    expect(isClubPlan({ title: "an older row" })).toBe(true);
  });
});

describe("the focus for a week", () => {
  const own = { ...indexEntryOf("p0000000000aa", sanitizePlan({ ...copy(PLANS[2]), title: "Mine", weekOf: undefined }), { owner: "coach", addedAt: "2027-01-02" }) };
  const ALL = [...INDEX, own];
  const DATA = { team: TEAM, sessions: [{ id: "tue", kind: "training", recur: "weekly", weekday: 2, time: "16:30" }] };

  it("weekStartISO is the Monday", () => {
    expect(["2027-01-11", "2027-01-14", "2027-01-17", "2027-01-18"].map(weekStartISO)).toEqual(["2027-01-11", "2027-01-11", "2027-01-11", "2027-01-18"]);
  });

  it("the list is the club's focuses in the order the club comes to them, each once", () => {
    expect(focusList(ALL)).toEqual(INDEX.map(focusOf).filter((f, i, a) => a.indexOf(f) === i));
    expect(focusList([own])).toEqual([]);
    expect(focusOf(INDEX[0])).toBe("Passing & receiving");
    expect(focusOf({ principle: "Forward passing" })).toBe("Forward passing");
  });

  it("is the one the coach chose for the week, else the club's plan's for that week", () => {
    expect(focusFor(DATA, "2027-01-12", ALL)).toBe("Passing & receiving");
    expect(focusFor({ ...DATA, planFocus: { "2027-01-11": "Dribbling" } }, "2027-01-14", ALL)).toBe("Dribbling");
    expect(focusFor({ ...DATA, planFocus: { "2027-01-11": "Dribbling" } }, "2027-01-19", ALL)).toBe(focusOf(INDEX[1]));
    expect(focusFor(DATA, "2027-06-01", ALL)).toBe("");
  });

  it("a coach who chose another focus is not offered the week's plan; the week's own focus still is", () => {
    const s = DATA.sessions[0];
    expect(offerFor(DATA, s, "2027-01-12", ALL).plan).toBe(INDEX[0].id);
    expect(offerFor({ ...DATA, planFocus: { "2027-01-11": "Dribbling" } }, s, "2027-01-12", ALL)).toBeNull();
    expect(offerFor({ ...DATA, planFocus: { "2027-01-11": "Passing & receiving" } }, s, "2027-01-12", ALL).plan).toBe(INDEX[0].id);
  });

  it("a coach's own is never offered by itself, whatever week it names", () => {
    const dated = { ...own, weekOf: "2027-02-08" };
    expect(offerFor(DATA, DATA.sessions[0], "2027-02-09", [dated])).toBeNull();
  });

  it("plansForFocus: the club's for the focus with this week's first, and coaches' own", () => {
    const got = plansForFocus(ALL, "Dribbling", "2027-01-26");
    expect(got.club.map((p) => p.id)).toEqual([INDEX[2].id]);
    expect(got.own.map((p) => p.title)).toEqual(["Mine"]);
    const all = plansForFocus(ALL, "", "2027-01-26");
    expect(all.club[0].id).toBe(INDEX[2].id); // this week's first
    expect(all.club.slice(1).map((p) => p.id)).toEqual([INDEX[0], INDEX[1], INDEX[3], INDEX[4]].map((p) => p.id));
    expect(plansForFocus(ALL, "Juggling", "2027-01-26")).toEqual({ club: [], own: [] });
  });
});

describe("a session drafted from a coach's answers", () => {
  const A = { focus: "Dribbling", players: 11, mins: 60, space: "Half a pitch", kit: ["Balls", "Cones"], level: "new", notes: "Lots of new players" };
  const blk = (name, mins) => ({ tag: "Play", name, mins, area: "20 × 15m", players: "3v3", markOut: "", rules: ["Play.", ""], points: [{ word: "Head up", line: "Look." }, { word: "", line: "x" }], ask: "Why?", easier: "", harder: "One touch" });

  it("sanitizeAnswers keeps what is asked and nothing else", () => {
    expect(sanitizeAnswers({ ...A, hack: 1, level: "elite", kit: ["Balls", 3, ""] }, { ageGroup: "U9" }))
      .toEqual({ focus: "Dribbling", players: 11, mins: 60, ageGroup: "U9", space: "Half a pitch", kit: ["Balls"], level: "mixed", notes: "Lots of new players" });
    for (const bad of [{ focus: "" }, { players: 1 }, { players: 41 }, { mins: 10 }, { mins: 121 }, { players: "11" }]) expect(sanitizeAnswers({ ...A, ...bad })).toBeNull();
    expect(sanitizeAnswers(null)).toBeNull();
  });

  it("the prompt carries the answers and asks for the time exactly", () => {
    const prompt = buildDraftPrompt(sanitizeAnswers(A, { ageGroup: "U9" }));
    for (const line of ["Focus for the week: Dribbling", "Age group: U9", "Players expected: 11 (mostly new to football)", "Time: 60 minutes in total", "Space: Half a pitch", "Kit: Balls, Cones", "The coach adds: Lots of new players"]) expect(prompt).toContain(line);
    expect(prompt).toContain("add up to exactly the total time");
    expect(prompt).toContain("Do not name any player");
  });

  it("planFromDraft is a plan the library keeps: one session, no pages, minutes that add up", () => {
    const a = sanitizeAnswers(A, { ageGroup: "U9" });
    const plan = planFromDraft({ title: "Beat your player", blocks: [blk("Arrival", 10), blk("1v1 boxes", 20), blk("Game", 20)] }, a);
    expect(sanitizePlan(plan)).toEqual(plan);
    expect(plan).toMatchObject({ title: "Beat your player", ages: "U9", writtenFor: 11, kit: ["Balls", "Cones"], source: { pages: 0 }, focus: { skill: "Dribbling" } });
    expect(plan.sessions).toHaveLength(1);
    expect(plan.sessions[0].blocks.map((b) => b.mins)).toEqual([10, 20, 30]);
    expect(plan.sessions[0].mins).toBe(60);
    expect(plan.sessions[0].blocks[0]).toEqual({ n: 1, tag: "Play", name: "Arrival", mins: 10, setup: [{ k: "Area", v: "20 × 15m" }, { k: "Players", v: "3v3" }], rules: ["Play."], points: [{ word: "Head up", line: "Look." }], ask: "Why?", harder: "One touch" });
    // The last block is cut to fit too; with under five minutes left for it, the blocks stand and the total says so.
    expect(planFromDraft({ title: "x", blocks: [blk("A", 40), blk("B", 30)] }, a).sessions[0].blocks.map((b) => b.mins)).toEqual([40, 20]);
    expect(planFromDraft({ title: "x", blocks: [blk("A", 58), blk("B", 30)] }, a).sessions[0].mins).toBe(88);
    expect(planFromDraft({ title: "x", blocks: [] }, a)).toBeNull();
    expect(planFromDraft(null, a)).toBeNull();
  });
});

// ---- the plans the site has the data for ------------------------------------
import { knownPlanFor, KNOWN_PLANS } from "@/lib/sessionPlans";

describe("knownPlanFor", () => {
  it("finds a plan's data by its PDF's name, however the download renamed it", () => {
    expect(KNOWN_PLANS).toEqual(PLANS);
    for (const p of PLANS) expect(knownPlanFor(p.source.file)).toBe(KNOWN_PLANS[p.week - 1]);
    for (const name of ["CYCLE_1_WEEK_3_SESSION_PLANS.PDF", "cycle_1_week_3_session_plans (2).pdf", "Cycle 1 Week 3 Session Plans copy.pdf", "Cycle 1 - Week 3.pdf", "TD plans cycle1 week3 final.pdf"]) {
      expect(knownPlanFor(name)?.title).toBe("Cycle 1 · Week 3");
    }
  });

  it("is null for a PDF the site has no data for", () => {
    for (const name of ["Cycle 1 Week 6 Session Plans.pdf", "Cycle 2 Week 1.pdf", "skills night.pdf", "week 3.pdf", "", undefined]) expect(knownPlanFor(name)).toBeNull();
  });

  it("every one of them is a plan the library keeps as it is", () => {
    for (const p of KNOWN_PLANS) expect(sanitizePlan(p)).toEqual(p);
  });
});
