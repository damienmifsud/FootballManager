import { describe, it, expect, vi } from "vitest";
import {
  DEFAULT_FEATURES, teamFeatures, sanitizeFeatures, sanitizeTrainingSessions, sanitizeStaff, sanitizeLogo,
  STAFF_MAX, staffError, getStaff, applyRuleChanges, MAX_RULES,
  DEFAULT_PARENTS_SEE, PARENTS_SEE_LABELS, PARENTS_SEE_GROUPS, teamParentsSee, parentsSeeGroups, parentsSeeUnity, sanitizeParentsSee,
  BUILTIN_RULES, DEFAULT_RULES, teamRules, sanitizeRules,
  sanitizeCoachFields, formationFits, sanitizeMatchFormat,
  sanitizeSeason, teamSeason, seasonLabel, seasonYears, seasonMonths, SEASON_YEAR
} from "@/lib/teamSetup";
import { defaultFormatForAgeGroup } from "@/lib/planner";

describe("teamFeatures", () => {
  it("falls back to the pre-flag behaviour: fruit/gk/focus on, jersey, Suggest and Session plans off", () => {
    expect(teamFeatures(undefined)).toEqual({ fruitDuty: true, jerseyDuty: false, gkDuty: true, focus: true, suggest: false, sessionPlans: false, unityTrophy: false });
    expect(teamFeatures({})).toEqual(DEFAULT_FEATURES);
  });

  it("merges saved flags over the defaults", () => {
    expect(teamFeatures({ features: { jerseyDuty: true, focus: false } }))
      .toEqual({ fruitDuty: true, jerseyDuty: true, gkDuty: true, focus: false, suggest: false, sessionPlans: false, unityTrophy: false });
  });
});

describe("the Session plans feature", () => {
  it("is off until a team is given it, and is a switch like the others", () => {
    expect(DEFAULT_FEATURES.sessionPlans).toBe(false);
    expect(teamFeatures({}).sessionPlans).toBe(false);
    expect(teamFeatures({ features: { sessionPlans: true } }).sessionPlans).toBe(true);
    expect(sanitizeFeatures({ sessionPlans: 1 }).sessionPlans).toBe(true);
    expect(sanitizeFeatures({}).sessionPlans).toBe(false);
  });
});

describe("sanitizeFeatures", () => {
  it("coerces to booleans and drops unknown keys", () => {
    const out = sanitizeFeatures({ fruitDuty: 0, jerseyDuty: "yes", hack: true });
    expect(out).toEqual({ fruitDuty: false, jerseyDuty: true, gkDuty: true, focus: true, suggest: false, sessionPlans: false, unityTrophy: false });
    expect(out).not.toHaveProperty("hack");
  });

  it("returns defaults for junk input", () => {
    expect(sanitizeFeatures(null)).toEqual(DEFAULT_FEATURES);
    expect(sanitizeFeatures("junk")).toEqual(DEFAULT_FEATURES);
  });
});

describe("sanitizeStaff", () => {
  it("keeps named rows with cleaned mobiles/emails, drops the rest", () => {
    const out = sanitizeStaff([
      { role: "Head coach", name: " Byron ", mobile: "0400 111 222", email: "Byron@Club.com" },
      { role: "Manager", name: "", mobile: "0400" },
      { name: "NoRole", email: "not-an-email" },
      null
    ]);
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual({ role: "Head coach", name: "Byron", mobile: "0400111222", email: "byron@club.com", photo: "" });
    expect(out[1]).toMatchObject({ role: "Coach", name: "NoRole", email: "" });
    expect(sanitizeStaff("junk")).toEqual([]);
  });

  it("keeps up to twenty named rows, however many empty ones come first", () => {
    const blank = { role: "Assistant coach", name: "" };
    const named = Array.from({ length: 20 }, (_, k) => ({ role: "Coach", name: `Coach ${k + 1}` }));
    const out = sanitizeStaff([blank, blank, ...named]);
    expect(STAFF_MAX).toBe(20);
    expect(out.map((s) => s.name)).toEqual(named.map((s) => s.name));
  });
});

describe("applyRuleChanges", () => {
  const rules = () => [
    { id: "bi-period", text: "x", builtin: true },
    { id: "r_a", text: "A", builtin: false },
    { id: "r_b", text: "B", builtin: false, off: true },
    { id: "r_c", text: "C", builtin: false }
  ];
  const ids = (r) => r.rules.map((x) => x.id);

  it("makes each change to the rules given, in order, and each can be made twice to the same effect", () => {
    const once = applyRuleChanges(rules(), [{ move: "r_c", before: "r_a" }, { id: "r_b", off: false }, { id: "r_a", off: true }]);
    expect(ids(once)).toEqual(["bi-period", "r_c", "r_a", "r_b"]);
    expect(once.rules.find((r) => r.id === "r_b").off).toBeUndefined();
    expect(once.rules.find((r) => r.id === "r_a").off).toBe(true);
    const twice = applyRuleChanges(once.rules, [{ move: "r_c", before: "r_a" }, { id: "r_b", off: false }, { id: "r_a", off: true }]);
    expect(twice.rules).toEqual(once.rules);
    expect(ids(applyRuleChanges(rules(), [{ move: "r_a", before: null }]))).toEqual(["bi-period", "r_b", "r_c", "r_a"]);
  });

  it("puts a rule moved after another just after it, wherever that one is now, and leaves it be when that one has gone", () => {
    // Another coach has since moved C to the top: B dropped after C still lands next to it.
    const theirs = [rules()[0], rules()[3], rules()[1], rules()[2]];
    expect(ids(applyRuleChanges(theirs, [{ move: "r_b", after: "r_c" }]))).toEqual(["bi-period", "r_c", "r_b", "r_a"]);
    expect(ids(applyRuleChanges(rules(), [{ move: "r_a", after: "r_c" }]))).toEqual(["bi-period", "r_b", "r_c", "r_a"]);
    const once = applyRuleChanges(rules(), [{ move: "r_a", after: "r_b" }]);
    expect(ids(once)).toEqual(["bi-period", "r_b", "r_a", "r_c"]);
    expect(applyRuleChanges(once.rules, [{ move: "r_a", after: "r_b" }]).rules).toEqual(once.rules);
    // Next to a rule that has gone, or to itself: where it was.
    expect(ids(applyRuleChanges(rules(), [{ move: "r_a", after: "r_zz" }]))).toEqual(["bi-period", "r_a", "r_b", "r_c"]);
    expect(ids(applyRuleChanges(rules(), [{ move: "r_a", after: "r_a" }]))).toEqual(["bi-period", "r_a", "r_b", "r_c"]);
  });

  it("adds once, never deletes a built-in, and leaves out changes to rules that have gone", () => {
    const add = { add: { id: "r_d", text: "D", createdAt: 5 } };
    const out = applyRuleChanges(rules(), [add, add, { remove: "bi-period" }, { remove: "r_a" }, { id: "r_zz", off: true }, { move: "r_c", before: "r_zz" }]);
    expect(out.rules).toEqual([
      { id: "bi-period", text: "x", builtin: true },
      { id: "r_b", text: "B", builtin: false, off: true },
      { id: "r_c", text: "C", builtin: false },
      { id: "r_d", text: "D", builtin: false, createdAt: 5 }
    ]);
    expect(out.full).toBe(false);
    expect(applyRuleChanges(rules(), "junk").rules).toEqual(rules());
  });

  it("leaves out an add with no room for it, and says so", () => {
    const many = Array.from({ length: MAX_RULES }, (_, i) => ({ id: "r_" + i, text: "R" + i, builtin: false }));
    const out = applyRuleChanges(many, [{ add: { id: "r_new", text: "New" } }, { id: "r_0", off: true }]);
    expect(out.full).toBe(true);
    expect(out.rules).toHaveLength(MAX_RULES);
    expect(out.rules[0].off).toBe(true);
  });
});

