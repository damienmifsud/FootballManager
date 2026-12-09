// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within, act } from "@testing-library/react";
import MatchDayPlanner from "@/components/MatchDayPlanner";

// Component tests for the per-fixture planner: roster from RSVPs (out player
// excluded, no-reply flagged with a red dot), GK seeded from the in-goal duty
// and written back through onSavePlan's third arg when block 1's keeper
// changes, tap-to-assign through the sheet, debounced autosave via
// onSavePlan, and the parent read-only Game view.
// U8 team -> 7v7, 2x20', formation 2-3-1.

const LEGEND = "No reply yet — counted in until you mark them out.";

function makeData() {
  return {
    team: { name: "Test FC", ageGroup: "U8" },
    players: [
      { id: "p1", name: "Sam Smith", number: 1 },
      { id: "p2", name: "Ben Brown", number: 2 },
      { id: "p3", name: "Cy Cole", number: 3 }
    ],
    fixtures: []
  };
}
function makeFixture(over = {}) {
  return {
    id: "f1", round: 5, dateISO: "2026-09-01", time: "09:00",
    opponent: "Wests", homeAway: "H", venue: "Perry Park", status: "upcoming",
    gk: "p1",
    availability: { p1: { status: "in" }, p2: { status: "out", reason: "Sick" } }, // p3 = no reply
    ...over
  };
}

let onSavePlan, close;
beforeEach(() => {
  onSavePlan = vi.fn();
  close = vi.fn();
});
afterEach(() => cleanup());

const renderPlanner = (props = {}) =>
  render(<MatchDayPlanner data={makeData()} fixture={makeFixture()} isCoach onSavePlan={onSavePlan} close={close} {...props} />);

// Opens the bottom sheet for a spot and picks a bench player from it. Cy is
// on the bench card and in the sheet; the sheet renders last in the DOM.
const pickFromSheet = async (spotEl, namePattern) => {
  fireEvent.click(spotEl);
  await screen.findByText(/From the bench/i);
  fireEvent.click(screen.getAllByText(namePattern).at(-1));
};

describe("coach view", () => {
  it("opens on the Plan tab with the duty keeper pre-pinned", () => {
    renderPlanner();
    expect(screen.getByText("KICK-OFF LINEUP")).toBeTruthy();
    // GK seeded from fixture.gk = Sam; his first name sits on the pitch.
    expect(screen.getByText("Sam")).toBeTruthy();
    // Only 2 of 3 are IN (Ben is out) for a 7-a-side format.
    expect(screen.getByText(/Only 2 marked IN/)).toBeTruthy();
  });

  it("builds the bench from RSVPs: out player excluded, no-reply flagged", () => {
    renderPlanner();
    // Bench card: Cy (no reply -> available + flagged); Ben (out) not benched.
    expect(screen.getByText("Cy")).toBeTruthy();
    expect(screen.getByText("no reply")).toBeTruthy();
    expect(screen.queryByText("Ben")).toBeNull();
  });

  it("assigns a bench player to a tapped spot and autosaves the plan", async () => {
    renderPlanner();
    await pickFromSheet(screen.getByText("ST"), /^Cy/); // empty striker spot
    // The debounced autosave lands with Cy in the ST spot of block 1.
    await waitFor(() => {
      const last = onSavePlan.mock.calls.at(-1);
      expect(last).toBeTruthy();
      expect(last[0]).toBe("f1");
      expect(last[1].assignments[0]).toMatchObject({ GK: "p1", r2c0: "p3" });
    }, { timeout: 2500 });
  });

  it("auto-fill fills the empty spots with available players only", async () => {
    renderPlanner();
    fireEvent.click(screen.getByText("Auto-fill"));
    await waitFor(() => {
      const last = onSavePlan.mock.calls.at(-1);
      expect(last).toBeTruthy();
      const used = new Set(last[1].assignments.flatMap((s) => Object.values(s)));
      expect(used.has("p2")).toBe(false); // Ben is out
      expect(used.has("p1")).toBe(true);
      expect(used.has("p3")).toBe(true);
    }, { timeout: 2500 });
  });

  it("retires the team-default save: Format tab points at Settings and only clears this plan", async () => {
    renderPlanner();
    fireEvent.click(screen.getByText("Format"));
    expect(await screen.findByText("The format above applies to this game only. The team default lives in Settings.")).toBeTruthy();
    expect(screen.queryByText("Save as team default")).toBeNull();
    expect(screen.getByText("Clear this plan")).toBeTruthy();
  });
});

describe("no-reply red dot", () => {
  it("dots Cy (no reply) but not Sam on the Plan tab, and shows the legend", () => {
    renderPlanner();
    // One roster entry has no RSVP, so exactly one dot on the whole Plan tab.
    const dots = screen.getAllByLabelText("No reply");
    expect(dots).toHaveLength(1);
    // The dot sits inside Cy's bench chip...
    const cyChip = screen.getByText("Cy").parentElement;
    expect(within(cyChip).getByLabelText("No reply")).toBeTruthy();
    // ...and Sam's disc on the pitch has none.
    const samSpot = screen.getByText("Sam").closest("button");
    expect(within(samSpot).queryByLabelText("No reply")).toBeNull();
    // Legend under the block chips.
    expect(screen.getByText(LEGEND)).toBeTruthy();
  });

  it("dots the no-reply row in the Format tab availability list only", async () => {
    renderPlanner();
    fireEvent.click(screen.getByText("Format"));
    await screen.findByText(/Availability — from RSVPs/);
    expect(screen.getAllByLabelText("No reply")).toHaveLength(1);
    const cyRow = screen.getByText("Cy Cole").parentElement;
    expect(within(cyRow).getByLabelText("No reply")).toBeTruthy();
    const samRow = screen.getByText("Sam Smith").parentElement;
    expect(within(samRow).queryByLabelText("No reply")).toBeNull();
    const benRow = screen.getByText("Ben Brown").parentElement;
    expect(within(benRow).queryByLabelText("No reply")).toBeNull();
  });

  it("dots the bench rows in the sheet", async () => {
    renderPlanner();
    fireEvent.click(screen.getByText("ST"));
    await screen.findByText(/From the bench/i);
    const cySheetRow = screen.getAllByText(/^Cy/).at(-1).closest("button");
    expect(within(cySheetRow).getByLabelText("No reply")).toBeTruthy();
  });

  it("shows no dots and no legend once everyone has replied", () => {
    renderPlanner({
      fixture: makeFixture({ availability: { p1: { status: "in" }, p2: { status: "out" }, p3: { status: "in" } } })
    });
    expect(screen.queryAllByLabelText("No reply")).toHaveLength(0);
    expect(screen.queryByText(LEGEND)).toBeNull();
  });
});

