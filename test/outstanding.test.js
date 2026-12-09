import { describe, it, expect } from "vitest";
import { outstandingReplies } from "@/lib/outstanding";

const P = [{ id: "a", name: "Abe Stone" }, { id: "g", name: "Gus Lee", guest: true, fromISO: "2027-05-01" }];
const doc = (over = {}) => ({ team: { name: "T" }, players: P, sessions: [], fixtures: [], ...over });

describe("the replies a family still owes", () => {
  it("lists unanswered games and training in the week, soonest first, and nothing else", () => {
    const d = doc({
      fixtures: [
        { id: "g1", dateISO: "2027-04-10", time: "9:00", opponent: "Rovers", availability: {} },
        { id: "g2", dateISO: "2027-04-08", opponent: "United", availability: { a: { status: "in", by: "Coach" } } },
        { id: "g3", dateISO: "2027-04-09", opponent: "City", status: "cancelled" },
        { id: "g4", dateISO: "2027-04-30", opponent: "Later" },
        { id: "g5", dateISO: "2027-04-07", opponent: "Done", us: 1, them: 0 }
      ],
      sessions: [{ id: "s1", title: "Training", recur: "once", dateISO: "2027-04-06", time: "17:00", availability: {} }]
    });
    const rows = outstandingReplies(d, P, "2027-04-05");
    expect(rows.map((r) => [r.player.id, r.kind, r.dateISO])).toEqual([["a", "session", "2027-04-06"], ["a", "game", "2027-04-10"]]);
    expect(rows[0].occ).toBe("2027-04-06");
    expect(rows[1].fixture.id).toBe("g1");
  });

  it("is empty with no players of the family's", () => {
    expect(outstandingReplies(doc({ fixtures: [{ id: "g1", dateISO: "2027-04-06", opponent: "X" }] }), [], "2027-04-05")).toEqual([]);
  });
});