describe("staffError", () => {
  const named = (n) => Array.from({ length: n }, (_, k) => ({ name: `Coach ${k + 1}` }));

  it("refuses more than twenty named staff members, and counts only named rows", () => {
    expect(staffError(named(21))).toBe("A team can have at most 20 staff members.");
    expect(staffError(named(20))).toBeNull();
    expect(staffError([...named(20), { name: "" }, { name: "  " }, null])).toBeNull();
    expect(staffError(undefined)).toBeNull();
    expect(staffError("junk")).toBeNull();
  });
});

describe("getStaff", () => {
  it("reads the staff list, or for a team from before there was one, its head coach, assistant and manager", () => {
    const list = [{ role: "Physio", name: "Pat", mobile: "", email: "", photo: "" }];
    expect(getStaff({ staff: list, headCoach: "Byron" })).toBe(list);
    expect(getStaff({ staff: [], headCoach: "Byron" })).toEqual([]);
    expect(getStaff({ headCoach: "Byron", headCoachContact: "0400 111 222", manager: "Alex" })).toEqual([
      { role: "Head coach", name: "Byron", mobile: "0400 111 222", email: "", photo: "" },
      { role: "Manager", name: "Alex", mobile: "", email: "", photo: "" }
    ]);
    expect(getStaff(undefined)).toEqual([]);
    expect(getStaff(null)).toEqual([]);
  });
});

describe("sanitizeLogo", () => {
  it("accepts only reasonably-sized image data URLs", () => {
    expect(sanitizeLogo("data:image/png;base64,AAA")).toBe("data:image/png;base64,AAA");
    expect(sanitizeLogo("https://evil.example/logo.png")).toBe("");
    expect(sanitizeLogo("data:text/html;base64,AAA")).toBe("");
    expect(sanitizeLogo("data:image/png;base64," + "A".repeat(400000))).toBe("");
  });
});

describe("sanitizeTrainingSessions", () => {
  it("builds weekly dashboard sessions from wizard rows", () => {
    const out = sanitizeTrainingSessions([
      { weekday: 2, time: "17:00", endTime: "18:00", location: "Perry Park" },
      { weekday: "4", time: "16:30", location: "" }
    ]);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ title: "Training", kind: "training", recur: "weekly", weekday: 2, time: "17:00", endTime: "18:00", location: "Perry Park" });
    expect(out[0].id).toBeTruthy();
    expect(out[1]).toMatchObject({ weekday: 4, time: "16:30" });
    expect(out[1]).not.toHaveProperty("endTime"); // omitted, dashboard defaults apply
  });

  it("drops rows with bad weekdays or times, keeps custom titles, caps the list", () => {
    const out = sanitizeTrainingSessions([
      { weekday: 7, time: "17:00" },          // bad weekday
      { weekday: 2, time: "25:99" },           // bad time
      { weekday: 2, time: "17:00", title: "Goalkeeper clinic" },
      null
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].title).toBe("Goalkeeper clinic");
    expect(sanitizeTrainingSessions(Array.from({ length: 20 }, () => ({ weekday: 2, time: "17:00" })))).toHaveLength(7);
    expect(sanitizeTrainingSessions("junk")).toEqual([]);
  });
});