describe("GK write-back on save", () => {
  it("passes the new keeper as the third arg when the coach changes block 1's GK through the sheet", async () => {
    renderPlanner();
    // Sam is in goal; tap his spot on the pitch to open the GK sheet.
    await pickFromSheet(screen.getByText("Sam").closest("button"), /^Cy/);
    await waitFor(() => {
      const last = onSavePlan.mock.calls.at(-1);
      expect(last).toBeTruthy();
      expect(last[0]).toBe("f1");
      expect(last[1].assignments[0].GK).toBe("p3");
      expect(last[2]).toBe("p3");
    }, { timeout: 2500 });
  });

  it("passes undefined as the third arg when the keeper is unchanged", async () => {
    renderPlanner();
    await pickFromSheet(screen.getByText("ST"), /^Cy/); // outfield change only
    await waitFor(() => {
      const last = onSavePlan.mock.calls.at(-1);
      expect(last).toBeTruthy();
      expect(last[1].assignments[0]).toMatchObject({ GK: "p1", r2c0: "p3" });
      expect(last).toHaveLength(4);
      expect(last[2]).toBeUndefined();
      expect(last[3]).toEqual({ opening: false });
    }, { timeout: 2500 });
  });

  it("does not write the keeper back on the first autosave of a fresh plan", async () => {
    renderPlanner();
    await waitFor(() => expect(onSavePlan).toHaveBeenCalled(), { timeout: 2500 });
    const first = onSavePlan.mock.calls[0];
    expect(first[1].assignments[0]).toMatchObject({ GK: "p1" });
    expect(first[2]).toBeUndefined();
  });

  // Opening the planner is not a coach action: whatever the loaded plan says
  // about block 1, the in-goal duty is left exactly as the fixture has it.
  const FORMAT = { gameLength: 40, periods: 2, playersOnField: 7, hasGK: true, formation: "2-3-1", subInterval: 10 };
  const allIn = { p1: { status: "in" }, p2: { status: "in" }, p3: { status: "in" } };
  const stalePlanFixture = () => makeFixture({
    gk: "p1", availability: allIn,
    plan: { format: FORMAT, subTimes: [10, 30], assignments: [{ GK: "p3" }, { GK: "p3" }, { GK: "p3" }, { GK: "p3" }], overrides: {}, hintSeen: true, updatedAt: 1 }
  });
  const firstSave = async () => {
    await waitFor(() => expect(onSavePlan).toHaveBeenCalled(), { timeout: 2500 });
    return onSavePlan.mock.calls[0];
  };

  it("opening an existing plan whose block-1 keeper differs from the duty does not rewrite the duty", async () => {
    renderPlanner({ fixture: stalePlanFixture() });
    const first = await firstSave();
    expect(first[1].assignments[0]).toMatchObject({ GK: "p3" });
    expect(first[2]).toBeUndefined();
  });

  it("...but the coach then changing block 1's keeper writes the new keeper back", async () => {
    renderPlanner({ fixture: stalePlanFixture() });
    await firstSave();
    // Cy is in goal on the pitch; swap him for Ben through the sheet.
    await pickFromSheet(screen.getByText("Cy").closest("button"), /^Ben/);
    await waitFor(() => {
      const last = onSavePlan.mock.calls.at(-1);
      expect(last[1].assignments[0].GK).toBe("p2");
      expect(last[2]).toBe("p2");
    }, { timeout: 2500 });
  });

  it("does not clear the duty when the duty keeper has RSVP'd out (block 1 opens with no keeper)", async () => {
    renderPlanner({ fixture: makeFixture({ availability: { p1: { status: "out" }, p2: { status: "in" }, p3: { status: "in" } } }) });
    const first = await firstSave();
    expect(first[1].assignments[0].GK).toBeUndefined();
    expect(first[2]).toBeUndefined();
  });

  it("does not clear the duty when the duty keeper is a guest outside their window", async () => {
    const data = makeData();
    data.players[0] = { ...data.players[0], guest: true, fromISO: "2026-07-01", untilISO: "2026-08-01" }; // Sam gone by 1 Sep
    renderPlanner({ data, fixture: makeFixture({ availability: allIn }) });
    const first = await firstSave();
    expect(first[1].assignments[0].GK).toBeUndefined();
    expect(first[2]).toBeUndefined();
  });

  it("never writes the duty back under a format with no keeper spot, even after an edit", async () => {
    const noGK = { gameLength: 40, periods: 2, playersOnField: 4, hasGK: false, formation: "2-2", subInterval: 10 };
    renderPlanner({ fixture: makeFixture({
      availability: allIn,
      plan: { format: noGK, subTimes: [10, 30], assignments: [{}, {}, {}, {}], overrides: {}, hintSeen: true, updatedAt: 1 }
    }) });
    const first = await firstSave();
    expect(first[2]).toBeUndefined();
    // Put Cy on the pitch: still a plan-only save.
    await pickFromSheet(screen.getAllByText("LB")[0], /^Cy/);
    await waitFor(() => {
      const last = onSavePlan.mock.calls.at(-1);
      expect(Object.values(last[1].assignments[0])).toContain("p3");
      expect(last).toHaveLength(4);
      expect(last[2]).toBeUndefined();
      expect(last[3]).toEqual({ opening: false });
    }, { timeout: 2500 });
  });

  it("emptying block 1 saves the plan but does not clear the duty", async () => {
    renderPlanner();
    await firstSave();
    fireEvent.click(screen.getByText("Clear block"));
    await waitFor(() => {
      const last = onSavePlan.mock.calls.at(-1);
      expect(last[1].assignments[0]).toEqual({});
      expect(last).toHaveLength(4);
      expect(last[2]).toBeUndefined();
      expect(last[3]).toEqual({ opening: false });
    }, { timeout: 2500 });
  });
});

describe("parent view", () => {
  const plannedFixture = () => makeFixture({
    plan: {
      format: { gameLength: 40, periods: 2, playersOnField: 7, hasGK: true, formation: "2-3-1", subInterval: 10 },
      subTimes: [10, 30],
      assignments: [{ GK: "p1" }, { GK: "p1" }, { GK: "p1" }, { GK: "p1" }],
      overrides: {}, hintSeen: true, updatedAt: 1
    }
  });

  it("shows only the read-only Game view — no tabs, no clock controls, no saving", async () => {
    render(<MatchDayPlanner data={makeData()} fixture={plannedFixture()} isCoach={false} onSavePlan={onSavePlan} close={close} />);
    expect(screen.getByText("On the pitch now")).toBeTruthy();
    expect(screen.getByText(/coach runs the clock/i)).toBeTruthy();
    // Coach-only surfaces are absent.
    expect(screen.queryByText("Plan")).toBeNull();
    expect(screen.queryByText(/Auto-fill/)).toBeNull();
    expect(screen.queryByText("Format")).toBeNull();
    // No-reply dots and legend are coach planning aids; parents never see them.
    expect(screen.queryAllByLabelText("No reply")).toHaveLength(0);
    expect(screen.queryByText(LEGEND)).toBeNull();
    // Parents never write.
    await new Promise((r) => setTimeout(r, 900));
    expect(onSavePlan).not.toHaveBeenCalled();
  });

  it("close button calls close", () => {
    render(<MatchDayPlanner data={makeData()} fixture={plannedFixture()} isCoach={false} onSavePlan={onSavePlan} close={close} />);
    fireEvent.click(screen.getByLabelText("Close"));
    expect(close).toHaveBeenCalled();
  });
});

