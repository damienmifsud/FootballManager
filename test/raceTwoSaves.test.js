import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// Two saves for one team at the same moment, through the real routes and the
// real lib/store.js over a stand-in for Upstash Redis that does what Redis
// does with the store's scripts. Each save reads the team's document, makes
// its change and writes it back; here both read before either writes. The
// one written second used to write back the document as it read it, undoing
// the first: a parent's reply lost to a coach's settings save, say. Now the
// second finds the document changed since its read, reads it again and makes
// its change over the first's.
const { redisStore, gate } = vi.hoisted(() => ({ redisStore: new Map(), gate: { reads: 0, waitFor: 0, open: null, opened: null } }));

async function held() {
  if (!gate.waitFor) return;
  gate.reads += 1;
  if (gate.reads === gate.waitFor) gate.open();
  await gate.opened;
}
vi.mock("@upstash/redis", () => ({
  Redis: class {
    // While a test holds the gate, each read of the document waits until as
    // many as it waits for have read: alone (a plain read) or with its
    // version (the store's read for a change).
    async get(k) {
      const got = redisStore.has(k) ? redisStore.get(k) : null;
      if (k === "team:a:data") await held();
      return got;
    }
    async set(k, v) { redisStore.set(k, v); return "OK"; }
    async mget(...keys) {
      const got = keys.map((k) => (redisStore.has(k) ? redisStore.get(k) : null));
      if (keys[0] === "team:a:data") await held();
      return got;
    }
    async eval(script, keys, args) {
      const parsed = (v) => { try { return JSON.parse(v); } catch { return v; } };
      if (script.startsWith("if redis.call('EXISTS', KEYS[3]) == 1 then return 1 end")) {
        if (redisStore.has(keys[2])) return 1;
        const v = redisStore.has(keys[1]) ? String(redisStore.get(keys[1])) : "";
        if (v !== args[0]) return 0;
        redisStore.set(keys[0], parsed(args[1])); redisStore.set(keys[1], args[2]); redisStore.set(keys[2], 1);
        return 1;
      }
      if (script.startsWith("redis.call('SET', KEYS[1], ARGV[1]) redis.call('SET', KEYS[2], ARGV[2])")) {
        redisStore.set(keys[0], parsed(args[0])); redisStore.set(keys[1], args[1]);
        return 1;
      }
      throw new Error("unknown script");
    }
  }
}));

// Who is saving: the coach, or Sam's parent, as the request says.
vi.mock("@/lib/viewer", () => ({
  resolveViewer: async (req) => {
    const who = req.headers.get("x-test-who");
    return { mode: "account", team: { slug: "a", name: "A" }, hat: who === "parent" ? { role: "parent", playerIds: ["p1"] } : { role: "coach", playerIds: [] } };
  },
  viewerError: () => new Response(null, { status: 401 })
}));

const DOC = () => ({
  team: { name: "A", ageGroup: "U8", parentsSee: { planBeforeKickoff: true, liveScore: false } },
  players: [{ id: "p1", name: "Sam" }, { id: "p2", name: "Alex" }],
  fixtures: [{ id: "f1", status: "upcoming", availability: {} }],
  sessions: []
});
const post = (who, body) => new Request("http://x.test/api", { method: "POST", headers: { "Content-Type": "application/json", "x-test-who": who }, body: JSON.stringify(body) });

let saved;
beforeEach(async () => {
  saved = { url: process.env.UPSTASH_REDIS_REST_URL, token: process.env.UPSTASH_REDIS_REST_TOKEN };
  process.env.UPSTASH_REDIS_REST_URL = "https://redis.test";
  process.env.UPSTASH_REDIS_REST_TOKEN = "t";
  vi.resetModules();
  redisStore.clear();
  gate.reads = 0; gate.waitFor = 0;
  gate.opened = new Promise((r) => { gate.open = r; });
  const { setData } = await import("@/lib/store");
  await setData("a", DOC());
});
afterEach(() => {
  for (const [k, v] of [["UPSTASH_REDIS_REST_URL", saved.url], ["UPSTASH_REDIS_REST_TOKEN", saved.token]]) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

// Both requests read the document before either writes.
const bothAtOnce = async (...sends) => {
  gate.waitFor = sends.length;
  const answers = await Promise.all(sends.map((send) => send()));
  gate.waitFor = 0;
  return answers;
};

describe("two saves for one team at the same moment", () => {
  it("a parent's reply and a coach's Team settings save: both are kept", async () => {
    const rsvp = await import("@/app/api/rsvp/route");
    const settings = await import("@/app/api/team-settings/route");
    const [reply, setting] = await bothAtOnce(
      () => rsvp.POST(post("parent", { kind: "game", id: "f1", playerId: "p1", status: "in" })),
      () => settings.POST(post("coach", { parentsSee: { liveScore: true } }))
    );
    expect([reply.status, setting.status]).toEqual([200, 200]);
    const { getData } = await import("@/lib/store");
    const doc = await getData("a");
    expect(doc.fixtures[0].availability.p1.status).toBe("in");
    expect(doc.team.parentsSee.liveScore).toBe(true);
  });

  it("two parents' replies to one game: both are kept", async () => {
    const rsvp = await import("@/app/api/rsvp/route");
    const answers = await bothAtOnce(
      () => rsvp.POST(post("coach", { kind: "game", id: "f1", playerId: "p1", status: "in" })),
      () => rsvp.POST(post("coach", { kind: "game", id: "f1", playerId: "p2", status: "out", reason: "Sick" }))
    );
    expect(answers.map((a) => a.status)).toEqual([200, 200]);
    const { getData } = await import("@/lib/store");
    const { availability } = (await getData("a")).fixtures[0];
    expect([availability.p1?.status, availability.p2?.status]).toEqual(["in", "out"]);
  });

  it("two coaches each adding a Lineup rule: both rules are kept", async () => {
    const settings = await import("@/app/api/team-settings/route");
    const add = (id, text) => ({ ruleChanges: [{ add: { id, text } }] });
    const answers = await bothAtOnce(
      () => settings.POST(post("coach", add("r_one", "Everyone plays a half"))),
      () => settings.POST(post("coach", add("r_two", "Swap keepers at half time")))
    );
    expect(answers.map((a) => a.status)).toEqual([200, 200]);
    const { getData } = await import("@/lib/store");
    const ids = (await getData("a")).team.rules.map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining(["r_one", "r_two"]));
  });

  it("two whole-team saves from pages that loaded the same version: one is saved, the other asked to load again", async () => {
    const { setData, getData } = await import("@/lib/store");
    await setData("a", { ...DOC(), _rev: 5 });
    const data = await import("@/app/api/data/route");
    const whole = (page, more) => () => data.POST(post("coach", { ...DOC(), ...more, _rev: 5, _page: page }));
    const answers = await bothAtOnce(
      whole("page-one", { sessions: [{ id: "s1" }] }),
      whole("page-two", { sessions: [{ id: "s2" }] })
    );
    expect(answers.map((a) => a.status).sort()).toEqual([200, 412]);
    const kept = answers.find((a) => a.status === 200) === answers[0] ? "s1" : "s2";
    const doc = await getData("a");
    expect(doc.sessions.map((x) => x.id)).toEqual([kept]);
    expect(doc._rev).toBe(6);
  });
});
