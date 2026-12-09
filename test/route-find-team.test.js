import { describe, it, expect, beforeEach, vi } from "vitest";
import { fakeRequest } from "./helpers/fakeRequest";

// /api/find-team: the public register form's search. The library and the
// store are stand-ins; lib/teamFinder is real. Every team is made up.
const { readLibrary, countHit } = vi.hoisted(() => ({ readLibrary: vi.fn(), countHit: vi.fn() }));
vi.mock("@/lib/clubLogoStore", () => ({ readLibrary }));
vi.mock("@/lib/store", () => ({ countHit }));

import { GET, forgetIndex, SEARCHES_PER_ADDRESS } from "@/app/api/find-team/route";

const LIB = { clubs: {}, teams: { "squadi:team:1": { name: "Seaside FC U9 Sharks", from: "Squadi" } }, manual: {}, named: {} };
const ask = (qs, ip = "203.0.113.7") => GET(fakeRequest({ url: `https://www.footballmgr.au/api/find-team?${qs}`, headers: { "x-forwarded-for": ip } }));

let counts;
beforeEach(() => {
  vi.clearAllMocks();
  forgetIndex();
  readLibrary.mockResolvedValue(LIB);
  counts = new Map();
  countHit.mockImplementation(async (key) => { counts.set(key, (counts.get(key) || 0) + 1); return counts.get(key); });
});

describe("GET /api/find-team", () => {
  it("finds teams, and clubs with kind=club", async () => {
    let res = await ask("q=seaside%20u9");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ results: [{ name: "Seaside FC U9 Sharks", club: "Seaside FC", age: "U9", gender: "", olympic: false }] });
    res = await ask("kind=club&q=seasid");
    expect((await res.json()).results).toEqual([{ name: "Seaside FC", olympic: false }]);
    expect((await (await ask("q=s")).json()).results).toEqual([]);
  });

  it("builds its index once, not on every search", async () => {
    await ask("q=seaside");
    await ask("q=sharks");
    expect(readLibrary).toHaveBeenCalledTimes(1);
  });

  it("stops an address that searches too often, and never keeps the address", async () => {
    for (let i = 0; i < SEARCHES_PER_ADDRESS; i++) expect((await ask("q=sea")).status).toBe(200);
    expect((await ask("q=sea")).status).toBe(429);
    expect((await ask("q=sea", "198.51.100.9")).status).toBe(200);
    expect([...counts.keys()].join(" ")).not.toMatch(/203\.0|198\.51/);
  });

  it("counts by the address the site's proxy added, not one the sender wrote in front of it", async () => {
    for (let i = 0; i < SEARCHES_PER_ADDRESS; i++) expect((await ask("q=sea", `10.0.${i >> 8}.${i & 255}, 203.0.113.7`)).status).toBe(200);
    expect((await ask("q=sea", "10.9.9.9, 203.0.113.7")).status).toBe(429);
  });

  it("still searches when the count can't be read, and says so when the index can't", async () => {
    countHit.mockRejectedValue(new Error("down"));
    expect((await ask("q=sea")).status).toBe(200);
    forgetIndex();
    readLibrary.mockRejectedValue(new Error("down"));
    expect((await ask("q=sea")).status).toBe(503);
  });
});
