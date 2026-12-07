import { describe, it, expect } from "vitest";
import { planClubOf, planSummaries, planByKey, planForDate, planToShow, weekLabel, setupLines, addDaysISO } from "@/lib/sessionPlans";

// The club's session plans as data (lib/sessionPlans.js): what the library
// holds, which week a plan covers, and which plan a coach is shown.
const plans = planSummaries("olympic-fc");

describe("the library", () => {
  it("lists Cycle 1, weeks 1 to 5, oldest first, each a Monday to Sunday", () => {
    expect(plans.map((p) => p.key)).toEqual(["cycle1-week1", "cycle1-week2", "cycle1-week3", "cycle1-week4", "cycle1-week5"]);
    expect(plans.map((p) => p.weekOf)).toEqual(["2027-01-11", "2027-01-18", "2027-01-25", "2027-02-01", "2027-02-08"]);
    for (const p of plans) {
      expect(new Date(p.weekOf + "T00:00:00Z").getUTCDay()).toBe(1);
      expect(p.weekEnds).toBe(addDaysISO(p.weekOf, 6));
      expect(p.title).toBe(`Cycle ${p.cycle} · Week ${p.week}`);
      expect(p.focus.skill).toBeTruthy();
      expect(p.sessions).toHaveLength(3);
    }
  });

  it("holds every plan in full, in the shape the screen reads", () => {
    for (const p of plans) {
      const plan = planByKey("olympic-fc", p.key);
      expect(plan.format).toBe("footballmgr-session-plan");
      expect(plan.version).toBe(1);
      expect(plan.weekOf).toBe(p.weekOf);
      expect(Array.isArray(plan.kit) && plan.kit.length).toBeTruthy();
      expect(plan.focus.points.length).toBeGreaterThan(0);
      for (const s of plan.sessions) {
        expect(s.title && s.kind && s.mins).toBeTruthy();
        // The blocks never run longer than the session.
        expect(s.blocks.reduce((n, b) => n + b.mins, 0)).toBeLessThanOrEqual(s.mins);
        for (const b of s.blocks) {
          expect(b.name).toBeTruthy();
          expect(b.rules.every((r) => typeof r === "string" && r)).toBe(true);
          for (const row of b.setup || []) expect(setupLines(row.v).every((l) => l.text)).toBe(true);
          if (b.stages) expect(b.stages.reduce((n, st) => n + st.mins, 0)).toBe(b.mins);
        }
      }
    }
  });

  it("gives nothing for a plan or a club it doesn't hold", () => {
    expect(planByKey("olympic-fc", "cycle9-week9")).toBeNull();
    expect(planByKey("olympic-fc", "constructor")).toBeNull();
    expect(planByKey("lions-fc", "cycle1-week1")).toBeNull();
    expect(planSummaries("lions-fc")).toEqual([]);
  });
});

describe("whose plans a team gets", () => {
  it("its club's, and Olympic FC's when it has no club set", () => {
    expect(planClubOf({ club: "olympic-fc" })).toBe("olympic-fc");
    expect(planClubOf({ club: "lions-fc" })).toBe("lions-fc");
    expect(planClubOf({})).toBe("olympic-fc");
    expect(planClubOf(null)).toBe("olympic-fc");
  });
});

describe("which plan is shown", () => {
  it("a date gets the plan whose Monday to Sunday holds it", () => {
    expect(planForDate(plans, "2027-01-11").key).toBe("cycle1-week1");
    expect(planForDate(plans, "2027-01-17").key).toBe("cycle1-week1");
    expect(planForDate(plans, "2027-01-18").key).toBe("cycle1-week2");
    expect(planForDate(plans, "2027-01-10")).toBeNull();
    expect(planForDate(plans, "2027-02-15")).toBeNull();
    expect(planForDate(null, "2027-01-11")).toBeNull();
  });

  it("this week's, else the next to come, else the last", () => {
    expect(planToShow(plans, "2027-01-27")).toMatchObject({ when: "now", plan: { key: "cycle1-week3" } });
    expect(planToShow(plans, "2026-12-08")).toMatchObject({ when: "next", plan: { key: "cycle1-week1" } });
    expect(planToShow(plans, "2027-03-01")).toMatchObject({ when: "past", plan: { key: "cycle1-week5" } });
    expect(planToShow([], "2027-01-27")).toBeNull();
    expect(planToShow(null, "2027-01-27")).toBeNull();
  });
});

describe("wording", () => {
  it("names a week by its days", () => {
    expect(weekLabel("2027-01-11", "2027-01-17")).toBe("11 to 17 Jan 2027");
    expect(weekLabel("2027-01-25", "2027-01-31")).toBe("25 to 31 Jan 2027");
    expect(weekLabel("2027-02-22")).toBe("22 to 28 Feb 2027");
    expect(weekLabel("2027-03-29")).toBe("29 Mar to 4 Apr 2027");
    expect(weekLabel("2026-12-28")).toBe("28 Dec 2026 to 3 Jan 2027");
  });

  it("a size given by age band reads one line a band", () => {
    expect(setupLines("2 pitches of 4v2")).toEqual([{ band: "", text: "2 pitches of 4v2" }]);
    expect(setupLines({ "U9–U10": "25 × 20m", default: "30 × 20m" })).toEqual([{ band: "U9–U10", text: "25 × 20m" }, { band: "Other ages", text: "30 × 20m" }]);
  });
});