describe("two-team squads and missing numbers", () => {
  const sub = () => document.querySelector(".mdp .truncate.text-xs").textContent;
  it("the header sub-line names the side on a paired round, and not otherwise", () => {
    const f = makeFixture({ round: 7, side: "McKay", opponent: "Oxley United" });
    const twin = makeFixture({ id: "f2", round: 7, side: "McKain", opponent: "Oxley United" });
    const { unmount } = render(<MatchDayPlanner data={{ ...makeData(), fixtures: [f, twin] }} fixture={f} isCoach onSavePlan={onSavePlan} close={close} />);
    expect(sub()).toMatch(/^Round 7 vs Oxley United · McKay · /);
    unmount();
    render(<MatchDayPlanner data={{ ...makeData(), fixtures: [f] }} fixture={f} isCoach onSavePlan={onSavePlan} close={close} />);
    expect(sub()).toMatch(/^Round 7 vs Oxley United · (?!McKay)/);
  });
  it("the header sub-line names the competition too, and pairs only within it", () => {
    const WINTER = { comp: "cwinter", compName: "Winterfest" };
    const f = makeFixture({ round: 2, side: "McKay", opponent: "Lions", ...WINTER });
    const twin = makeFixture({ id: "f2", round: 2, side: "McKain", opponent: "Lions", ...WINTER });
    let view = render(<MatchDayPlanner data={{ ...makeData(), fixtures: [f, twin] }} fixture={f} isCoach onSavePlan={onSavePlan} close={close} />);
    expect(sub()).toMatch(/^Winterfest · Round 2 vs Lions · McKay · /);
    view.unmount();
    // The season's round 2 on the other side is not this game's pair: no side shown.
    const season = makeFixture({ id: "s2", round: 2, side: "McKain", opponent: "Wests" });
    view = render(<MatchDayPlanner data={{ ...makeData(), fixtures: [f, season] }} fixture={f} isCoach onSavePlan={onSavePlan} close={close} />);
    expect(sub()).toMatch(/^Winterfest · Round 2 vs Lions · (?!McKay)/);
    view.unmount();
    // A game with no round is still named: by its competition, or as a match.
    view = render(<MatchDayPlanner data={makeData()} fixture={makeFixture({ round: null, opponent: "Lions", ...WINTER })} isCoach onSavePlan={onSavePlan} close={close} />);
    expect(sub()).toMatch(/^Winterfest vs Lions · /);
    view.unmount();
    render(<MatchDayPlanner data={makeData()} fixture={makeFixture({ round: null, opponent: "Lions" })} isCoach onSavePlan={onSavePlan} close={close} />);
    expect(sub()).toMatch(/^Match vs Lions · /);
  });

  it("a player stored with number 0 shows initials on the disc, never 0", () => {
    const data = { ...makeData(), players: makeData().players.map((p) => ({ ...p, number: 0 })) };
    render(<MatchDayPlanner data={data} fixture={makeFixture()} isCoach onSavePlan={onSavePlan} close={close} />);
    const discs = [...document.querySelectorAll(".mdp *")].filter((el) => el.children.length === 0).map((el) => el.textContent.trim());
    expect(discs).toContain("SS");
    expect(discs).not.toContain("0");
  });
});

describe("the shirts on the pitch", () => {
  // Every element painted in the kit's colour (jsdom reports it as rgb()).
  const painted = (rgb) => [...document.querySelectorAll("[style]")].filter((el) => el.style.background === rgb || el.style.backgroundColor === rgb).length;
  const BLUE = "rgb(40, 87, 196)", RED = "rgb(200, 16, 46)";

  it("are the team's kit, the game's own when it was switched, and red when neither says", () => {
    const withTeamKit = (strip) => ({ ...makeData(), team: { ...makeData().team, strip } });
    renderPlanner({ data: withTeamKit("Blue") });
    expect(painted(BLUE)).toBeGreaterThan(0);
    expect(painted(RED)).toBe(0);
    cleanup();
    renderPlanner({ data: withTeamKit("Blue"), fixture: makeFixture({ strip: "Red" }) });
    expect(painted(RED)).toBeGreaterThan(0);
    expect(painted(BLUE)).toBe(0);
    cleanup();
    renderPlanner();
    expect(painted(RED)).toBeGreaterThan(0);
    expect(painted(BLUE)).toBe(0);
  });
});

// Slice 3 step 1: opposition chips, the ratings-aware auto-fill, the "Why this
// lineup" receipts and the unrated nudge.
describe("ratings-aware auto-fill", () => {
  const rated = () => {
    const d = makeData();
    d.team.rules = [{ id: "bi-period", text: "Everyone available plays in both halves", builtin: true }];
    d.players = d.players.map((p) => p.id === "p1" ? { ...p, coach: { ratings: { GK: 4, DEF: 2, MID: 2, FWD: 2 } } } : p);
    return d;
  };

  it("saves the chosen opposition with the plan and shows its blurb", async () => {
    renderPlanner();
    expect(screen.getByText(/Balanced: fair minutes/)).toBeTruthy(); // About even by default
    fireEvent.click(screen.getByText("Much stronger"));
    expect(screen.getByText(/Strongest shape all game/)).toBeTruthy();
    await waitFor(() => expect(onSavePlan.mock.calls.at(-1)?.[1].opposition).toBe("hardest"), { timeout: 2500 });
  });

  it("opens with the fixture's saved opposition", () => {
    renderPlanner({ fixture: makeFixture({ plan: { opposition: "weaker", subTimes: [10, 30], assignments: [{}, {}, {}, {}], hintSeen: true } }) });
    expect(screen.getByText(/Mix it up/)).toBeTruthy();
  });

  it("shows the Why this lineup card after auto-fill, with a row for every active rule", async () => {
    renderPlanner({ data: rated() });
    expect(screen.queryByText("Why this lineup")).toBeNull();
    fireEvent.click(screen.getByText("Auto-fill"));
    expect(await screen.findByText("Why this lineup")).toBeTruthy();
    // The stored list held only rule 1; the other five are appended, on.
    for (const label of ["Everyone available plays in every half", "Keeper changes only at the break",
      "Nobody plays a spot they're rated 0 in", "Players come back on in the position they left"]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(screen.getByText("Uses ratings and your lineup rules")).toBeTruthy();
  });

  it("nudges about unrated players and opens the first one", () => {
    const onOpenPlayer = vi.fn();
    renderPlanner({ data: rated(), onOpenPlayer });
    expect(screen.getByText(/1 player has no ratings yet, so auto-fill treats them as average/)).toBeTruthy();
    fireEvent.click(screen.getByText("Rate them in Squad."));
    expect(onOpenPlayer).toHaveBeenCalledWith("p3");
  });
});

// Slice 3 step 2: a shape per period, what they play, and the counter card.
describe("shape card", () => {
  it("records their shape, shows the counters with zones and the call, and Use changes this half's shape", async () => {
    renderPlanner();
    // Collapsed: our home shape for the 1st half, their shape not set.
    expect(screen.getByText(/1st half · their shape not set/)).toBeTruthy();
    fireEvent.click(screen.getByText(/1st half · their shape not set/));
    expect(screen.getByText("Your shape, 1st half")).toBeTruthy();
    // They play 2-3-1 (U8: 7v7, our home is 2-3-1). Their chips come after ours.
    fireEvent.click(screen.getAllByText("2-3-1").at(-1));
    expect(screen.getByText("Counter to their 2-3-1")).toBeTruthy();
    // About even lists defend first: 3-2-1, with GameDay's call for it.
    expect(screen.getByText("DEFEND")).toBeTruthy();
    expect(screen.getByText("Drop in: centre mid between the backs")).toBeTruthy();
    expect(screen.getByText(/Back 3v1/)).toBeTruthy();
    fireEvent.click(screen.getAllByText("Use")[0]);
    expect(screen.getByText("changed")).toBeTruthy();
    // The pitch now has three backs: LB, CB, RB.
    expect(screen.getByText("CB")).toBeTruthy();
    await waitFor(() => {
      const plan = onSavePlan.mock.calls.at(-1)?.[1];
      expect(plan?.shapes).toEqual({ 0: "3-2-1" });
      expect(plan?.theirShapes).toEqual({ 0: "2-3-1" });
    }, { timeout: 2500 });
  });

  it("carries their shape into the next half and opens with saved shapes", () => {
    renderPlanner({ fixture: makeFixture({ plan: { subTimes: [10, 30], assignments: [{}, {}, {}, {}], hintSeen: true, shapes: { 1: "2-2-2" }, theirShapes: { 0: "t:3fwd" } } }) });
    expect(screen.getByText(/they play three forwards/)).toBeTruthy();
    // Block 3 is the 2nd half: our 2-2-2, their shape carried over.
    fireEvent.click(screen.getByText("20–30'").closest("button"));
    expect(screen.getByText(/they played three forwards in the 1st half/)).toBeTruthy();
    expect(screen.getAllByText("2-2-2").length).toBeGreaterThan(0);
  });
});

// A competition played in a format of its own (the club's set-up, sent with
// the team's document as data.competitionFormats): its games start from it.
describe("a game in a competition with a format of its own", () => {
  const allIn = { p1: { status: "in" }, p2: { status: "in" }, p3: { status: "in" } };
  const FIVES = { playersOnField: 5, hasGK: true, periods: 2, gameLength: 30 };
  const withFives = () => ({ ...makeData(), competitionFormats: { cfives: FIVES } });

  it("starts the plan from the competition's format, not the team's", async () => {
    renderPlanner({ data: withFives(), fixture: makeFixture({ comp: "cfives", compName: "Summer Fives", availability: allIn }) });
    await waitFor(() => expect(onSavePlan).toHaveBeenCalled(), { timeout: 2500 });
    expect(onSavePlan.mock.calls[0][1].format).toMatchObject(FIVES);
  });

  it("a season game beside it keeps the team's", async () => {
    renderPlanner({ data: withFives(), fixture: makeFixture({ availability: allIn }) });
    await waitFor(() => expect(onSavePlan).toHaveBeenCalled(), { timeout: 2500 });
    expect(onSavePlan.mock.calls[0][1].format).toMatchObject({ playersOnField: 7, gameLength: 40 });
  });

  it("clearing the plan goes back to the competition's format", async () => {
    const seven = { gameLength: 40, periods: 2, playersOnField: 7, hasGK: true, formation: "2-3-1", subInterval: 10 };
    renderPlanner({ data: withFives(), fixture: makeFixture({ comp: "cfives", compName: "Summer Fives", availability: allIn,
      plan: { format: seven, subTimes: [10, 30], assignments: [{}, {}, {}, {}], overrides: {}, hintSeen: true, updatedAt: 1 } }) });
    fireEvent.click(screen.getByText("Format"));
    fireEvent.click(await screen.findByText("Clear this plan"));
    fireEvent.click(await screen.findByText("Really clear? Tap again"));
    await waitFor(() => expect(onSavePlan.mock.calls.at(-1)?.[1].format).toMatchObject(FIVES), { timeout: 2500 });
  });
});

// Suggest (the AI fill): only for coaches given it; the result fills the plan
// and the Why this lineup card shows the assistant's note.
describe("Suggest", () => {
  it("is hidden unless the coach can use it", () => {
    renderPlanner();
    expect(screen.queryByText("Suggest")).toBeNull();
  });

  it("sends the current plan, applies the reply and shows the why", async () => {
    const onSuggest = vi.fn().mockResolvedValue({
      assignments: [{ GK: "p1", r2c0: "p3" }, { GK: "p1" }, { GK: "p1" }, { GK: "p1" }],
      why: "Cy up front all first block.", notes: [], locked: ["0:GK", "1:GK", "2:GK", "3:GK"]
    });
    renderPlanner({ canSuggest: true, onSuggest });
    fireEvent.click(screen.getByText("Suggest"));
    await screen.findByText("Cy up front all first block.");
    const [fixtureId, payload] = onSuggest.mock.calls[0];
    expect(fixtureId).toBe("f1");
    expect(payload.assignments[0]).toEqual({ GK: "p1" });
    expect(payload).toMatchObject({ opposition: "even", shapes: {}, theirShapes: {} });
    expect(screen.getByText("Why this lineup")).toBeTruthy();
    await waitFor(() => expect(onSavePlan.mock.calls.at(-1)?.[1].assignments[0]).toEqual({ GK: "p1", r2c0: "p3" }), { timeout: 2500 });
  });

  it("shows the server's error and keeps the plan", async () => {
    const onSuggest = vi.fn().mockRejectedValue(new Error("Suggest isn't switched on for you on this team. Ask your club admin."));
    renderPlanner({ canSuggest: true, onSuggest });
    fireEvent.click(screen.getByText("Suggest"));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Ask your club admin/);
  });
});