describe("parents see", () => {
  it("defaults: live score and lineup on, plan and minutes off", () => {
    expect(DEFAULT_PARENTS_SEE).toEqual({ planBeforeKickoff: false, liveScore: true, liveLineup: true, ownChildMinutes: false, everyoneMinutes: false, unityTrophy: false });
    expect(teamParentsSee(undefined)).toEqual(DEFAULT_PARENTS_SEE);
    expect(teamParentsSee({})).toEqual(DEFAULT_PARENTS_SEE);
  });

  it("merges saved flags over the defaults", () => {
    expect(teamParentsSee({ parentsSee: { planBeforeKickoff: true, liveScore: false } }))
      .toEqual({ planBeforeKickoff: true, liveScore: false, liveLineup: true, ownChildMinutes: false, everyoneMinutes: false, unityTrophy: false });
  });

  it("has a sentence-case label for every key, grouped in game order", () => {
    expect(Object.keys(PARENTS_SEE_LABELS).sort()).toEqual(Object.keys(DEFAULT_PARENTS_SEE).sort());
    expect(PARENTS_SEE_LABELS.planBeforeKickoff).toBe("Lineup and sub plan before kick-off");
    expect(PARENTS_SEE_LABELS.everyoneMinutes).toBe("Everyone's minutes after the game");
    expect(PARENTS_SEE_GROUPS.map((g) => g.title)).toEqual(["Before kick-off", "During the game", "After the game", "At training"]);
    expect(PARENTS_SEE_GROUPS.flatMap((g) => g.keys).sort()).toEqual(Object.keys(DEFAULT_PARENTS_SEE).sort());
  });

  it("sanitizeParentsSee coerces to booleans and drops unknown keys", () => {
    const out = sanitizeParentsSee({ planBeforeKickoff: 1, liveScore: "", ownChildMinutes: "yes", hack: true });
    expect(out).toEqual({ planBeforeKickoff: true, liveScore: false, liveLineup: true, ownChildMinutes: true, everyoneMinutes: false, unityTrophy: false });
    expect(out).not.toHaveProperty("hack");
  });

  it("sanitizeParentsSee returns defaults for junk input", () => {
    expect(sanitizeParentsSee(null)).toEqual(DEFAULT_PARENTS_SEE);
    expect(sanitizeParentsSee("junk")).toEqual(DEFAULT_PARENTS_SEE);
    expect(sanitizeParentsSee([])).toEqual(DEFAULT_PARENTS_SEE);
  });
});

