import { describe, it, expect, vi, beforeEach } from "vitest";

// lib/mcp/lock.js: one assistant change at a time per team, so eight calls
// fired at once ("mark Sam and Mia out for all four trainings") each see the
// one before. The store's lock is a stand-in kept in memory.
const { held, takeLock, dropLock } = vi.hoisted(() => {
  const held = new Set();
  return {
    held,
    takeLock: vi.fn(async (slug, name) => { const k = `${slug}:${name}`; if (held.has(k)) return false; held.add(k); return true; }),
    dropLock: vi.fn(async (slug, name) => { held.delete(`${slug}:${name}`); })
  };
});
vi.mock("@/lib/store", () => ({ takeLock, dropLock }));

import { withTeamLock, TeamBusyError } from "@/lib/mcp/lock";

beforeEach(() => { held.clear(); vi.clearAllMocks(); });

describe("withTeamLock", () => {
  it("runs one change at a time on a team, in turn, and frees the lock after", async () => {
    const order = [];
    let doc = 0;
    const change = (n) => withTeamLock("u10", async () => {
      const seen = doc;
      order.push(`start ${n}`);
      await new Promise((r) => setTimeout(r, 5));
      doc = seen + 1;
      order.push(`end ${n}`);
      return n;
    });
    expect(await Promise.all([change(1), change(2), change(3)])).toEqual([1, 2, 3]);
    expect(doc).toBe(3); // no change lost
    for (let i = 0; i < order.length; i += 2) expect(order[i].replace("start", "end")).toBe(order[i + 1]);
    expect(held.size).toBe(0);
  });

  it("lets two teams change at once", async () => {
    let inside = 0, most = 0;
    const change = (slug) => withTeamLock(slug, async () => { inside++; most = Math.max(most, inside); await new Promise((r) => setTimeout(r, 5)); inside--; });
    await Promise.all([change("a"), change("b")]);
    expect(most).toBe(2);
  });

  it("frees the lock when the change fails", async () => {
    await expect(withTeamLock("u10", async () => { throw new Error("nope"); })).rejects.toThrow("nope");
    expect(held.size).toBe(0);
  });

  it("gives up with a plain message when the team stays busy", async () => {
    held.add("u10:mcp");
    const err = await withTeamLock("u10", async () => "never", { waitMs: 100 }).catch((e) => e);
    expect(err).toBeInstanceOf(TeamBusyError);
    expect(err.message).toMatch(/busy saving another change/);
    expect(held.has("u10:mcp")).toBe(true); // someone else's lock is left alone
  });
});