// The live game (ported from GameDay): match log and score, the alarm around
// each change, the screen kept awake, and the sideline board. jsdom has no
// AudioContext, vibration or wake lock, so those are stubbed where tested and
// every other test here proves the planner runs without them.
describe("the live game", () => {
  const FORMAT = { gameLength: 40, periods: 2, playersOnField: 7, hasGK: true, formation: "2-3-1", subInterval: 10 };
  const allIn = { p1: { status: "in" }, p2: { status: "in" }, p3: { status: "in" } };
  const planned = (plan = {}, over = {}) => makeFixture({
    availability: allIn,
    plan: { format: FORMAT, subTimes: [10, 30], assignments: [{ GK: "p1", r2c0: "p3" }, { GK: "p1", r2c0: "p2" }, { GK: "p1" }, { GK: "p1" }], overrides: {}, hintSeen: true, updatedAt: 1, ...plan },
    ...over
  });
  const lastPlan = () => onSavePlan.mock.calls.at(-1)?.[1];
  const openGame = (props = {}) => { const u = renderPlanner(props); fireEvent.click(screen.getByText("Game")); return u; };
  afterEach(() => { try { window.localStorage.clear(); } catch {} });

  describe("match log and score", () => {
    it("a goal either way goes in the log, moves the score and is saved with the plan", async () => {
      openGame({ fixture: planned() });
      expect(screen.getByText("Goals and notes are stamped with the match clock and saved with this game.")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Goal, us" }));
      fireEvent.click(screen.getByRole("button", { name: "Goal, us" }));
      fireEvent.click(screen.getByRole("button", { name: "Goal, them" }));
      expect(screen.getByLabelText("Score: us 2, them 1").textContent).toBe("2–1");
      await waitFor(() => expect(lastPlan()?.matchLog).toHaveLength(3), { timeout: 2500 });
      const plan = lastPlan();
      expect(plan.score).toEqual({ us: 2, them: 1 });
      expect(plan.matchLog.map((e) => [e.kind, e.side, e.t, e.text])).toEqual([["goal", "us", 0, ""], ["goal", "us", 0, ""], ["goal", "them", 0, ""]]);
      expect(new Set(plan.matchLog.map((e) => e.id)).size).toBe(3);
      // Still the plan's own save (game, plan, keeper, edit or opening), and the fixture's own result is none of its business.
      expect(onSavePlan.mock.calls.at(-1)).toHaveLength(4);
      expect(onSavePlan.mock.calls.at(-1)[3]).toEqual({ opening: false });
      expect("us" in plan).toBe(false);
    });

    it("stamps entries with the match clock", async () => {
      openGame({ fixture: planned({ timer: { running: false, elapsed: 754, anchorTs: null } }) });
      fireEvent.click(screen.getByRole("button", { name: "Goal, us" }));
      expect(screen.getByText("12.6'")).toBeTruthy();
      expect(screen.getByPlaceholderText("Note at 12.6' (e.g. they went 3 at the back)")).toBeTruthy();
    });

    it("logs a note with Enter or the Log button, never an empty one", async () => {
      openGame({ fixture: planned() });
      const input = screen.getByLabelText("Note");
      expect(screen.getByRole("button", { name: "Log" }).disabled).toBe(true);
      fireEvent.change(input, { target: { value: "  They went 3 at the back " } });
      fireEvent.keyDown(input, { key: "Enter" });
      expect(screen.getByText("They went 3 at the back")).toBeTruthy();
      expect(input.value).toBe("");
      fireEvent.change(input, { target: { value: "Press higher" } });
      fireEvent.click(screen.getByRole("button", { name: "Log" }));
      await waitFor(() => expect(lastPlan()?.matchLog?.map((e) => e.text)).toEqual(["They went 3 at the back", "Press higher"]), { timeout: 2500 });
      expect(lastPlan().score).toEqual({ us: 0, them: 0 });
    });

    it("removing a goal takes it off the score; clearing takes two taps", async () => {
      openGame({ fixture: planned({ matchLog: [
        { id: "g1", t: 4, kind: "goal", side: "us", text: "" }, { id: "g2", t: 9, kind: "goal", side: "them", text: "" },
        { id: "n1", t: 5, kind: "note", side: "", text: "Wide left is open" }
      ], score: { us: 1, them: 1 } }) });
      expect(screen.getByLabelText("Score: us 1, them 1")).toBeTruthy();
      // Shown by match minute: goal 4', note 5', goal 9'.
      expect(screen.getAllByLabelText(/^Remove entry/).map((b) => b.getAttribute("aria-label"))).toEqual([
        "Remove entry: goal, us at 4'", "Remove entry: Wide left is open at 5'", "Remove entry: goal, them at 9'"]);
      fireEvent.click(screen.getByLabelText("Remove entry: goal, them at 9'"));
      expect(screen.getByLabelText("Score: us 1, them 0")).toBeTruthy();
      fireEvent.click(screen.getByText("Clear score and log"));
      expect(screen.getByLabelText("Score: us 1, them 0")).toBeTruthy(); // armed, not cleared
      fireEvent.click(screen.getByText("Sure? Tap again"));
      expect(screen.getByLabelText("Score: us 0, them 0")).toBeTruthy();
      await waitFor(() => expect(lastPlan()?.matchLog).toEqual([]), { timeout: 2500 });
    });

    it("opens a stored log through the guard: junk entries never render", () => {
      openGame({ fixture: planned({ matchLog: [{ id: "g1", t: 4, kind: "goal", side: "us" }, { id: "x", t: 1, kind: "card" }, "junk", { id: "n", t: 2, kind: "note", text: "" }] }) });
      expect(screen.getAllByLabelText(/^Remove entry/)).toHaveLength(1);
      expect(screen.getByLabelText("Score: us 1, them 0")).toBeTruthy();
    });

    it("the shape card lists attack first when behind, and says why", () => {
      renderPlanner({ fixture: planned({ theirShapes: { 0: "2-3-1" }, matchLog: [{ id: "g1", t: 4, kind: "goal", side: "them", text: "" }] }) });
      fireEvent.click(screen.getByText(/1st half · they play 2-3-1/));
      expect(screen.getByText("Behind 0–1, so attack is listed first.")).toBeTruthy();
      const labels = screen.getAllByText(/^(ATTACK|DEFEND)$/).map((n) => n.textContent);
      expect(labels).toEqual(["ATTACK", "DEFEND"]);
    });

    it("the shape card lists defend first when ahead, even against a weaker side", () => {
      renderPlanner({ fixture: planned({ opposition: "weaker", theirShapes: { 0: "2-3-1" }, matchLog: [{ id: "g1", t: 4, kind: "goal", side: "us", text: "" }] }) });
      fireEvent.click(screen.getByText(/1st half · they play 2-3-1/));
      expect(screen.getByText("Ahead 1–0, so defend is listed first.")).toBeTruthy();
      expect(screen.getAllByText(/^(ATTACK|DEFEND)$/).map((n) => n.textContent)).toEqual(["DEFEND", "ATTACK"]);
    });

    it("Clear this plan clears the score and log with it", async () => {
      renderPlanner({ fixture: planned({ matchLog: [{ id: "g1", t: 4, kind: "goal", side: "us", text: "" }] }) });
      fireEvent.click(screen.getByText("Format"));
      fireEvent.click(await screen.findByText("Clear this plan"));
      fireEvent.click(await screen.findByText("Really clear? Tap again"));
      await waitFor(() => expect(lastPlan()?.matchLog).toEqual([]), { timeout: 2500 });
      expect(lastPlan().score).toEqual({ us: 0, them: 0 });
    });
  });

  describe("saving", () => {
    it("a goal logged just before closing is still saved", () => {
      const { unmount } = openGame({ fixture: planned() });
      fireEvent.click(screen.getByRole("button", { name: "Goal, us" }));
      expect(onSavePlan).not.toHaveBeenCalled(); // still inside the debounce
      unmount();
      expect(onSavePlan).toHaveBeenCalledTimes(1);
      expect(lastPlan().score).toEqual({ us: 1, them: 0 });
    });

    it("opening a plan that is stored exactly as shown sends nothing", async () => {
      // Let the planner save once, then open that very plan again (a second device).
      const first = renderPlanner({ fixture: planned() });
      await waitFor(() => expect(onSavePlan).toHaveBeenCalled(), { timeout: 2500 });
      const stored = JSON.parse(JSON.stringify(lastPlan()));
      first.unmount();
      onSavePlan.mockClear();
      const second = renderPlanner({ fixture: planned(stored) });
      await new Promise((r) => setTimeout(r, 900));
      expect(onSavePlan).not.toHaveBeenCalled();
      second.unmount();
      expect(onSavePlan).not.toHaveBeenCalled(); // nothing pending to send on close either
    });
  });

  describe("a device that only looks sends nothing", () => {
    const stored = async () => {
      const first = renderPlanner({ fixture: planned() });
      await waitFor(() => expect(onSavePlan).toHaveBeenCalled(), { timeout: 2500 });
      const plan = JSON.parse(JSON.stringify(lastPlan()));
      first.unmount();
      onSavePlan.mockClear();
      return plan;
    };

    it("a never-planned game opened and closed at once is not saved; left open, it is", async () => {
      const { unmount } = renderPlanner({ fixture: makeFixture({ availability: allIn }) });
      unmount();
      expect(onSavePlan).not.toHaveBeenCalled();
      renderPlanner({ fixture: makeFixture({ availability: allIn }) });
      await waitFor(() => expect(onSavePlan).toHaveBeenCalledTimes(1), { timeout: 2500 });
    });

    it("a stale copy whose clock has run past full time stops its own clock without saving", async () => {
      // A second coach device loaded mid-game and opened later: its copy still
      // says the clock is running, from an anchor 45 minutes ago.
      const plan = { ...(await stored()), timer: { running: true, elapsed: 0, anchorTs: Date.now() - 45 * 60 * 1000 } };
      const { unmount } = renderPlanner({ fixture: planned(plan) });
      expect(await screen.findByText("THAT'S FULL TIME")).toBeTruthy();
      await new Promise((r) => setTimeout(r, 1000));
      expect(onSavePlan).not.toHaveBeenCalled();
      unmount();
      expect(onSavePlan).not.toHaveBeenCalled();
    });

    it("the stopped clock is saved with the next real edit", async () => {
      const plan = { ...(await stored()), timer: { running: true, elapsed: 0, anchorTs: Date.now() - 45 * 60 * 1000 } };
      renderPlanner({ fixture: planned(plan) });
      await screen.findByText("THAT'S FULL TIME");
      fireEvent.click(screen.getByRole("button", { name: "Goal, us" }));
      await waitFor(() => expect(onSavePlan).toHaveBeenCalledTimes(1), { timeout: 2500 });
      expect(lastPlan().timer).toEqual({ running: false, elapsed: 2400, anchorTs: null });
      expect(lastPlan().score).toEqual({ us: 1, them: 0 });
    });

    it("a goal logged just before full time is saved once, together with the stopped clock", async () => {
      // Half a second short of full time on a plan stored exactly as shown.
      const plan = { ...(await stored()), timer: { running: true, elapsed: 2399.5, anchorTs: Date.now() } };
      renderPlanner({ fixture: planned(plan) });
      fireEvent.click(screen.getByRole("button", { name: "Goal, us" }));
      await screen.findByText("THAT'S FULL TIME", {}, { timeout: 3000 });
      await waitFor(() => expect(onSavePlan).toHaveBeenCalledTimes(1), { timeout: 2500 });
      expect(lastPlan().score).toEqual({ us: 1, them: 0 });
      expect(lastPlan().timer).toEqual({ running: false, elapsed: 2400, anchorTs: null });
      await new Promise((r) => setTimeout(r, 900));
      expect(onSavePlan).toHaveBeenCalledTimes(1);
    });

    it("a finished game on an older stored plan, opened and closed at once, is not saved", async () => {
      // Stored before the match log existed (so it would be re-saved if left
      // open), with its clock left running past full time.
      const { unmount } = renderPlanner({ fixture: planned({ timer: { running: true, elapsed: 0, anchorTs: Date.now() - 45 * 60 * 1000 } }) });
      await screen.findByText("THAT'S FULL TIME");
      unmount();
      expect(onSavePlan).not.toHaveBeenCalled();
    });

    it("an edit undone after it was saved is still sent when the planner closes", async () => {
      const { unmount } = openGame({ fixture: planned(await stored()) });
      fireEvent.click(screen.getByRole("button", { name: "Goal, us" }));
      await waitFor(() => expect(lastPlan()?.score).toEqual({ us: 1, them: 0 }), { timeout: 2500 });
      fireEvent.click(screen.getByLabelText(/^Remove entry: goal, us/));
      unmount(); // inside the debounce
      expect(lastPlan().score).toEqual({ us: 0, them: 0 });
    });
  });

  describe("the clock", () => {
    it("a coach lands on the Game tab once the clock has started, on the Plan tab before", () => {
      renderPlanner({ fixture: planned({ timer: { running: false, elapsed: 300, anchorTs: null } }) });
      expect(screen.getByText("On the pitch now")).toBeTruthy();
      cleanup();
      renderPlanner({ fixture: planned() });
      expect(screen.getByText("KICK-OFF LINEUP")).toBeTruthy();
    });

    it("start and pause are labelled; reset takes two taps", async () => {
      openGame({ fixture: planned({ timer: { running: false, elapsed: 240, anchorTs: null } }) });
      expect(screen.getByText("04:00")).toBeTruthy();
      fireEvent.click(screen.getByLabelText("Start the clock"));
      expect(screen.getByLabelText("Pause the clock")).toBeTruthy();
      fireEvent.click(screen.getByLabelText("Pause the clock"));
      fireEvent.click(screen.getByLabelText("Reset the clock"));
      expect(screen.queryByText("00:00")).toBeNull(); // armed only
      fireEvent.click(screen.getByText("Reset?"));
      expect(screen.getByText("00:00")).toBeTruthy();
    });
  });

  describe("alarm and screen", () => {
    let vibrate, oscillators, wake, releases;
    class FakeAudio {
      constructor() { this.state = "running"; this.currentTime = 0; this.destination = {}; }
      createOscillator() { const o = { frequency: {}, connect() {}, start() {}, stop() {} }; oscillators.push(o); return o; }
      createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
      resume() { return Promise.resolve(); }
      close() { return Promise.resolve(); }
    }
    beforeEach(() => {
      oscillators = []; releases = [];
      vibrate = vi.fn();
      wake = vi.fn(async () => { const l = { release: vi.fn(async () => {}) }; releases.push(l); return l; });
      vi.stubGlobal("AudioContext", FakeAudio);
      Object.defineProperty(navigator, "vibrate", { configurable: true, value: vibrate });
      Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request: wake } });
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      delete navigator.vibrate;
      delete navigator.wakeLock;
    });
    const running = (elapsed) => ({ timer: { running: true, elapsed, anchorTs: Date.now() } });

    it("two beeps and a buzz 30 seconds before a change, three at the change", async () => {
      // Half a second short of the warning for the 10' change.
      renderPlanner({ fixture: planned(running(569.6)) });
      await waitFor(() => expect(vibrate).toHaveBeenCalledWith([150, 100, 150]), { timeout: 3000 });
      expect(oscillators).toHaveLength(2);
      expect(oscillators[0].frequency.value).toBe(1175);
      cleanup();
      vibrate.mockClear(); oscillators.length = 0;
      renderPlanner({ fixture: planned(running(599.6)) });
      await waitFor(() => expect(vibrate).toHaveBeenCalledWith([200, 100, 200, 100, 200]), { timeout: 3000 });
      expect(oscillators).toHaveLength(3);
      expect(vibrate).toHaveBeenCalledTimes(1);
    });

    it("opening on a clock that is already past a change, or inside its warning, replays nothing", async () => {
      renderPlanner({ fixture: planned(running(640)) });
      await new Promise((r) => setTimeout(r, 1200));
      expect(vibrate).not.toHaveBeenCalled();
      expect(oscillators).toHaveLength(0);
      cleanup();
      // 9:35: the warning for the 10' change went five seconds ago.
      renderPlanner({ fixture: planned(running(575)) });
      await new Promise((r) => setTimeout(r, 1200));
      expect(vibrate).not.toHaveBeenCalled();
      expect(oscillators).toHaveLength(0);
    });

    it("audio that isn't running yet: nothing is queued up to burst out later", async () => {
      // A phone that hasn't let audio start (no tap yet): the context stays suspended.
      let resumes = 0;
      class Suspended extends FakeAudio {
        constructor() { super(); this.state = "suspended"; }
        resume() { resumes += 1; return new Promise(() => {}); } // never starts
      }
      vi.stubGlobal("AudioContext", Suspended);
      renderPlanner({ fixture: planned(running(599.6)) });
      await waitFor(() => expect(vibrate).toHaveBeenCalledWith([200, 100, 200, 100, 200]), { timeout: 3000 });
      expect(oscillators).toHaveLength(0); // the buzz still happens, the beeps are not parked
      expect(resumes).toBeGreaterThan(0);
    });

    it("audio that starts a moment after it is asked still sounds the alert", async () => {
      class Slow extends FakeAudio {
        constructor() { super(); this.state = "suspended"; }
        resume() { return Promise.resolve().then(() => { this.state = "running"; }); }
      }
      vi.stubGlobal("AudioContext", Slow);
      renderPlanner({ fixture: planned(running(599.6)) });
      await waitFor(() => expect(oscillators).toHaveLength(3), { timeout: 3000 });
    });

    it("audio that only starts much later drops the alert that passed, so nothing bursts out on the tap", async () => {
      const start = [];
      class Parked extends FakeAudio {
        constructor() { super(); this.state = "suspended"; }
        resume() { return new Promise((r) => start.push(() => { this.state = "running"; r(); })); }
      }
      vi.stubGlobal("AudioContext", Parked);
      renderPlanner({ fixture: planned(running(599.6)) });
      await waitFor(() => expect(vibrate).toHaveBeenCalledWith([200, 100, 200, 100, 200]), { timeout: 3000 });
      await new Promise((r) => setTimeout(r, 1100));
      await act(async () => { start.forEach((f) => f()); });
      await new Promise((r) => setTimeout(r, 50));
      expect(oscillators).toHaveLength(0);
    });

    it("audio that answers the resume but still isn't running sounds nothing", async () => {
      class Stuck extends FakeAudio {
        constructor() { super(); this.state = "suspended"; }
        resume() { return Promise.resolve(); }
      }
      vi.stubGlobal("AudioContext", Stuck);
      renderPlanner({ fixture: planned(running(599.6)) });
      await waitFor(() => expect(vibrate).toHaveBeenCalledWith([200, 100, 200, 100, 200]), { timeout: 3000 });
      await new Promise((r) => setTimeout(r, 50));
      expect(oscillators).toHaveLength(0);
    });

    it("a clock already running when the planner opens: the next tap anywhere unlocks audio, and keeps trying until it runs", async () => {
      const made = [];
      class Locked extends FakeAudio {
        constructor() { super(); this.state = "suspended"; made.push(this); }
        resume() { return Promise.resolve(); }
      }
      vi.stubGlobal("AudioContext", Locked);
      renderPlanner({ fixture: planned(running(100)) });
      expect(made).toHaveLength(0);
      // A finger going down is not a tap to the browser: nothing is tried on it.
      fireEvent.pointerDown(document.body);
      expect(made).toHaveLength(0);
      fireEvent.pointerUp(document.body);
      expect(made).toHaveLength(1);
      const resume = vi.spyOn(made[0], "resume");
      fireEvent.click(document.body); // still suspended, so it tries again
      expect(resume).toHaveBeenCalledTimes(1);
      made[0].state = "running";
      fireEvent.click(document.body); // running now: nothing more to resume
      fireEvent.click(document.body);
      expect(resume).toHaveBeenCalledTimes(1);
      expect(made).toHaveLength(1); // and never a second context
    });

    it("muted on this device: no sound and no buzz, and the choice is remembered", async () => {
      openGame({ fixture: planned(running(100)) });
      expect(screen.getByText(/^Alarm on: two beeps 30 seconds before a change/)).toBeTruthy();
      fireEvent.click(screen.getByLabelText("Mute alarm"));
      expect(screen.getByText("Alarm muted. The clock still runs, just silently.")).toBeTruthy();
      expect(window.localStorage.getItem("fmgr.alarm")).toBe("off");
      cleanup();
      renderPlanner({ fixture: planned(running(599.6)) });
      await new Promise((r) => setTimeout(r, 1300));
      expect(vibrate).not.toHaveBeenCalled();
      expect(oscillators).toHaveLength(0);
      expect(screen.getByLabelText("Unmute alarm")).toBeTruthy();
      // The mute is not part of the plan.
      await waitFor(() => expect(onSavePlan).toHaveBeenCalled(), { timeout: 2500 });
      expect("soundOn" in lastPlan()).toBe(false);
    });

    it("keeps the screen awake while the clock runs, and lets go when the planner closes", async () => {
      const { unmount } = renderPlanner({ fixture: planned(running(100)) });
      await waitFor(() => expect(wake).toHaveBeenCalledWith("screen"));
      await waitFor(() => expect(releases).toHaveLength(1));
      unmount();
      expect(releases[0].release).toHaveBeenCalled();
    });

    it("a stopped clock asks for nothing until the board is open", async () => {
      openGame({ fixture: planned() });
      await new Promise((r) => setTimeout(r, 50));
      expect(wake).not.toHaveBeenCalled();
      fireEvent.click(screen.getByText("Board view"));
      await waitFor(() => expect(wake).toHaveBeenCalledWith("screen"));
    });

    it("a parent's phone never beeps, buzzes or stays awake", async () => {
      render(<MatchDayPlanner data={makeData()} fixture={planned(running(599.6))} isCoach={false} onSavePlan={onSavePlan} close={close} />);
      await new Promise((r) => setTimeout(r, 1300));
      expect(vibrate).not.toHaveBeenCalled();
      expect(oscillators).toHaveLength(0);
      expect(wake).not.toHaveBeenCalled();
    });
  });

  describe("the sideline board", () => {
    it("shows one block big, with who comes on and off next, and pages through the blocks", () => {
      openGame({ fixture: planned() });
      fireEvent.click(screen.getByText("Board view"));
      const board = within(screen.getByRole("dialog", { name: "Board view" }));
      expect(board.getByText("Test FC v Wests")).toBeTruthy();
      expect(board.getByText(/Block 1 of 4 · 0–10' · 1st half/)).toBeTruthy();
      // First names only; the clock hasn't started, so no LIVE button.
      expect(board.getByText("Sam")).toBeTruthy();
      expect(board.queryByText("Sam Smith")).toBeNull();
      expect(board.queryByText("LIVE")).toBeNull();
      expect(board.getByText("SUBS AT 10'")).toBeTruthy();
      expect(board.getAllByText("Ben")).toHaveLength(2); // on the bench now, coming on next
      expect(board.getAllByText("Cy").length).toBeGreaterThan(0); // on the pitch now, off next
      fireEvent.click(board.getByLabelText("Next block"));
      expect(board.getByText(/Block 2 of 4 · 10–20'/)).toBeTruthy();
      expect(board.getByText("SUBS AT 20' · HALF-TIME")).toBeTruthy();
      fireEvent.click(board.getByLabelText("Previous block"));
      expect(board.getByLabelText("Previous block").disabled).toBe(true);
      fireEvent.click(board.getByLabelText("Close board"));
      expect(screen.queryByRole("dialog", { name: "Board view" })).toBeNull();
    });

    it("follows the clock once it has started, shows the score, and leaving LIVE stays on the block", () => {
      renderPlanner({ fixture: planned({ timer: { running: false, elapsed: 700, anchorTs: null }, matchLog: [{ id: "g1", t: 4, kind: "goal", side: "us", text: "" }] }) });
      fireEvent.click(screen.getByText("Board view"));
      const board = within(screen.getByRole("dialog", { name: "Board view" }));
      expect(board.getByText(/Block 2 of 4 · 10–20' · 1st half · 11:40 · 1–0/)).toBeTruthy();
      expect(board.getByText("08:20")).toBeTruthy(); // countdown to the next change
      const live = board.getByRole("button", { name: "LIVE: follow the clock" });
      expect(live.textContent).toBe("LIVE");
      expect(live.getAttribute("aria-pressed")).toBe("true");
      fireEvent.click(live);
      expect(board.getByText(/Block 2 of 4/)).toBeTruthy();
      expect(live.getAttribute("aria-pressed")).toBe("false");
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("dialog", { name: "Board view" })).toBeNull();
    });

    it("before kick-off it opens on the block picked on the Plan tab", () => {
      renderPlanner({ fixture: planned() });
      fireEvent.click(screen.getByText("20–30'").closest("button"));
      fireEvent.click(screen.getByText("Game"));
      fireEvent.click(screen.getByText("Board view"));
      expect(within(screen.getByRole("dialog", { name: "Board view" })).getByText(/Block 3 of 4/)).toBeTruthy();
    });

    it("the bench leaves out anyone marked out", () => {
      openGame({ fixture: planned({}, { availability: { ...allIn, p2: { status: "out" } } }) });
      fireEvent.click(screen.getByText("Board view"));
      const bench = within(screen.getByRole("dialog", { name: "Board view" })).getByText("Bench:").parentElement;
      expect(bench.textContent).toBe("Bench: —");
    });

    it("holding the board while the clock runs on keeps the block on screen", async () => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
      try {
        renderPlanner({ fixture: planned({ timer: { running: true, elapsed: 598, anchorTs: Date.now() } }) });
        await act(async () => { vi.advanceTimersByTime(500); });
        fireEvent.click(screen.getByText("Board view"));
        const board = within(screen.getByRole("dialog", { name: "Board view" }));
        expect(board.getByText(/Block 1 of 4/)).toBeTruthy();
        await act(async () => { vi.advanceTimersByTime(3000); });
        expect(board.getByText(/Block 2 of 4/)).toBeTruthy(); // followed the clock over the change
        fireEvent.click(board.getByRole("button", { name: "LIVE: follow the clock" }));
        expect(board.getByText(/Block 2 of 4/)).toBeTruthy(); // held there, not back to block 1
        await act(async () => { vi.advanceTimersByTime(3000); });
        expect(board.getByText(/Block 2 of 4/)).toBeTruthy();
      } finally { vi.useRealTimers(); }
    });

    it("a break between thirds is marked on the next change", () => {
      const thirds = { gameLength: 60, periods: 3, playersOnField: 7, hasGK: true, formation: "2-3-1", subInterval: 10 };
      openGame({ fixture: planned({ format: thirds, subTimes: [10, 30, 50], assignments: [{ GK: "p1" }, { GK: "p1" }, { GK: "p1" }, { GK: "p1" }, { GK: "p1" }, { GK: "p1" }] }) });
      fireEvent.click(screen.getByText("Board view"));
      const board = within(screen.getByRole("dialog", { name: "Board view" }));
      fireEvent.click(board.getByLabelText("Next block"));
      expect(board.getByText(/Block 2 of 6 · 10–20' · 1st third/)).toBeTruthy();
      expect(board.getByText("SUBS AT 20' · BREAK")).toBeTruthy();
    });

    it("two players sharing a first name get an initial, never a surname", () => {
      const d = makeData();
      d.players = [{ id: "p1", name: "Sam Smith", number: 1 }, { id: "p2", name: "Sam Tran", number: 2 }, { id: "p3", name: "Cy Cole", number: 3 }];
      openGame({ data: d, fixture: planned() });
      fireEvent.click(screen.getByText("Board view"));
      const board = within(screen.getByRole("dialog", { name: "Board view" }));
      expect(board.getByText("Sam S.")).toBeTruthy();           // in goal
      expect(board.getAllByText("Sam T.").length).toBeGreaterThan(0); // on the bench, coming on next
      expect(board.queryByText(/Smith|Tran/)).toBeNull();
    });

    it("says when the shape changes at the break", () => {
      openGame({ fixture: planned({ shapes: { 1: "3-2-1" } }) });
      fireEvent.click(screen.getByText("Board view"));
      const board = within(screen.getByRole("dialog", { name: "Board view" }));
      fireEvent.click(board.getByLabelText("Next block"));
      expect(board.getByText("New shape: 3-2-1")).toBeTruthy();
    });
  });

  describe("what a parent sees", () => {
    const parent = (fixture, data = makeData()) => render(<MatchDayPlanner data={data} fixture={fixture} isCoach={false} onSavePlan={onSavePlan} close={close} />);

    it("the score beside the clock once the game is on; no log, no goal buttons, no board, no alarm switch", () => {
      parent(planned({ timer: { running: false, elapsed: 600, anchorTs: null }, score: { us: 2, them: 1 } }));
      expect(screen.getByLabelText("Score: Test FC 2, Wests 1")).toBeTruthy();
      expect(screen.queryByText("Match log")).toBeNull();
      expect(screen.queryByText("Goal, us")).toBeNull();
      expect(screen.queryByText("Board view")).toBeNull();
      expect(screen.queryByLabelText("Mute alarm")).toBeNull();
      expect(screen.queryByText(/^Alarm/)).toBeNull();
    });

    it("follows a fresh copy of the plan in place: score, clock and lineup", () => {
      const before = planned({ timer: { running: false, elapsed: 540, anchorTs: null }, score: { us: 0, them: 0 } });
      const { rerender } = parent(before);
      expect(screen.getByLabelText("Score: Test FC 0, Wests 0")).toBeTruthy();
      expect(screen.getByText("09:00")).toBeTruthy();
      expect(screen.getByText(/1st half · block 1 · 0–10'/)).toBeTruthy();
      expect(screen.queryByText("CB")).toBeNull();
      // The coach has since changed the game length, the sub times, the first
      // half's shape, the keeper, and run the clock on.
      const after = { ...before, plan: { ...before.plan, format: { ...FORMAT, gameLength: 60 }, subTimes: [15, 45], shapes: { 0: "3-2-1" },
        timer: { running: false, elapsed: 1500, anchorTs: null }, score: { us: 2, them: 1 },
        assignments: [{ GK: "p1" }, { GK: "p3", r2c0: "p2" }, { GK: "p1" }, { GK: "p1" }] } };
      rerender(<MatchDayPlanner data={makeData()} fixture={after} isCoach={false} onSavePlan={onSavePlan} close={close} />);
      expect(screen.getByLabelText("Score: Test FC 2, Wests 1")).toBeTruthy();
      expect(screen.getByText("25:00")).toBeTruthy();
      expect(screen.getByText(/1st half · block 2 · 15–30'/)).toBeTruthy(); // new length and sub times
      expect(screen.getByText("CB")).toBeTruthy();                           // new shape: three at the back
      expect(screen.getByText("Cy Cole")).toBeTruthy();                      // in goal for this block now
      expect(onSavePlan).not.toHaveBeenCalled();
    });

    it("a coach's planner never takes a fresh copy over its own state", async () => {
      const mine = planned({ timer: { running: false, elapsed: 300, anchorTs: null } });
      const { rerender } = renderPlanner({ fixture: mine }); // lands on Game: the clock has started
      fireEvent.click(screen.getByText("−1'"));
      expect(screen.getByText("04:00")).toBeTruthy();
      // A different copy of the plan arrives as a prop (as after any save).
      const other = { ...mine, plan: { ...mine.plan, timer: { running: false, elapsed: 900, anchorTs: null }, assignments: [{ GK: "p3" }, { GK: "p3" }, { GK: "p3" }, { GK: "p3" }], updatedAt: 99 } };
      rerender(<MatchDayPlanner data={makeData()} fixture={other} isCoach onSavePlan={onSavePlan} close={close} />);
      expect(screen.getByText("04:00")).toBeTruthy();   // the coach's own clock
      expect(screen.queryByText("15:00")).toBeNull();
      expect(screen.getByText("Sam Smith")).toBeTruthy(); // and their own keeper
    });

    it("no score before kick-off, and none at all when the plan carries none", () => {
      parent(planned({ score: { us: 0, them: 0 } }));
      expect(screen.queryByLabelText(/^Score:/)).toBeNull();
      cleanup();
      parent(planned({ timer: { running: false, elapsed: 600, anchorTs: null } }));
      expect(screen.queryByLabelText(/^Score:/)).toBeNull();
    });

    it("with no viewer named: the coach's notes are never shown and the live-score switch is honoured", () => {
      const withLog = planned({ timer: { running: false, elapsed: 600, anchorTs: null }, score: { us: 1, them: 0 },
        matchLog: [{ id: "g1", t: 4, kind: "goal", side: "us", text: "" }, { id: "n1", t: 5, kind: "note", side: "", text: "Sam is struggling" }] });
      parent(withLog);
      expect(screen.queryByText("Sam is struggling")).toBeNull();
      expect(screen.getByLabelText("Score: Test FC 1, Wests 0")).toBeTruthy();
      cleanup();
      const d = makeData();
      d.team.parentsSee = { liveScore: false };
      parent(withLog, d);
      expect(screen.queryByLabelText(/^Score:/)).toBeNull();
    });
  });
});
