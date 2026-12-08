import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { sanitizePlan } from "@/lib/sessionPlan";
import { asWritten, planStrings, looseText, weekOfLabel, snapBox, planFromCopy, buildCopyPrompt, COPY_SCHEMA } from "@/lib/sessionPlanCheck";

// A plan read from its PDF alone (lib/sessionPlanCheck.js): the check that
// every line is on its page as written, the week a plan prints, and a
// diagram's box moved onto its panel.
const week = (n) => JSON.parse(fs.readFileSync(path.join(process.cwd(), "lib", "sessionPlans", `session-plan-cycle1-week${n}.json`), "utf8"));
const copy = (v) => JSON.parse(JSON.stringify(v));

// The club's PDFs aren't kept in the project, so a plan's pages are stood in
// for by its own words: each block's on its page, the plan's own on page 1,
// headings in capitals and letter-spaced the way the PDF sets them.
function pagesOfPlan(plan) {
  const pages = Array.from({ length: plan.source.pages }, () => []);
  for (const { path: at, value, pages: on } of planStrings(plan)) {
    const shown = /\.(kind|name|tag)$/.test(at) ? value.toUpperCase().split("").join(" ") : value;
    pages[(on ? on[0] : 1) - 1].push(shown);
  }
  return pages.map((p) => p.join("\n"));
}

describe("asWritten", () => {
  it("flags nothing in any of the five reference plans against their pages", () => {
    for (const n of [1, 2, 3, 4, 5]) {
      const plan = week(n);
      expect(planStrings(plan).length).toBeGreaterThan(190);
      expect(asWritten(plan, pagesOfPlan(plan))).toEqual([]);
    }
  });

  it("flags a changed number and a reworded sentence at their paths", () => {
    const plan = week(1), pages = pagesOfPlan(plan);
    const wrong = copy(plan);
    const b = wrong.sessions[0].blocks[1];
    expect(b.setup[0].v).toBe("30 × 20m, 3 zones of 10m");
    b.setup[0].v = "30 × 25m, 3 zones of 10m";
    b.rules[2] = "Swap the defenders every 4 minutes.";
    expect(asWritten(wrong, pages)).toEqual([
      { path: "sessions.0.blocks.1.setup.0.v", page: 2 },
      { path: "sessions.0.blocks.1.rules.2", page: 2 }
    ]);
  });

  it("looks on the block's own page, not anywhere in the PDF", () => {
    const plan = week(1), pages = pagesOfPlan(plan);
    const moved = copy(plan);
    moved.sessions[0].blocks[1].ask = plan.sessions[1].blocks[0].ask;
    expect(plan.sessions[1].blocks[0].page).not.toBe(2);
    expect(asWritten(moved, pages)).toEqual([{ path: "sessions.0.blocks.1.ask", page: 2 }]);
  });

  it("passes a set-up value that joins two items when each is on the page", () => {
    const plan = week(1);
    const joined = copy(plan);
    joined.sessions[0].blocks[1].setup = [{ k: "Players", v: "2 grids of 6 · navy GK + 3 v red 2" }];
    const pages = pagesOfPlan(plan);
    pages[1] += "\n2 grids of 6\n20 × 15m\nNavy GK + 3 v red 2";
    expect(asWritten(joined, pages)).toEqual([]);
    joined.sessions[0].blocks[1].setup[0].v = "2 grids of 6 · navy GK + 4 v red 2";
    expect(asWritten(joined, pages).map((f) => f.path)).toEqual(["sessions.0.blocks.1.setup.0.v"]);
  });

  it("reads '&' as 'and', ignores case, spacing and punctuation, and takes either reading order of a page", () => {
    expect(looseText("Passing & Receiving — 30 × 20m!")).toBe("passingandreceiving30×20m");
    const plan = sanitizePlan({ ...week(1), sessions: [{ n: 1, kind: "Session", title: "One", mins: 10, blocks: [{ n: 1, name: "Rondo", mins: 10, page: 1, rules: ["Two touches, then swap ends."] }] }] });
    const rest = planStrings(plan).filter((s) => !s.path.includes("rules")).map((s) => s.value).join("\n");
    expect(asWritten(plan, [rest + "\nthen swap ends. Two touches"]).map((f) => f.path)).toEqual(["sessions.0.blocks.0.rules.0"]);
    expect(asWritten(plan, [rest + "\nthen swap ends. Two touches\f" + rest + "\nTWO TOUCHES,\nTHEN SWAP ENDS"])).toEqual([]);
  });
});