describe("rules", () => {
  const custom = (id, text, extra = {}) => ({ id, text, builtin: false, ...extra });

  const ALL6 = ["bi-period", "bi-gk-break", "bi-rating-zero", "bi-weak-wide", "bi-no-double-bench", "bi-sticky-positions"];

  it("BUILTIN_RULES covers all six ids; DEFAULT_RULES seeds all six, switched on, in priority order", () => {
    expect(Object.keys(BUILTIN_RULES)).toEqual(ALL6);
    expect(DEFAULT_RULES).toEqual([
      { id: "bi-period", text: "Everyone available plays in every half", builtin: true },
      { id: "bi-gk-break", text: "Keeper changes only at the break", builtin: true },
      { id: "bi-rating-zero", text: "Nobody plays a spot they're rated 0 in", builtin: true },
      { id: "bi-weak-wide", text: BUILTIN_RULES["bi-weak-wide"], builtin: true },
      { id: "bi-no-double-bench", text: BUILTIN_RULES["bi-no-double-bench"], builtin: true },
      { id: "bi-sticky-positions", text: BUILTIN_RULES["bi-sticky-positions"], builtin: true }
    ]);
  });

  it("teamRules on a team holding the old three rules returns all six, in order, the new three on", () => {
    const old = [
      { id: "bi-period", text: "Everyone available plays in both halves", builtin: true, off: true },
      custom("r_a", "Twins never on together"),
      { id: "bi-gk-break", text: BUILTIN_RULES["bi-gk-break"], builtin: true },
      { id: "bi-rating-zero", text: BUILTIN_RULES["bi-rating-zero"], builtin: true }
    ];
    const out = teamRules({ rules: old });
    expect(out.map((r) => r.id)).toEqual(["bi-period", "r_a", "bi-gk-break", "bi-rating-zero", "bi-weak-wide", "bi-no-double-bench", "bi-sticky-positions"]);
    expect(out[0].off).toBe(true); // the coach's switch is kept
    expect(out.slice(4).every((r) => r.builtin && !r.off)).toBe(true);
    expect(old).toHaveLength(4); // the stored list isn't mutated
  });

  it("teamRules returns the team's own list, else a fresh copy of the defaults", () => {
    const own = [...DEFAULT_RULES, custom("r_a", "Twins never on together")];
    expect(teamRules({ rules: own })).toBe(own);
    const fallback = teamRules({ rules: [] });
    expect(fallback).toEqual(DEFAULT_RULES);
    expect(fallback).not.toBe(DEFAULT_RULES);
    expect(fallback[0]).not.toBe(DEFAULT_RULES[0]);
    expect(teamRules(undefined)).toEqual(DEFAULT_RULES);
    expect(teamRules({ rules: "junk" })).toEqual(DEFAULT_RULES);
  });

  it("sanitizeRules returns a fresh copy of the defaults for non-array input", () => {
    const out = sanitizeRules(null);
    expect(out).toEqual(DEFAULT_RULES);
    expect(out).not.toBe(DEFAULT_RULES);
    expect(sanitizeRules({ id: "bi-period" })).toEqual(DEFAULT_RULES);
  });

  it("keeps order and forces built-in text and flag", () => {
    const out = sanitizeRules([
      custom("r_a", "Twins never on together"),
      { id: "bi-gk-break", text: "hacked text", builtin: false },
      { id: "bi-period" },
      { id: "bi-rating-zero", text: "x", builtin: "no" }
    ]);
    expect(out.map((r) => r.id)).toEqual(["r_a", "bi-gk-break", "bi-period", "bi-rating-zero", "bi-weak-wide", "bi-no-double-bench", "bi-sticky-positions"]);
    expect(out[1]).toEqual({ id: "bi-gk-break", text: "Keeper changes only at the break", builtin: true });
    expect(out[2]).toEqual({ id: "bi-period", text: "Everyone available plays in every half", builtin: true });
    expect(out[3]).toEqual({ id: "bi-rating-zero", text: "Nobody plays a spot they're rated 0 in", builtin: true });
  });

  it("keeps a built-in's off flag, and omits the key when it is on", () => {
    const out = sanitizeRules([{ id: "bi-period", off: true }, { id: "bi-gk-break", off: false }, { id: "bi-rating-zero", off: 0 }, { id: "bi-weak-wide", off: 1 }]);
    expect(out[0]).toEqual({ id: "bi-period", text: BUILTIN_RULES["bi-period"], builtin: true, off: true });
    expect(out[1]).not.toHaveProperty("off");
    expect(out[2]).not.toHaveProperty("off");
    expect(out[3]).toEqual({ id: "bi-weak-wide", text: BUILTIN_RULES["bi-weak-wide"], builtin: true, off: true });
  });

  it("keeps a valid custom id, generates one otherwise", () => {
    const out = sanitizeRules([
      ...DEFAULT_RULES,
      custom("r_abc123", "Keep 1"),
      custom("Twins-Rule_1", "Keep 2"),
      { text: "No id" },
      custom("has spaces", "Bad id"),
      custom("x".repeat(25), "Too long"),
      custom(42, "Not a string")
    ]);
    const customs = out.filter((r) => !r.builtin);
    expect(customs.map((r) => r.text)).toEqual(["Keep 1", "Keep 2", "No id", "Bad id", "Too long", "Not a string"]);
    expect(customs[0].id).toBe("r_abc123");
    expect(customs[1].id).toBe("Twins-Rule_1");
    for (const r of customs.slice(2)) {
      expect(r.id).toMatch(/^r_[a-z0-9]+$/);
      expect(r.builtin).toBe(false);
    }
    const ids = out.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("a custom rule can't hijack a built-in id", () => {
    const out = sanitizeRules([...DEFAULT_RULES, { id: "bi-weak-wide", text: "my own text", builtin: false }]);
    expect(out[3]).toEqual({ id: "bi-weak-wide", text: BUILTIN_RULES["bi-weak-wide"], builtin: true });
  });

  it("trims and caps custom text at 160 chars, drops empty text", () => {
    const long = "a".repeat(200);
    const out = sanitizeRules([...DEFAULT_RULES, custom("r_1", "  spaced out  "), custom("r_2", long), custom("r_3", "   "), custom("r_4", ""), { id: "r_5" }, custom("r_6", 123)]);
    const customs = out.filter((r) => !r.builtin);
    expect(customs.map((r) => r.id)).toEqual(["r_1", "r_2", "r_6"]);
    expect(customs[0].text).toBe("spaced out");
    expect(customs[1].text).toHaveLength(160);
    expect(customs[2].text).toBe("123");
  });

  it("keeps createdAt only when it is a finite number, keeps off when truthy", () => {
    const out = sanitizeRules([...DEFAULT_RULES,
      custom("r_1", "A", { createdAt: 1700000000000, off: true }),
      custom("r_2", "B", { createdAt: "yesterday", off: false }),
      custom("r_3", "C", { createdAt: NaN, off: 0 })
    ]);
    const customs = out.filter((r) => !r.builtin);
    expect(customs[0]).toEqual({ id: "r_1", text: "A", builtin: false, createdAt: 1700000000000, off: true });
    expect(customs[1]).toEqual({ id: "r_2", text: "B", builtin: false });
    expect(customs[2]).toEqual({ id: "r_3", text: "C", builtin: false });
  });

  it("drops duplicate ids, first wins", () => {
    const out = sanitizeRules([...DEFAULT_RULES, custom("r_1", "First"), custom("r_1", "Second"), { id: "bi-period", off: true }]);
    expect(out.map((r) => r.id)).toEqual([...ALL6, "r_1"]);
    expect(out[0]).not.toHaveProperty("off");
    expect(out[6].text).toBe("First");
  });

  it("drops junk entries and ignores builtin:true on unknown ids", () => {
    const out = sanitizeRules([...DEFAULT_RULES, null, "string", 7, { id: "r_1", text: "Real", builtin: true }]);
    expect(out).toHaveLength(7);
    expect(out[6]).toEqual({ id: "r_1", text: "Real", builtin: false });
  });

  it("an inherited object key is not a built-in id", () => {
    const out = sanitizeRules([...DEFAULT_RULES, { id: "toString", text: "Sneaky" }, { id: "constructor" }]);
    expect(out).toHaveLength(7);
    expect(out[6]).toEqual({ id: "toString", text: "Sneaky", builtin: false });
  });

  it("caps the list at 20", () => {
    const many = Array.from({ length: 30 }, (_, i) => custom("r_" + i, "Rule " + i));
    const out = sanitizeRules([...DEFAULT_RULES, ...many]);
    expect(out).toHaveLength(20);
    expect(out.slice(0, 6)).toEqual(DEFAULT_RULES);
    expect(out[19].id).toBe("r_13");
    // Even with only custom rules, the seeded built-ins fit inside the cap.
    const onlyCustom = sanitizeRules(many);
    expect(onlyCustom).toHaveLength(20);
    expect(onlyCustom.slice(-6).map((r) => r.id)).toEqual(ALL6);
    expect(onlyCustom.slice(0, 14).map((r) => r.id)).toEqual(many.slice(0, 14).map((r) => r.id));
  });

  it("keeps a built-in's off switch even when it is ranked past the cap", () => {
    // 18 custom rules ahead of the built-ins: the cap must not drop the coach's
    // "off" on bi-rating-zero (ranked 21st) and silently re-add it switched on.
    const many = Array.from({ length: 18 }, (_, i) => custom("r_" + i, "Rule " + i));
    const out = sanitizeRules([...many, { id: "bi-period" }, { id: "bi-gk-break" }, { id: "bi-rating-zero", off: true }]);
    expect(out).toHaveLength(20);
    const rz = out.find((r) => r.id === "bi-rating-zero");
    expect(rz).toEqual({ id: "bi-rating-zero", text: BUILTIN_RULES["bi-rating-zero"], builtin: true, off: true });
    // The lowest-priority custom rules made room, not a built-in.
    expect(out.filter((r) => !r.builtin)).toHaveLength(14);
    expect(out.map((r) => r.id)).not.toContain("r_14");
  });

  it("re-appends missing seeded built-ins at the end, switched on", () => {
    const out = sanitizeRules([{ id: "bi-gk-break", off: true }, custom("r_1", "Mine")]);
    expect(out.map((r) => r.id)).toEqual(["bi-gk-break", "r_1", "bi-period", "bi-rating-zero", "bi-weak-wide", "bi-no-double-bench", "bi-sticky-positions"]);
    expect(out[0].off).toBe(true);
    expect(out[2]).toEqual({ id: "bi-period", text: BUILTIN_RULES["bi-period"], builtin: true });
    expect(out[3]).toEqual({ id: "bi-rating-zero", text: BUILTIN_RULES["bi-rating-zero"], builtin: true });
    expect(out[6]).toEqual({ id: "bi-sticky-positions", text: BUILTIN_RULES["bi-sticky-positions"], builtin: true });
    expect(sanitizeRules([])).toEqual(DEFAULT_RULES);
  });
});

describe("sanitizeCoachFields", () => {
  const EMPTY = { ratings: { GK: null, DEF: null, MID: null, FWD: null }, note: "" };

  it("returns empty ratings and note for junk input", () => {
    expect(sanitizeCoachFields(undefined)).toEqual(EMPTY);
    expect(sanitizeCoachFields(null)).toEqual(EMPTY);
    expect(sanitizeCoachFields("junk")).toEqual(EMPTY);
    expect(sanitizeCoachFields({})).toEqual(EMPTY);
    expect(sanitizeCoachFields({ ratings: "junk", note: null })).toEqual(EMPTY);
  });

  it("rounds and clamps ratings to integers 0..5", () => {
    const out = sanitizeCoachFields({ ratings: { GK: 2.4, DEF: 2.5, MID: 9, FWD: -3 } });
    expect(out.ratings).toEqual({ GK: 2, DEF: 3, MID: 5, FWD: 0 });
    expect(sanitizeCoachFields({ ratings: { GK: 0 } }).ratings.GK).toBe(0);
    expect(sanitizeCoachFields({ ratings: { GK: 5 } }).ratings.GK).toBe(5);
  });

  it("turns anything that isn't a finite number into null and drops unknown keys", () => {
    const out = sanitizeCoachFields({ ratings: { GK: null, DEF: undefined, MID: NaN, FWD: "4", CAM: 3 } });
    expect(out.ratings).toEqual({ GK: null, DEF: null, MID: null, FWD: null });
    expect(out.ratings).not.toHaveProperty("CAM");
    expect(sanitizeCoachFields({ ratings: { GK: Infinity, DEF: true } }).ratings).toEqual({ GK: null, DEF: null, MID: null, FWD: null });
  });

  it("trims the note and caps it at 400 chars", () => {
    expect(sanitizeCoachFields({ note: "  Loves the left wing  " }).note).toBe("Loves the left wing");
    expect(sanitizeCoachFields({ note: "x".repeat(500) }).note).toHaveLength(400);
    expect(sanitizeCoachFields({ note: 42 }).note).toBe("42");
    expect(sanitizeCoachFields({ note: undefined }).note).toBe("");
  });
});

describe("formationFits", () => {
  it("accepts shapes that add up to the outfield count within row limits", () => {
    expect(formationFits("2-3-1", 6)).toBe(true);
    expect(formationFits("3-4-1", 8)).toBe(true);
    expect(formationFits("2-3-1", 7)).toBe(false);
    expect(formationFits("", 6)).toBe(false);
    expect(formationFits("7", 7)).toBe(false);          // a row of 7 is too wide
    expect(formationFits("1-1-1-1-1-1", 6)).toBe(false); // six rows is too many
    expect(formationFits("1-1-1-1-2", 6)).toBe(true);
  });
});

describe("SEASON_YEAR", () => {
  it("is the year a new team is set up for, and makes a season the server keeps", () => {
    expect(SEASON_YEAR).toBe(2027);
    const season = { startISO: `${SEASON_YEAR}-01-01`, endISO: `${SEASON_YEAR}-12-31` };
    expect(sanitizeSeason(season)).toEqual({ startISO: "2027-01-01", endISO: "2027-12-31" });
    expect(seasonLabel(season)).toBe("2027");
  });
});

describe("sanitizeMatchFormat", () => {
  it("returns the age-group default for junk input", () => {
    expect(sanitizeMatchFormat(undefined, "U7")).toEqual(defaultFormatForAgeGroup("U7"));
    expect(sanitizeMatchFormat(null, "U9")).toEqual({ gameLength: 40, periods: 2, playersOnField: 7, hasGK: true, formation: "2-3-1", subInterval: 10 });
    expect(sanitizeMatchFormat("junk", "U11")).toEqual(defaultFormatForAgeGroup("U11"));
    expect(sanitizeMatchFormat({}, "U11")).toEqual(defaultFormatForAgeGroup("U11"));
  });

  it("the older age groups' defaults pass as they are: their shapes fit 9 and 11 a side", () => {
    for (const age of ["U12", "U13", "U14", "U15", "U16"]) {
      const base = defaultFormatForAgeGroup(age);
      expect(formationFits(base.formation, base.playersOnField - 1), age).toBe(true);
      expect(sanitizeMatchFormat(null, age), age).toEqual(base);
      expect(sanitizeMatchFormat({ ...base }, age), age).toEqual(base);
    }
    expect(sanitizeMatchFormat(null, "U12")).toEqual({ gameLength: 60, periods: 2, playersOnField: 9, hasGK: true, formation: "3-4-1", subInterval: 10 });
    expect(sanitizeMatchFormat(null, "U14")).toEqual({ gameLength: 60, periods: 2, playersOnField: 11, hasGK: true, formation: "4-3-3", subInterval: 10 });
    expect(sanitizeMatchFormat(null, "U16")).toEqual({ gameLength: 80, periods: 2, playersOnField: 11, hasGK: true, formation: "4-3-3", subInterval: 10 });
    // A shape that doesn't fit eleven a side falls back to one that does.
    expect(sanitizeMatchFormat({ formation: "3-4-1" }, "U13").formation).toBe("4-4-2");
  });

  it("keeps a valid format as-is", () => {
    const fmt = { gameLength: 50, periods: 4, playersOnField: 9, hasGK: true, formation: "3-3-2", subInterval: 12 };
    expect(sanitizeMatchFormat(fmt, "U9")).toEqual(fmt);
  });

  it("rounds and clamps the numbers, coerces hasGK, keeps defaults for junk values", () => {
    const out = sanitizeMatchFormat({ gameLength: 500, periods: 0, playersOnField: "9.4", hasGK: 1, subInterval: 1.6 }, "U9");
    expect(out).toMatchObject({ gameLength: 120, periods: 1, playersOnField: 9, hasGK: true, subInterval: 2 });
    expect(sanitizeMatchFormat({ gameLength: 5, periods: 9, playersOnField: 40, subInterval: 99 }, "U9"))
      .toMatchObject({ gameLength: 10, periods: 4, playersOnField: 11, subInterval: 45 });
    expect(sanitizeMatchFormat({ gameLength: "abc", periods: NaN, playersOnField: null, subInterval: {} }, "U9"))
      .toMatchObject({ gameLength: 40, periods: 2, playersOnField: 7, subInterval: 10 });
    expect(sanitizeMatchFormat({ gameLength: true, periods: "", playersOnField: [], subInterval: undefined }, "U9"))
      .toMatchObject({ gameLength: 40, periods: 2, playersOnField: 7, subInterval: 10 });
    expect(sanitizeMatchFormat({ hasGK: 0 }, "U9").hasGK).toBe(false);
  });

  it("keeps a formation that fits the outfield count, trimmed", () => {
    expect(sanitizeMatchFormat({ formation: " 3-2-1 " }, "U9").formation).toBe("3-2-1");
    expect(sanitizeMatchFormat({ formation: "2-1-2-1" }, "U9").formation).toBe("2-1-2-1");
    expect(sanitizeMatchFormat({ playersOnField: 4, hasGK: false, formation: "1-2-1" }, "U7").formation).toBe("1-2-1");
    expect(sanitizeMatchFormat({ formation: "6" }, "U9").formation).toBe("6"); // one row of six is the widest allowed
  });

  it("falls back to the planner's default shape when the formation doesn't fit", () => {
    expect(sanitizeMatchFormat({ formation: "4-4-2" }, "U9").formation).toBe("2-3-1");   // 10 outfield, only 6 on
    expect(sanitizeMatchFormat({ formation: "1-1-1-1-1-1" }, "U9").formation).toBe("2-3-1"); // too many rows
    expect(sanitizeMatchFormat({ formation: "abc" }, "U9").formation).toBe("2-3-1");
    expect(sanitizeMatchFormat({ formation: "" }, "U9").formation).toBe("2-3-1");
    expect(sanitizeMatchFormat({ formation: null }, "U9").formation).toBe("2-3-1");
    expect(sanitizeMatchFormat({ formation: "2-3-1".repeat(10) }, "U9").formation).toBe("2-3-1"); // over 20 chars
  });

  it("re-fits the default formation when the player count or GK changes without one", () => {
    expect(sanitizeMatchFormat({ playersOnField: 9 }, "U9")).toMatchObject({ playersOnField: 9, hasGK: true, formation: "3-3-2" });
    expect(sanitizeMatchFormat({ hasGK: false }, "U9")).toMatchObject({ playersOnField: 7, hasGK: false, formation: "2-3-2" });
    expect(sanitizeMatchFormat({ playersOnField: 11, hasGK: false }, "U11").formation).toBe("4-4-3");
    expect(sanitizeMatchFormat({ playersOnField: 3, hasGK: true }, "U7").formation).toBe("2");
  });
});

describe("season window", () => {
  it("sanitizeSeason keeps a valid ordered pair and trims", () => {
    expect(sanitizeSeason({ startISO: " 2027-02-01 ", endISO: "2027-11-30" })).toEqual({ startISO: "2027-02-01", endISO: "2027-11-30" });
    expect(sanitizeSeason({ startISO: "2026-06-01", endISO: "2026-06-01" })).toEqual({ startISO: "2026-06-01", endISO: "2026-06-01" }); // one day is fine
  });

  it("sanitizeSeason returns null for junk, half-filled, invalid, inverted or over-cap windows", () => {
    expect(sanitizeSeason(null)).toBeNull();
    expect(sanitizeSeason("2026")).toBeNull();
    expect(sanitizeSeason({})).toBeNull();
    expect(sanitizeSeason({ startISO: "2026-02-01" })).toBeNull();
    expect(sanitizeSeason({ startISO: "", endISO: "2026-11-30" })).toBeNull();
    expect(sanitizeSeason({ startISO: "2026-02-30", endISO: "2026-11-30" })).toBeNull(); // not a real date
    expect(sanitizeSeason({ startISO: "01/02/2026", endISO: "2026-11-30" })).toBeNull();
    expect(sanitizeSeason({ startISO: "2026-11-30", endISO: "2026-02-01" })).toBeNull(); // inverted
    expect(sanitizeSeason({ startISO: "2026-01-01", endISO: "2027-07-02" })).toBeNull(); // > 18 months
    expect(sanitizeSeason({ startISO: "2026-01-01", endISO: "2027-07-01" })).toEqual({ startISO: "2026-01-01", endISO: "2027-07-01" }); // exactly 18 months
  });

  it("teamSeason returns the stored window, else the calendar year of todayISO", () => {
    expect(teamSeason({ season: { startISO: "2027-02-01", endISO: "2027-11-30" } }, "2026-09-07")).toEqual({ startISO: "2027-02-01", endISO: "2027-11-30" });
    expect(teamSeason({}, "2026-09-07")).toEqual({ startISO: "2026-01-01", endISO: "2026-12-31" });
    expect(teamSeason(undefined, "2027-01-01")).toEqual({ startISO: "2027-01-01", endISO: "2027-12-31" });
    expect(teamSeason({ season: { startISO: "bad", endISO: "2027-11-30" } }, "2026-12-31")).toEqual({ startISO: "2026-01-01", endISO: "2026-12-31" });
    const y = String(new Date().getFullYear());
    expect(teamSeason({})).toEqual({ startISO: `${y}-01-01`, endISO: `${y}-12-31` }); // defaults to today
  });

  it("seasonLabel: one year, or 'YYYY/YY' across a boundary", () => {
    expect(seasonLabel({ startISO: "2026-01-01", endISO: "2026-12-31" })).toBe("2026");
    expect(seasonLabel({ startISO: "2026-10-01", endISO: "2027-03-31" })).toBe("2026/27");
    expect(seasonLabel({ startISO: "2029-10-01", endISO: "2030-03-31" })).toBe("2029/30");
  });

  it("seasonYears lists the distinct years ascending", () => {
    expect(seasonYears({ startISO: "2026-01-01", endISO: "2026-12-31" })).toEqual([2026]);
    expect(seasonYears({ startISO: "2026-10-01", endISO: "2027-03-31" })).toEqual([2026, 2027]);
    expect(seasonYears({})).toEqual([]);
  });

  it("seasonMonths walks from the start month to the end month, across a year boundary", () => {
    expect(seasonMonths({ startISO: "2027-02-15", endISO: "2027-04-30" })).toEqual([
      { year: 2027, month: 1 }, { year: 2027, month: 2 }, { year: 2027, month: 3 }
    ]);
    expect(seasonMonths({ startISO: "2026-11-01", endISO: "2027-01-31" })).toEqual([
      { year: 2026, month: 10 }, { year: 2026, month: 11 }, { year: 2027, month: 0 }
    ]);
    expect(seasonMonths({ startISO: "2026-01-01", endISO: "2026-12-31" })).toHaveLength(12);
    expect(seasonMonths({ startISO: "2026-12-31", endISO: "2026-01-01" })).toEqual([]);
  });
});

describe("playing kit — the team's kit and a game's", () => {
  it("knows the club's two kits, and takes nothing else", async () => {
    const { KITS, sanitizeStrip } = await import("@/lib/teamSetup");
    expect(KITS.map((k) => [k.strip, k.side, k.name, k.colour])).toEqual([["Red", "Home", "home kit", "red"], ["Blue", "Away", "away kit", "blue"]]);
    expect(["Red", "Blue", "red", "Green", "", null, undefined, 1, {}].map(sanitizeStrip)).toEqual(["Red", "Blue", "", "", "", "", "", "", ""]);
  });

  it("a game wears its own kit when switched, else the team's, else none", async () => {
    const { gameKit } = await import("@/lib/teamSetup");
    expect(gameKit({ strip: "Red" }, {})).toMatchObject({ strip: "Red", name: "home kit", colour: "red", from: "team" });
    expect(gameKit({ strip: "Red" }, { strip: "Blue" })).toMatchObject({ strip: "Blue", name: "away kit", from: "game" });
    expect(gameKit({}, { strip: "Blue" })).toMatchObject({ strip: "Blue", from: "game" });
    expect(gameKit({ strip: "Red" }, { strip: "Purple" })).toMatchObject({ strip: "Red", from: "team" });
    expect(gameKit({}, {})).toBeNull();
    expect(gameKit(undefined, undefined)).toBeNull();
  });
});

import { sanitizeSuggestCoaches, canSuggest } from "@/lib/teamSetup";

describe("Suggest: which teams and which coaches", () => {
  it("sanitizeSuggestCoaches keeps valid emails, lowercased, once, at most 20", () => {
    expect(sanitizeSuggestCoaches([" Coach@A.com ", "coach@a.com", "nope", 7, null, "b@b.co"])).toEqual(["coach@a.com", "b@b.co"]);
    expect(sanitizeSuggestCoaches("coach@a.com")).toEqual([]);
    expect(sanitizeSuggestCoaches(Array.from({ length: 30 }, (_, i) => `c${i}@a.com`))).toHaveLength(20);
  });

  it("canSuggest needs the team's switch on and the coach ticked", () => {
    const team = { features: { suggest: true }, suggestCoaches: ["coach@a.com"] };
    expect(canSuggest(team, "Coach@A.com")).toBe(true);
    expect(canSuggest(team, "other@a.com")).toBe(false);
    expect(canSuggest({ ...team, features: { suggest: false } }, "coach@a.com")).toBe(false);
    expect(canSuggest({ suggestCoaches: ["coach@a.com"] }, "coach@a.com")).toBe(false); // off by default
    expect(canSuggest(team, "")).toBe(false); // team-code mode has no email
    expect(canSuggest(team, null)).toBe(false);
  });
});

import { friendlyCode } from "@/lib/teamSetup";

// The team code the server makes up when the setup sends none (app/api/teams):
// two words and a number, easy to read out, drawn with Web Crypto.
describe("friendlyCode — a team code made up", () => {
  const SHAPE = /^(red|gold|swift|lucky|mighty|brave|flying|rapid)-(kanga|roo|striker|keeper|winger|boot|goal|eagle)-[1-9]\d$/;

  it("is two words and a number from 10 to 99, joined by dashes", () => {
    for (let i = 0; i < 200; i++) expect(friendlyCode()).toMatch(SHAPE);
  });

  it("varies from one code to the next", () => {
    const codes = new Set(Array.from({ length: 50 }, () => friendlyCode()));
    expect(codes.size).toBeGreaterThan(40);
  });

  it("takes each part from crypto.getRandomValues, the whole range of each", () => {
    const spy = vi.spyOn(globalThis.crypto, "getRandomValues");
    for (const p of [[0, 0, 0], [7, 15, 89], [4294967295, 4294967295, 4294967295]]) spy.mockImplementationOnce((arr) => { arr.set(p); return arr; });
    try {
      expect([friendlyCode(), friendlyCode(), friendlyCode()]).toEqual(["red-kanga-10", "rapid-eagle-99", "rapid-eagle-85"]);
      expect(spy).toHaveBeenCalledTimes(3);
      expect(spy.mock.calls[0][0]).toBeInstanceOf(Uint32Array);
      expect(spy.mock.calls[0][0]).toHaveLength(3);
    } finally { spy.mockRestore(); }
  });
});

import { sanitizeClub, sanitizeKit, kitOver, teamKits, gameKit, kitLabel } from "@/lib/teamSetup";

describe("a team's club and the colours of its two kits", () => {
  it("sanitizeClub keeps a directory club as its key, and any other club as typed", () => {
    expect(sanitizeClub("brisbane-city")).toBe("brisbane-city");
    expect(sanitizeClub("  Brisbane   City FC ")).toBe("brisbane-city");
    expect(sanitizeClub("uq fc")).toBe("uqfc");
    expect(sanitizeClub("  Valley   Wanderers FC ")).toBe("Valley Wanderers FC");
    expect(sanitizeClub("x".repeat(200))).toHaveLength(80);
  });

  it("sanitizeClub answers no club for anything that is not a name", () => {
    for (const v of ["", "   ", null, undefined, 7, ["brisbane-city"], { key: "brisbane-city" }]) expect(sanitizeClub(v)).toBe("");
  });

  it("sanitizeKit keeps the home and away colours that are in the palette, and drops the rest", () => {
    expect(sanitizeKit({ home: "sky", away: "navy" })).toEqual({ home: "sky", away: "navy" });
    expect(sanitizeKit({ home: "sky", away: "teal", third: "red" })).toEqual({ home: "sky" });
    expect(sanitizeKit({ home: "Sky", away: 7 })).toEqual({});
    for (const v of [null, undefined, "sky", ["sky", "navy"], 3, {}]) expect(sanitizeKit(v)).toEqual({});
  });

  it("kitOver puts each kit sent over the colours stored, takes one away for \"\" or null, and leaves the rest", () => {
    const stored = { home: "sky", away: "navy" };
    expect(kitOver(stored, { home: "green" })).toEqual({ home: "green", away: "navy" });
    expect(kitOver(stored, { away: "" })).toEqual({ home: "sky" });
    expect(kitOver(stored, { home: null, away: "white" })).toEqual({ away: "white" });
    // A colour not in the palette, or anything else, leaves that kit as it is.
    expect(kitOver(stored, { home: "teal", away: 7 })).toEqual(stored);
    for (const sent of [{}, null, undefined, "green", ["green"]]) expect(kitOver(stored, sent)).toEqual(stored);
    expect(kitOver(undefined, { home: "green" })).toEqual({ home: "green" });
    expect(kitOver({ home: "teal", away: "navy" }, {})).toEqual({ away: "navy" });
    expect(stored).toEqual({ home: "sky", away: "navy" }); // not changed in place
  });

  it("teamKits: a team that chose no colours has the red home kit and blue away kit it always had", () => {
    for (const team of [undefined, null, {}, { kit: {} }, { kit: { home: "teal" } }]) {
      expect(teamKits(team)).toEqual([
        { strip: "Red", side: "Home", name: "home kit", colour: "red", hex: "#C8102E" },
        { strip: "Blue", side: "Away", name: "away kit", colour: "blue", hex: "#2857C4" }
      ]);
    }
  });

  it("teamKits: the team's colours, by name and swatch, with the stored strip unchanged", () => {
    expect(teamKits({ kit: { home: "sky", away: "navy" } })).toEqual([
      { strip: "Red", side: "Home", name: "home kit", colour: "sky blue", hex: "#6CB4EE" },
      { strip: "Blue", side: "Away", name: "away kit", colour: "navy", hex: "#14213D" }
    ]);
    // One side chosen: the other keeps its old colour and word. Royal blue chosen is said in full.
    expect(teamKits({ kit: { home: "green" } }).map((k) => k.colour)).toEqual(["green", "blue"]);
    expect(teamKits({ kit: { away: "blue" } }).map((k) => k.colour)).toEqual(["red", "royal blue"]);
  });

  it("gameKit says the kit in the team's colours, for the team's usual kit and for a game switched", () => {
    const team = { strip: "Red", kit: { home: "sky", away: "navy" } };
    expect(gameKit(team, {})).toEqual({ strip: "Red", side: "Home", name: "home kit", colour: "sky blue", hex: "#6CB4EE", from: "team" });
    expect(gameKit(team, { strip: "Blue" })).toEqual({ strip: "Blue", side: "Away", name: "away kit", colour: "navy", hex: "#14213D", from: "game" });
    expect(gameKit({ kit: { home: "sky" } }, {})).toBeNull();
    expect(gameKit({ strip: "Blue" }, {})).toMatchObject({ colour: "blue", hex: "#2857C4" });
  });

  it("kitLabel names a kit by its colour, as the old red and blue kits were", () => {
    expect(kitLabel(gameKit({ strip: "Red" }, {}))).toBe("Red kit");
    expect(kitLabel(gameKit({ strip: "Red" }, { strip: "Blue" }))).toBe("Blue kit");
    expect(kitLabel(gameKit({ strip: "Red", kit: { home: "sky" } }, {}))).toBe("Sky blue kit");
    expect(kitLabel(null)).toBe("");
  });
});

describe("parents see: the Unity Trophy", () => {
  it("the switch is offered only to a team that uses the trophy", () => {
    expect(parentsSeeGroups({}).flatMap((g) => g.keys)).not.toContain("unityTrophy");
    expect(parentsSeeGroups({}).map((g) => g.title)).toEqual(["Before kick-off", "During the game", "After the game"]);
    expect(parentsSeeGroups({ unityTrophy: true }).at(-1)).toEqual({ title: "At training", keys: ["unityTrophy"] });
  });
  it("parents see it only with the trophy on for the team and the coach's switch on", () => {
    expect(parentsSeeUnity({ features: { unityTrophy: true }, parentsSee: { unityTrophy: true } })).toBe(true);
    expect(parentsSeeUnity({ features: { unityTrophy: true } })).toBe(false);
    expect(parentsSeeUnity({ parentsSee: { unityTrophy: true } })).toBe(false);
    expect(parentsSeeUnity(undefined)).toBe(false);
  });
});