describe("weekOfLabel", () => {
  it("turns the week a plan prints into its Monday near today", () => {
    expect(weekOfLabel("11 Jan", "2026-12-08")).toBe("2027-01-11");
    expect(weekOfLabel("w/b 8 February", "2026-12-08")).toBe("2027-02-08");
    expect(weekOfLabel("11 Jan", "2027-01-20")).toBe("2027-01-11");
  });
  it("gives nothing when no year near today makes it a Monday, or there is no date", () => {
    expect(weekOfLabel("12 Jan", "2026-12-08")).toBe("");
    expect(weekOfLabel("11 Jan", "2027-09-01")).toBe("");
    expect(weekOfLabel("Week 1", "2026-12-08")).toBe("");
    expect(weekOfLabel("", "2026-12-08")).toBe("");
  });
});

describe("snapBox", () => {
  // A grey page 200 × 100 with a white panel at x 40..119, y 30..79.
  const W = 200, H = 100;
  const drawn = () => {
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const v = x >= 40 && x < 120 && y >= 30 && y < 80 ? 255 : 120;
      data.set([v, v, v, 255], (y * W + x) * 4);
    }
    return { width: W, height: H, getContext: () => ({ getImageData: () => ({ data }) }) };
  };
  it("moves each edge of a rough box onto the panel's edge", () => {
    expect(snapBox(drawn(), [0.17, 0.33, 0.45, 0.44])).toEqual([0.2, 0.3, 0.4, 0.5]);
  });
  it("leaves an edge with no change near it where it was, and a box it can't look at alone", () => {
    expect(snapBox(drawn(), [0.7, 0.1, 0.2, 0.1])).toEqual([0.7, 0.1, 0.2, 0.1]);
    expect(snapBox(null, [0.1, 0.1, 0.2, 0.2])).toEqual([0.1, 0.1, 0.2, 0.2]);
    expect(snapBox({ width: W, height: H, getContext: () => { throw new Error("no canvas"); } }, [0.1, 0.1, 0.2, 0.2])).toEqual([0.1, 0.1, 0.2, 0.2]);
  });
});

// A plan the way the model sends it: every key there, gaps empty.
export function copyOf(plan) {
  const s = (v) => v || "";
  return {
    title: plan.title, cycle: plan.cycle || 0, week: plan.week || 0, weekLabel: "11 Jan", ages: plan.ages, writtenFor: plan.writtenFor || 0, from: s(plan.source.from), kit: plan.kit,
    focus: { ...plan.focus },
    sessions: plan.sessions.map((x) => ({
      kind: x.kind, title: x.title, mins: x.mins, lookFor: x.lookFor || [], conditions: x.conditions || [], style: x.style || [], note: s(x.note),
      blocks: x.blocks.map((b) => ({
        tag: b.tag, name: b.name, mins: b.mins, page: b.page || 0, box: b.box || [], caption: s(b.caption),
        setup: (b.setup || []).map((r) => (typeof r.v === "string" ? { k: r.k, v: r.v, bands: [] } : { k: r.k, v: "", bands: Object.entries(r.v).map(([band, v]) => ({ band, v })) })),
        rules: b.rules, stages: b.stages || [], points: b.points || [], link: s(b.link), ask: s(b.ask), easier: s(b.easier), harder: s(b.harder), more: s(b.more)
      }))
    }))
  };
}

describe("planFromCopy", () => {
  it("turns the model's copy back into the plan, for each of the five", () => {
    for (const n of [1, 2, 3, 4, 5]) {
      const plan = week(n);
      const { weekOf, ...rest } = plan;
      expect(planFromCopy(copyOf(plan), { file: plan.source.file, pages: plan.source.pages })).toEqual(sanitizePlan(rest));
    }
  });
  it("gives null for a reply that isn't a plan", () => {
    expect(planFromCopy(null)).toBeNull();
    expect(planFromCopy({ title: "x", sessions: [] })).toBeNull();
    expect(planFromCopy({ ...copyOf(week(1)), title: "" })).toBeNull();
  });
  it("the prompt carries each page's words, and the schema leaves no key open", () => {
    const p = buildCopyPrompt(["first page\fpage first", "second"]);
    expect(p).toContain("Copy; do not write.");
    expect(p).toContain("--- Page 1 ---\nfirst page\n--- Page 2 ---\nsecond");
    expect(p).not.toContain("page first");
    const open = [];
    (function walk(node, at) {
      if (node?.type === "object") { if (node.additionalProperties !== false || node.required.length !== Object.keys(node.properties).length) open.push(at); for (const [k, v] of Object.entries(node.properties)) walk(v, at + "." + k); }
      if (node?.type === "array") walk(node.items, at + "[]");
    })(COPY_SCHEMA, "$");
    expect(open).toEqual([]);
  });
});
