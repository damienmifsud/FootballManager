import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import path from "path";

// store.js talks to Upstash Redis in production and the local filesystem in
// dev. We mock both backends with in-memory maps so the tests are hermetic and
// can assert exactly what gets read/written — including the one-time migration
// from the pre-multi-team keys, which is the path that carries an existing
// team's data over the first time TEAMS is configured.
const { redisStore, redisTtls, fsFiles, fsTimes, redisSets, afterSet, lostAnswer, evalCalls, afterGet } = vi.hoisted(() => ({
  redisStore: new Map(), redisTtls: new Map(), fsFiles: new Map(), fsTimes: new Map(), redisSets: [], afterSet: { run: null },
  lostAnswer: { set: false, eval: false }, evalCalls: [], afterGet: { run: null }
}));

vi.mock("@upstash/redis", () => ({
  // Upstash auto-(de)serialises JSON, so we round-trip objects as-is. Each
  // key's expiry, in seconds, is kept in redisTtls as Redis would set it: by
  // SET's EX (a SET without EX or KEEPTTL takes it away), by EXPIRE, and never
  // by INCR, which makes a missing key with no expiry. afterSet.run, when a
  // test sets it, runs after each SET: to let a key's time run out there.
  // lostAnswer.set, when a test sets it, loses the next SET's answer the way
  // the real client does: the SET is done, its answer lost, and the client
  // sends it again, so what comes back is the answer to the SET sent again.
  Redis: class {
    // afterGet.run, when a test sets it, runs once after the next GET has read.
    async get(k) {
      const v = redisStore.has(k) ? redisStore.get(k) : null;
      if (afterGet.run) { const run = afterGet.run; afterGet.run = null; await run(k); }
      return v;
    }
    async set(k, v, opts) {
      if (opts) redisSets.push({ k, opts });
      const answer = (opts?.nx && redisStore.has(k)) || (opts?.xx && !redisStore.has(k)) ? null : "OK";
      if (answer) {
        redisStore.set(k, v);
        if (opts?.ex) redisTtls.set(k, opts.ex);
        else if (!opts?.keepTtl) redisTtls.delete(k);
      }
      afterSet.run?.(k);
      if (lostAnswer.set) { lostAnswer.set = false; return this.set(k, v, opts); }
      return answer;
    }
    async del(...keys) { keys.forEach((k) => { redisStore.delete(k); redisTtls.delete(k); }); }
    // The one script store.js runs (giveBackTurn): delete the key only while
    // it holds the number given. Upstash keeps the number as its digits.
    async mget(...keys) { return keys.map((k) => (redisStore.has(k) ? redisStore.get(k) : null)); }
    async eval(script, keys, args) {
      // store.js's writes (lib/store.js update()): what Upstash keeps from a
      // script's string is read back parsed, as from a SET of the value.
      const parsed = (v) => { try { return JSON.parse(v); } catch { return v; } };
      const put = (k, v) => { redisStore.set(k, v); redisTtls.delete(k); };
      if (script.startsWith("if redis.call('EXISTS', KEYS[3]) == 1 then return 1 end")) {
        evalCalls.push({ keys, args });
        if (redisStore.has(keys[2])) return 1;
        const v = redisStore.has(keys[1]) ? String(redisStore.get(keys[1])) : "";
        if (v !== args[0]) return 0;
        put(keys[0], parsed(args[1])); put(keys[1], args[2]); put(keys[2], 1); redisTtls.set(keys[2], Number(args[3]));
        // The answer lost: the client sends it again, perhaps after another write.
        if (lostAnswer.eval) { const between = lostAnswer.eval; lostAnswer.eval = false; if (typeof between === "function") await between(); return this.eval(script, keys, args); }
        return 1;
      }
      if (script.startsWith("if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end")) {
        if (redisStore.has(keys[0])) return 0;
        put(keys[0], parsed(args[0])); put(keys[1], args[1]); return 1;
      }
      if (script.startsWith("redis.call('SET', KEYS[1], ARGV[1]) redis.call('SET', KEYS[2], ARGV[2])")) {
        put(keys[0], parsed(args[0])); put(keys[1], args[1]); return 1;
      }
      if (script.startsWith("redis.call('DEL', KEYS[1], KEYS[2], KEYS[3])")) {
        keys.slice(0, 3).forEach((k) => { redisStore.delete(k); redisTtls.delete(k); }); put(keys[3], args[0]); return 1;
      }
      if (!/^if redis\.call\('GET', KEYS\[1\]\) == ARGV\[1\] then return redis\.call\('DEL', KEYS\[1\]\) end return 0$/.test(script)) throw new Error("unknown script");
      const [k] = keys;
      if (!redisStore.has(k) || String(redisStore.get(k)) !== args[0]) return 0;
      redisStore.delete(k);
      redisTtls.delete(k);
      return 1;
    }
    async expire(k, seconds) {
      if (!redisStore.has(k)) return 0;
      redisTtls.set(k, seconds);
      return 1;
    }
    async sadd(k, ...m) { const set = new Set(redisStore.get(k) || []); m.forEach((x) => set.add(x)); redisStore.set(k, [...set]); return m.length; }
    async srem(k, ...m) { redisStore.set(k, (redisStore.get(k) || []).filter((x) => !m.includes(x))); return m.length; }
    async smembers(k) { return redisStore.get(k) || []; }
    async getdel(k) { const v = redisStore.has(k) ? redisStore.get(k) : null; redisStore.delete(k); redisTtls.delete(k); return v; }
    // Lists, as Upstash keeps them: strings pushed on the left, read back parsed.
    async lpush(k, ...vals) { const list = redisStore.get(k) || []; redisStore.set(k, [...vals.reverse(), ...list]); return redisStore.get(k).length; }
    async ltrim(k, start, stop) { redisStore.set(k, (redisStore.get(k) || []).slice(start, stop + 1)); return "OK"; }
    async lrange(k, start, stop) { return (redisStore.get(k) || []).slice(start, stop + 1).map((v) => { try { return JSON.parse(v); } catch { return v; } }); }
    async incr(k) { const n = Number(redisStore.get(k) || 0) + 1; redisStore.set(k, n); return n; }
  }
}));

vi.mock("fs", () => ({
  promises: {
    readFile: async (p) => {
      if (!fsFiles.has(p)) { const e = new Error("ENOENT"); e.code = "ENOENT"; throw e; }
      return fsFiles.get(p);
    },
    writeFile: async (p, v) => { fsFiles.set(p, v); fsTimes.set(p, Date.now()); },
    stat: async (p) => {
      if (!fsFiles.has(p)) { const e = new Error("ENOENT"); e.code = "ENOENT"; throw e; }
      return { mtimeMs: fsTimes.get(p) ?? Date.now() };
    },
    open: async (p, flags) => {
      if (flags === "wx" && fsFiles.has(p)) { const e = new Error("EEXIST"); e.code = "EEXIST"; throw e; }
      fsFiles.set(p, ""); fsTimes.set(p, Date.now());
      return { close: async () => {} };
    },
    unlink: async (p) => {
      if (!fsFiles.has(p)) { const e = new Error("ENOENT"); e.code = "ENOENT"; throw e; }
      fsFiles.delete(p);
    },
    mkdir: async () => {}
  }
}));

// Re-import store.js per test so its memoised redis() handle and the
// env-driven backend choice are evaluated fresh.
async function loadStore() {
  vi.resetModules();
  return import("@/lib/store");
}

const dataFile = (slug) => path.join(process.cwd(), ".data", `${slug}.data.json`);
const metaFile = (slug) => path.join(process.cwd(), ".data", `${slug}.meta.json`);
const legacyFile = path.join(process.cwd(), ".data", "team.json");

// TEAMS / SITE_PASSWORD decide which ONE team may inherit the pre-multi-team
// document; every test starts with neither set (no team inherits).
const KEYS = ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "TEAMS", "SITE_PASSWORD"];
const envFirstTeam = (slug) => { process.env.TEAMS = JSON.stringify([{ slug, name: "First", password: "code-1" }, { slug: "second", name: "Second", password: "code-2" }]); };
let saved;
beforeEach(() => {
  saved = {};
  for (const k of KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
  redisStore.clear();
  redisTtls.clear();
  fsFiles.clear();
  fsTimes.clear();
  redisSets.length = 0;
  afterSet.run = null;
  lostAnswer.set = false;
  lostAnswer.eval = false;
  evalCalls.length = 0;
  afterGet.run = null;
});
afterEach(() => {
  for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
});

function useRedis() {
  process.env.UPSTASH_REDIS_REST_URL = "https://redis.test";
  process.env.UPSTASH_REDIS_REST_TOKEN = "token";
}

describe("store — Redis backend", () => {
  beforeEach(useRedis);

  it("reads and writes per-team data under team:<slug>:data", async () => {
    const { getData, setData } = await loadStore();
    await setData("a", { x: 1 });
    expect(redisStore.get("team:a:data")).toEqual({ x: 1 });
    expect(await getData("a")).toEqual({ x: 1 });
  });

  it("returns null when a team has no data and no legacy doc to migrate", async () => {
    const { getData } = await loadStore();
    expect(await getData("a")).toBeNull();
  });

  it("migrates the pre-multi-team team:data into team:<slug>:data on first read — for the FIRST env-defined team only", async () => {
    envFirstTeam("kangaroos-white");
    redisStore.set("team:data", { legacy: true });
    const { getData } = await loadStore();
    const v = await getData("kangaroos-white");
    expect(v).toEqual({ legacy: true });
    // The migration also persists under the new per-team key.
    expect(redisStore.get("team:kangaroos-white:data")).toEqual({ legacy: true });
  });

  it("a second env team, a wizard-created team and an unknown slug never inherit the legacy doc (the cross-team leak)", async () => {
    envFirstTeam("kangaroos-white");
    redisStore.set("team:data", { legacy: true, team: { name: "Original" } });
    const { getData } = await loadStore();
    // A brand-new team must read as EMPTY so the wizard seeds it, not as a
    // copy of the original team's document.
    expect(await getData("second")).toBeNull();
    expect(await getData("u9-blue")).toBeNull();
    expect(redisStore.has("team:second:data")).toBe(false);
    expect(redisStore.has("team:u9-blue:data")).toBe(false);
    // No env teams at all (wizard-only club): nobody inherits.
    delete process.env.TEAMS;
    const fresh = await loadStore();
    expect(await fresh.getData("kangaroos-white")).toBeNull();
  });

  it("single-team SITE_PASSWORD mode: only 'default' inherits", async () => {
    process.env.SITE_PASSWORD = "code";
    redisStore.set("team:data", { legacy: true });
    const { getData } = await loadStore();
    expect(await getData("u9-blue")).toBeNull();
    expect(await getData("default")).toEqual({ legacy: true });
  });

  it("does not adopt the legacy doc once the per-team key exists", async () => {
    envFirstTeam("a");
    redisStore.set("team:data", { legacy: true });
    redisStore.set("team:a:data", { current: true });
    const { getData } = await loadStore();
    expect(await getData("a")).toEqual({ current: true });
  });

  it("getMeta falls back to legacy meta only for the legacy owner, then to {}", async () => {
    const { getMeta } = await loadStore();
    expect(await getMeta("a")).toEqual({});

    redisStore.set("team:meta", { lastSyncAt: 123 });
    const fresh = await loadStore();
    expect(await fresh.getMeta("a")).toEqual({}); // not the owner: no inherited sync clock
    envFirstTeam("a");
    const owner = await loadStore();
    expect(await owner.getMeta("a")).toEqual({ lastSyncAt: 123 });
  });

  it("updateData makes a change over the document as stored and gives back what the change gave", async () => {
    const { setData, getData, updateData } = await loadStore();
    await setData("a", { n: 1, keep: true });
    const out = await updateData("a", (doc) => ({ write: { ...doc, n: doc.n + 1 }, said: "ok" }));
    expect(out).toEqual({ write: { n: 2, keep: true }, said: "ok" });
    expect(await getData("a")).toEqual({ n: 2, keep: true });
  });

  it("updateData with no write stores nothing", async () => {
    const { setData, getData, updateData } = await loadStore();
    await setData("a", { n: 1 });
    expect(await updateData("a", () => ({ refused: true }))).toEqual({ refused: true });
    expect(await getData("a")).toEqual({ n: 1 });
  });

  it("updateData gives a team with no document null", async () => {
    const { getData, updateData } = await loadStore();
    await updateData("a", (doc) => ({ write: { was: doc } }));
    expect(await getData("a")).toEqual({ was: null });
  });

  it("two changes at the same moment are both kept: the one written over makes its change again over the other's", async () => {
    const { setData, getData, updateData } = await loadStore();
    await setData("a", { replies: {} });
    // Both read before either writes.
    let readA, readB;
    const bothRead = new Promise((r) => { let n = 0; readA = readB = () => { if (++n === 2) r(); }; });
    const a = updateData("a", async (doc) => { readA(); await bothRead; return { write: { ...doc, replies: { ...doc.replies, sam: "yes" } } }; });
    const b = updateData("a", async (doc) => { readB(); await bothRead; return { write: { ...doc, replies: { ...doc.replies, alex: "no" } } }; });
    await Promise.all([a, b]);
    expect(await getData("a")).toEqual({ replies: { sam: "yes", alex: "no" } });
  });

  it("a plain write between a change's read and its write makes the change again over it", async () => {
    const { setData, getData, updateData } = await loadStore();
    await setData("a", { n: 1, x: 0 });
    let runs = 0;
    await updateData("a", async (doc) => {
      runs += 1;
      if (runs === 1) await setData("a", { n: 1, x: 5 }); // lands after this read
      return { write: { ...doc, n: doc.n + 1 } };
    });
    expect(runs).toBe(2);
    expect(await getData("a")).toEqual({ n: 2, x: 5 });
  });

  it("a write whose answer is lost and is sent again is taken as written, not made a second time", async () => {
    const { setData, getData, updateData } = await loadStore();
    await setData("a", { rules: ["r1"] });
    let runs = 0;
    lostAnswer.eval = true;
    await updateData("a", (doc) => { runs += 1; return { write: { rules: [...doc.rules, "r2"] } }; });
    expect(runs).toBe(1);
    expect(await getData("a")).toEqual({ rules: ["r1", "r2"] });
  });

  it("a write whose answer is lost, sent again after another write has landed, is still taken as written", async () => {
    const { setData, getData, updateData } = await loadStore();
    await setData("a", { rules: ["r1"], x: 0 });
    let runs = 0;
    lostAnswer.eval = () => setData("a", { ...redisStore.get("team:a:data"), x: 1 });
    const out = await updateData("a", (doc) => { runs += 1; return { write: { ...doc, rules: [...doc.rules, "r2"] }, added: true }; });
    expect(runs).toBe(1);
    expect(out.added).toBe(true);
    expect(await getData("a")).toEqual({ rules: ["r1", "r2"], x: 1 });
  });

  it("the legacy document is carried over only while the team has none: never over a change made to it", async () => {
    envFirstTeam("kangaroos-white");
    redisStore.set("team:data", { legacy: true });
    const { getData, updateData } = await loadStore();
    // A plain read finds no document; before it carries the legacy one over,
    // a change carries it over and is written.
    afterGet.run = async () => { await updateData("kangaroos-white", (doc) => ({ write: { ...doc, changed: true } })); };
    expect(await getData("kangaroos-white")).toEqual({ legacy: true, changed: true });
    expect(redisStore.get("team:kangaroos-white:data")).toEqual({ legacy: true, changed: true });
  });

  it("a change read before a team is wiped is not written back afterwards", async () => {
    const { setData, getData, updateData, deleteData } = await loadStore();
    await setData("a", { n: 1 });
    let runs = 0;
    await updateData("a", async (doc) => {
      runs += 1;
      if (runs === 1) await deleteData("a");
      return doc ? { write: { ...doc, n: 2 } } : { gone: true };
    });
    expect(runs).toBe(2);
    expect(await getData("a")).toBeNull();
  });

  it("a document that never stops changing: updateData gives up rather than write over it", async () => {
    const { setData, getData, updateData, UPDATE_TRIES } = await loadStore();
    await setData("a", { n: 0 });
    let runs = 0;
    await expect(updateData("a", async (doc) => {
      runs += 1;
      await setData("a", { n: 100 + runs });
      return { write: { n: -1 } };
    })).rejects.toThrow(/store busy/);
    expect(runs).toBe(UPDATE_TRIES);
    expect(await getData("a")).toEqual({ n: 100 + UPDATE_TRIES });
  });

  it("updateData carries the pre-multi-team document over for the legacy owner before changing it", async () => {
    envFirstTeam("kangaroos-white");
    redisStore.set("team:data", { legacy: true });
    const { getData, updateData } = await loadStore();
    await updateData("kangaroos-white", (doc) => ({ write: { ...doc, more: 1 } }));
    expect(await getData("kangaroos-white")).toEqual({ legacy: true, more: 1 });
  });

  it("updateStoredTeams adds to the list as stored: two teams made at once are both kept", async () => {
    const { getStoredTeams, updateStoredTeams } = await loadStore();
    let go;
    const both = new Promise((r) => { let n = 0; go = () => { if (++n === 2) r(); }; });
    await Promise.all(["t1", "t2"].map((slug) => updateStoredTeams(async (list) => { go(); await both; return { write: [...list, { slug }] }; })));
    expect((await getStoredTeams()).map((t) => t.slug).sort()).toEqual(["t1", "t2"]);
  });

  it("deleteData wipes one team's data and meta and nothing else", async () => {
    const { setData, setMeta, deleteData, getData, getMeta } = await loadStore();
    await setData("a", { x: 1 }); await setMeta("a", { lastSyncAt: 1 });
    await setData("b", { y: 2 });
    redisStore.set("team:data", { legacy: true });
    await deleteData("a");
    expect(await getData("a")).toBeNull();
    expect(await getMeta("a")).toEqual({});
    expect(await getData("b")).toEqual({ y: 2 });
    expect(redisStore.get("team:data")).toEqual({ legacy: true });
  });

  it("legacyOwnerSlug reads the env directly", async () => {
    const { legacyOwnerSlug } = await loadStore();
    expect(legacyOwnerSlug({})).toBeNull();
    expect(legacyOwnerSlug({ SITE_PASSWORD: "x" })).toBe("default");
    expect(legacyOwnerSlug({ TEAMS: JSON.stringify([{ slug: "k", password: "p" }]), SITE_PASSWORD: "x" })).toBe("k");
    expect(legacyOwnerSlug({ TEAMS: "{bad" })).toBeNull();
    expect(legacyOwnerSlug({ TEAMS: "[]" })).toBeNull();
  });

  it("setMeta writes under team:<slug>:meta", async () => {
    const { setMeta } = await loadStore();
    await setMeta("a", { lastSyncAt: 9 });
    expect(redisStore.get("team:a:meta")).toEqual({ lastSyncAt: 9 });
  });

  it("defaults the slug to 'default'", async () => {
    const { getData, setData } = await loadStore();
    await setData(undefined, { d: 1 });
    expect(redisStore.get("team:default:data")).toEqual({ d: 1 });
    expect(await getData()).toEqual({ d: 1 });
  });
});

describe("store — a team's sync lock", () => {
  it("redis: one holder at a time, taken with set-if-absent and an expiry, and free again once dropped", async () => {
    process.env.UPSTASH_REDIS_REST_URL = "https://x.test"; process.env.UPSTASH_REDIS_REST_TOKEN = "t";
    const { takeLock, dropLock } = await loadStore();
    expect(await takeLock("u9", "sync")).toBe(true);
    expect(await takeLock("u9", "sync")).toBe(false);
    expect(await takeLock("u10", "sync")).toBe(true); // another team's is its own
    expect(redisSets[0]).toEqual({ k: "team:u9:lock:sync", opts: { nx: true, ex: 60 } });
    await dropLock("u9", "sync");
    expect(await takeLock("u9", "sync")).toBe(true);
  });

  it("files: one holder at a time; a lock left behind longer than its expiry is taken over", async () => {
    const { takeLock, dropLock } = await loadStore();
    const lock = path.join(process.cwd(), ".data", "u9.lock-sync.json");
    expect(await takeLock("u9", "sync")).toBe(true);
    expect(fsFiles.has(lock)).toBe(true);
    expect(await takeLock("u9", "sync")).toBe(false);
    fsTimes.set(lock, Date.now() - 61_000); // left by a run that never finished
    expect(await takeLock("u9", "sync")).toBe(true);
    await dropLock("u9", "sync");
    expect(fsFiles.has(lock)).toBe(false);
    await dropLock("u9", "sync"); // dropping a lock that is not there is fine
  });
});

describe("store — wizard teams doc", () => {
  it("redis: defaults to [] and round-trips under club:teams", async () => {
    useRedis();
    const { getStoredTeams, setStoredTeams } = await loadStore();
    expect(await getStoredTeams()).toEqual([]);
    const teams = [{ slug: "b", name: "Team B", password: "code-b" }];
    await setStoredTeams(teams);
    expect(redisStore.get("club:teams")).toEqual(teams);
    expect(await getStoredTeams()).toEqual(teams);
  });

  it("file backend: persists to .data/club.teams.json", async () => {
    const { getStoredTeams, setStoredTeams } = await loadStore();
    expect(await getStoredTeams()).toEqual([]);
    await setStoredTeams([{ slug: "b", name: "B", password: "p" }]);
    const p = path.join(process.cwd(), ".data", "club.teams.json");
    expect(JSON.parse(fsFiles.get(p))).toEqual([{ slug: "b", name: "B", password: "p" }]);
  });
});

describe("store — club access doc", () => {
  it("redis: defaults to {} and round-trips the doc under club:access", async () => {
    useRedis();
    const { getClubAccess, setClubAccess } = await loadStore();
    expect(await getClubAccess()).toEqual({});
    const doc = { clubAdmins: ["td@club.com"], overrides: { "x@y.com": { a: "viewer" } } };
    await setClubAccess(doc);
    expect(redisStore.get("club:access")).toEqual(doc);
    expect(await getClubAccess()).toEqual(doc);
  });

  it("file backend: defaults to {} and persists to .data/club.access.json", async () => {
    const { getClubAccess, setClubAccess } = await loadStore();
    expect(await getClubAccess()).toEqual({});
    await setClubAccess({ clubAdmins: ["td@club.com"] });
    const p = path.join(process.cwd(), ".data", "club.access.json");
    expect(JSON.parse(fsFiles.get(p))).toEqual({ clubAdmins: ["td@club.com"] });
    expect(await getClubAccess()).toEqual({ clubAdmins: ["td@club.com"] });
  });
});

describe("store — file backend (dev, no Upstash)", () => {
  it("reads and writes a per-team JSON file", async () => {
    const { getData, setData } = await loadStore();
    await setData("a", { x: 1 });
    expect(JSON.parse(fsFiles.get(dataFile("a")))).toEqual({ x: 1 });
    expect(await getData("a")).toEqual({ x: 1 });
  });

  it("updateData: changes to one file go one at a time, each over the last", async () => {
    const { setData, getData, updateData } = await loadStore();
    await setData("a", { replies: {} });
    await Promise.all(["sam", "alex", "milo"].map((kid) => updateData("a", async (doc) => {
      await new Promise((r) => setTimeout(r, 1));
      return { write: { ...doc, replies: { ...doc.replies, [kid]: "yes" } } };
    })));
    expect(Object.keys((await getData("a")).replies).sort()).toEqual(["alex", "milo", "sam"]);
  });

  it("falls back to the legacy .data/team.json only for the legacy owner", async () => {
    fsFiles.set(legacyFile, JSON.stringify({ legacy: true }));
    const { getData } = await loadStore();
    expect(await getData("a")).toBeNull(); // a wizard team stays empty
    envFirstTeam("a");
    const owner = await loadStore();
    expect(await owner.getData("a")).toEqual({ legacy: true });
    expect(await owner.getData("second")).toBeNull();
  });

  it("returns null when neither the per-team nor the legacy file exists", async () => {
    const { getData } = await loadStore();
    expect(await getData("a")).toBeNull();
  });

  it("deleteData unlinks the team's files and tolerates a missing one", async () => {
    const { setData, setMeta, deleteData, getData, getMeta } = await loadStore();
    await setData("a", { x: 1 }); await setMeta("a", { lastSyncAt: 1 });
    await deleteData("a");
    expect(fsFiles.has(dataFile("a"))).toBe(false);
    expect(fsFiles.has(metaFile("a"))).toBe(false);
    expect(await getData("a")).toBeNull();
    expect(await getMeta("a")).toEqual({});
    await expect(deleteData("never-existed")).resolves.toBeUndefined();
  });

  it("persists data as pretty-printed JSON", async () => {
    const { setData } = await loadStore();
    await setData("a", { x: 1 });
    expect(fsFiles.get(dataFile("a"))).toBe(JSON.stringify({ x: 1 }, null, 2));
  });

  it("getMeta reads the meta file or defaults to {}", async () => {
    const { getMeta, setMeta } = await loadStore();
    expect(await getMeta("a")).toEqual({});
    await setMeta("a", { lastSyncAt: 5 });
    expect(JSON.parse(fsFiles.get(metaFile("a")))).toEqual({ lastSyncAt: 5 });
    expect(await getMeta("a")).toEqual({ lastSyncAt: 5 });
  });
});

describe("the questions asked on a team's Ask tab", () => {
  const entry = (n) => ({ at: `2026-11-28T0${n}:00:00.000Z`, q: `Question ${n}`, how: "quick", who: { label: "Someone with the team code" } });

  it("Redis: each one pushed to the team's own list, newest first, the list cut back to its limit", async () => {
    useRedis();
    const store = await loadStore();
    for (const n of [1, 2, 3, 4]) await store.addAskLog("u10", entry(n), 3);
    expect(redisStore.get("team:u10:asklog").map((v) => JSON.parse(v).q)).toEqual(["Question 4", "Question 3", "Question 2"]);
    expect((await store.getAskLog("u10")).map((e) => e.q)).toEqual(["Question 4", "Question 3", "Question 2"]);
    expect((await store.getAskLog("u10", 1)).map((e) => e.q)).toEqual(["Question 4"]);
    expect(await store.getAskLog("u9")).toEqual([]);
  });

  it("Redis: an entry that won't read is passed over", async () => {
    useRedis();
    const store = await loadStore();
    redisStore.set("team:u10:asklog", ["{not json", JSON.stringify(entry(1))]);
    expect((await store.getAskLog("u10")).map((e) => e.q)).toEqual(["Question 1"]);
  });

  it("files: the same, kept in the team's own file", async () => {
    const store = await loadStore();
    for (const n of [1, 2, 3]) await store.addAskLog("u10", entry(n), 2);
    const p = path.join(process.cwd(), ".data", "u10.asklog.json");
    expect(JSON.parse(fsFiles.get(p)).map((e) => e.q)).toEqual(["Question 3", "Question 2"]);
    expect((await store.getAskLog("u10")).map((e) => e.q)).toEqual(["Question 3", "Question 2"]);
    expect(await store.getAskLog("u9")).toEqual([]);
  });

  it("go with the team when it is removed", async () => {
    useRedis();
    let store = await loadStore();
    await store.addAskLog("u10", entry(1));
    await store.deleteData("u10");
    expect(redisStore.has("team:u10:asklog")).toBe(false);
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    store = await loadStore();
    await store.addAskLog("u10", entry(1));
    await store.deleteData("u10");
    expect(fsFiles.has(path.join(process.cwd(), ".data", "u10.asklog.json"))).toBe(false);
  });
});

describe("register interest on the public site", () => {
  const entry = (n) => ({ at: `2026-12-06T0${n}:00:00.000Z`, name: `Person ${n}`, email: `p${n}@example.com`, club: "", role: "Coach", teams: "1", page: "overview" });

  it("Redis: each entry pushed to the site's one list, newest first, the list cut back to its limit", async () => {
    useRedis();
    const store = await loadStore();
    for (const n of [1, 2, 3, 4]) await store.addInterest(entry(n), 3);
    expect(redisStore.get("site:interest").map((v) => JSON.parse(v).name)).toEqual(["Person 4", "Person 3", "Person 2"]);
    expect((await store.getInterest()).map((e) => e.name)).toEqual(["Person 4", "Person 3", "Person 2"]);
    expect((await store.getInterest(1)).map((e) => e.name)).toEqual(["Person 4"]);
    redisStore.set("site:interest", ["{not json", JSON.stringify(entry(1))]);
    expect((await store.getInterest()).map((e) => e.name)).toEqual(["Person 1"]);
  });

  it("files: the same, kept in .data/site.interest.json", async () => {
    const store = await loadStore();
    expect(await store.getInterest()).toEqual([]);
    for (const n of [1, 2, 3]) await store.addInterest(entry(n), 2);
    const p = path.join(process.cwd(), ".data", "site.interest.json");
    expect(JSON.parse(fsFiles.get(p)).map((e) => e.name)).toEqual(["Person 3", "Person 2"]);
    expect((await store.getInterest()).map((e) => e.name)).toEqual(["Person 3", "Person 2"]);
  });
});

describe("store — counting what happens", () => {
  it("Redis: the count's key is made with its expiry first, then counted, so it always ends", async () => {
    useRedis();
    const store = await loadStore();
    expect([await store.countHit("interest:from:abc", 600), await store.countHit("interest:from:abc", 600), await store.countHit("interest:from:abc", 600)]).toEqual([1, 2, 3]);
    expect(redisSets.filter((s) => s.k === "count:interest:from:abc").map((s) => s.opts)).toEqual([{ nx: true, ex: 600 }, { nx: true, ex: 600 }, { nx: true, ex: 600 }]);
    expect(redisTtls.get("count:interest:from:abc")).toBe(600);
    expect(await store.countHit("interest:from:def", 600)).toBe(1);
    redisStore.delete("count:interest:from:abc"); // its time is up
    expect(await store.countHit("interest:from:abc", 600)).toBe(1);
    expect(redisTtls.get("count:interest:from:abc")).toBe(600);
  });

  it("Redis: a count whose time runs out between its two steps still ends, and a running one keeps its end", async () => {
    useRedis();
    const store = await loadStore();
    // A count of 4 with a second to go: the set-if-absent finds it, then its
    // time runs out before it's counted, so counting starts a key of its own.
    redisStore.set("count:interest:from:abc", 4);
    redisTtls.set("count:interest:from:abc", 1);
    afterSet.run = (k) => { redisStore.delete(k); redisTtls.delete(k); afterSet.run = null; };
    expect(await store.countHit("interest:from:abc", 600)).toBe(1);
    expect(redisTtls.get("count:interest:from:abc")).toBe(600);
    redisTtls.set("count:interest:from:abc", 5); // five seconds left of it
    expect(await store.countHit("interest:from:abc", 600)).toBe(2);
    expect(redisTtls.get("count:interest:from:abc")).toBe(5);
  });

  it("files (npm run dev): counted in memory, starting again once its time is up", async () => {
    const store = await loadStore();
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    expect([await store.countHit("k", 60), await store.countHit("k", 60)]).toEqual([1, 2]);
    now.mockReturnValue(1_000_000 + 59_000);
    expect(await store.countHit("k", 60)).toBe(3);
    now.mockReturnValue(1_000_000 + 61_000);
    expect(await store.countHit("k", 60)).toBe(1);
    now.mockRestore();
  });

});

describe("store — a turn at something once in a while", () => {
  const KEY = "count:interest:confirmed:abc";
  const isTurn = (t) => Number.isSafeInteger(t) && t > 1;

  it("Redis: one at a time, taken with set-if-absent and its expiry in one step, so it always ends", async () => {
    useRedis();
    const store = await loadStore();
    const turn = await store.takeTurn("interest:confirmed:abc", 86400);
    expect(isTurn(turn)).toBe(true);
    expect(redisStore.get(KEY)).toBe(turn);
    expect(redisSets.filter((s) => s.k === KEY).map((s) => s.opts)).toEqual([{ nx: true, ex: 86400 }]);
    expect(redisTtls.get(KEY)).toBe(86400);
    expect(await store.takeTurn("interest:confirmed:abc", 86400)).toBe(null);
    expect(isTurn(await store.takeTurn("interest:confirmed:def", 86400))).toBe(true);
    redisStore.delete(KEY); // its time is up
    const next = await store.takeTurn("interest:confirmed:abc", 86400);
    expect(isTurn(next) && next !== turn).toBe(true);
  });

  it("Redis: kept where the confirmations were counted before, so a deploy or a rollback confirms no one twice", async () => {
    useRedis();
    const store = await loadStore();
    // The code before this one counted each confirmation with countHit on the
    // same key, and sent it only at 1.
    expect(await store.countHit("interest:confirmed:abc", 86400)).toBe(1); // confirmed by the code before
    expect(await store.takeTurn("interest:confirmed:abc", 86400)).toBe(null);
    const turn = await store.takeTurn("interest:confirmed:def", 86400); // confirmed by this code
    expect(await store.countHit("interest:confirmed:def", 86400)).toBe(turn + 1); // the code before won't send at that
  });

  it("Redis: a turn whose answer was lost, and taken again by the client sending it again, is still the caller's", async () => {
    useRedis();
    const store = await loadStore();
    lostAnswer.set = true;
    const turn = await store.takeTurn("interest:confirmed:abc", 86400);
    expect(isTurn(turn)).toBe(true);
    expect(redisStore.get(KEY)).toBe(turn);
    expect(await store.takeTurn("interest:confirmed:abc", 86400)).toBe(null); // and no one else's
  });

  it("Redis: one given back is gone, so the next is taken afresh, with a whole day of its own", async () => {
    useRedis();
    const store = await loadStore();
    const turn = await store.takeTurn("interest:confirmed:abc", 86400);
    redisTtls.set(KEY, 30); // most of its day gone
    await store.giveBackTurn("interest:confirmed:abc", turn);
    expect(redisStore.has(KEY)).toBe(false);
    expect(isTurn(await store.takeTurn("interest:confirmed:abc", 86400))).toBe(true);
    expect(redisTtls.get(KEY)).toBe(86400);
    await store.giveBackTurn("interest:confirmed:never-taken", turn);
    expect(isTurn(await store.takeTurn("interest:confirmed:never-taken", 86400))).toBe(true);
  });

  it("Redis: a turn is given back only while it's still there: never someone else's, nor a count from the code before", async () => {
    useRedis();
    const store = await loadStore();
    const first = await store.takeTurn("interest:confirmed:abc", 86400);
    await store.giveBackTurn("interest:confirmed:abc", first);
    const second = await store.takeTurn("interest:confirmed:abc", 86400);
    await store.giveBackTurn("interest:confirmed:abc", first); // the first give-back, sent again after its answer was lost
    expect(redisStore.get(KEY)).toBe(second);
    expect(await store.takeTurn("interest:confirmed:abc", 86400)).toBe(null);
    redisStore.set(KEY, 1); // counted by the code before
    await store.giveBackTurn("interest:confirmed:abc", second);
    expect(redisStore.get(KEY)).toBe(1);
  });

  it("files (npm run dev): the same, in memory", async () => {
    const store = await loadStore();
    const now = vi.spyOn(Date, "now").mockReturnValue(2_000_000);
    const first = await store.takeTurn("r", 60);
    expect(isTurn(first)).toBe(true);
    expect(await store.takeTurn("r", 60)).toBe(null);
    now.mockReturnValue(2_000_000 + 30_000);
    await store.giveBackTurn("r", first);
    const second = await store.takeTurn("r", 60);
    expect(isTurn(second)).toBe(true);
    expect(await store.takeTurn("r", 60)).toBe(null);
    await store.giveBackTurn("r", first); // not this turn's number: it stays
    now.mockReturnValue(2_000_000 + 61_000); // the first turn would have ended; this one runs to +90 s
    expect(await store.takeTurn("r", 60)).toBe(null);
    now.mockReturnValue(2_000_000 + 91_000);
    expect(isTurn(await store.takeTurn("r", 60))).toBe(true);
    await store.giveBackTurn("never-taken", first);
    expect(isTurn(await store.takeTurn("never-taken", 60))).toBe(true);
    now.mockRestore();
  });
});

describe("the AI assistants' sign-in records", () => {
  it("Redis: kept under mcp:<kind>:<id>, with Redis's own expiry and an exp of their own", async () => {
    useRedis();
    const store = await loadStore();
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    await store.mcpPut("code", "abc", { grant: "g1" }, 60);
    expect(redisStore.get("mcp:code:abc")).toEqual({ grant: "g1", exp: 1_060_000 });
    expect(redisSets.find((s) => s.k === "mcp:code:abc").opts).toEqual({ ex: 60 });
    expect(await store.mcpGet("code", "abc")).toEqual({ grant: "g1", exp: 1_060_000 });
    await store.mcpPut("grant", "g1", { mode: "account", email: "a@example.com" });
    expect(redisSets.some((s) => s.k === "mcp:grant:g1")).toBe(false); // no expiry asked, none set
    now.mockReturnValue(1_060_000); // its time is up, even if Redis hasn't forgotten it yet
    expect(await store.mcpGet("code", "abc")).toBeNull();
    now.mockRestore();
  });

  it("Redis: taking a record reads and deletes it in one step, so it works once", async () => {
    useRedis();
    const store = await loadStore();
    await store.mcpPut("rt", "h1", { grant: "g1" }, 600);
    expect(await store.mcpTake("rt", "h1")).toMatchObject({ grant: "g1" });
    expect(await store.mcpTake("rt", "h1")).toBeNull();
    expect(redisStore.has("mcp:rt:h1")).toBe(false);
    await store.mcpPut("pat", "h2", { grant: "g1" });
    await store.mcpDrop("pat", "h2");
    expect(await store.mcpGet("pat", "h2")).toBeNull();
    expect(await store.mcpGet("pat", "")).toBeNull();
  });

  it("Redis: a write may be made only over a record still there (SET XX), or only where there is none (SET NX)", async () => {
    useRedis();
    const store = await loadStore();
    // Over one still there: a grant ended a moment ago is not brought back.
    expect(await store.mcpPut("grant", "g1", { n: 1 }, 60, { onlyIfExists: true })).toBeNull();
    expect(redisStore.has("mcp:grant:g1")).toBe(false);
    expect(redisSets.find((s) => s.k === "mcp:grant:g1").opts).toEqual({ ex: 60, xx: true });
    await store.mcpPut("grant", "g1", { n: 1 }, 60);
    expect(await store.mcpPut("grant", "g1", { n: 2 }, 60, { onlyIfExists: true })).toMatchObject({ n: 2 });
    expect(await store.mcpGet("grant", "g1")).toMatchObject({ n: 2 });
    // Only where there is none: of two claims, the first wins.
    expect(await store.mcpPut("reqdone", "r1", { by: "first" }, 60, { onlyIfAbsent: true })).toMatchObject({ by: "first" });
    expect(await store.mcpPut("reqdone", "r1", { by: "second" }, 60, { onlyIfAbsent: true })).toBeNull();
    expect(await store.mcpGet("reqdone", "r1")).toMatchObject({ by: "first" });
    expect(redisSets.filter((s) => s.k === "mcp:reqdone:r1").map((s) => s.opts)).toEqual([{ ex: 60, nx: true }, { ex: 60, nx: true }]);
  });

  it("Redis: a claim whose answer was lost, and made again by the client sending it again, is still the caller's", async () => {
    useRedis();
    const store = await loadStore();
    lostAnswer.set = true;
    const first = await store.mcpPut("reqdone", "r1", { pending: true }, 60, { onlyIfAbsent: true });
    expect(first).toMatchObject({ pending: true });
    expect(redisSets.filter((s) => s.k === "mcp:reqdone:r1")).toHaveLength(2); // sent, then sent again
    // A rival's claim, lost or not, is still not given: the record there isn't theirs.
    lostAnswer.set = true;
    expect(await store.mcpPut("reqdone", "r1", { pending: true }, 60, { onlyIfAbsent: true })).toBeNull();
    expect(await store.mcpPut("reqdone", "r1", { pending: true }, 60, { onlyIfAbsent: true })).toBeNull();
    expect((await store.mcpGet("reqdone", "r1")).claim).toBe(first.claim);
  });

  it("files: the same conditional writes, a run-out record counting as none", async () => {
    const store = await loadStore();
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    expect(await store.mcpPut("grant", "g1", { n: 1 }, 60, { onlyIfExists: true })).toBeNull();
    expect(await store.mcpGet("grant", "g1")).toBeNull();
    await store.mcpPut("grant", "g1", { n: 1 }, 60);
    expect(await store.mcpPut("grant", "g1", { n: 2 }, 60, { onlyIfExists: true })).toMatchObject({ n: 2 });
    expect(await store.mcpPut("reqdone", "r1", { by: "first" }, 10, { onlyIfAbsent: true })).toMatchObject({ by: "first" });
    expect(await store.mcpPut("reqdone", "r1", { by: "second" }, 10, { onlyIfAbsent: true })).toBeNull();
    now.mockReturnValue(1_011_000);
    expect(await store.mcpPut("grant", "g1", { n: 3 }, 60, { onlyIfExists: true })).toMatchObject({ n: 3 });
    expect(await store.mcpPut("reqdone", "r1", { by: "later" }, 10, { onlyIfAbsent: true })).toMatchObject({ by: "later" });
    now.mockReturnValue(1_100_000);
    expect(await store.mcpPut("grant", "g1", { n: 4 }, 60, { onlyIfExists: true })).toBeNull();
    now.mockRestore();
  });

  it("files: one file per kind, run-out records passed over and dropped on the next write", async () => {
    const store = await loadStore();
    const p = path.join(process.cwd(), ".data", "mcp.code.json");
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    await store.mcpPut("code", "a", { n: 1 }, 10);
    await store.mcpPut("code", "b", { n: 2 }, 100);
    expect(Object.keys(JSON.parse(fsFiles.get(p)))).toEqual(["a", "b"]);
    now.mockReturnValue(1_020_000);
    expect(await store.mcpGet("code", "a")).toBeNull();
    expect(await store.mcpGet("code", "b")).toMatchObject({ n: 2 });
    await store.mcpPut("code", "c", { n: 3 });
    expect(Object.keys(JSON.parse(fsFiles.get(p)))).toEqual(["b", "c"]);
    expect(await store.mcpTake("code", "b")).toMatchObject({ n: 2 });
    expect(await store.mcpTake("code", "b")).toBeNull();
    await store.mcpDrop("code", "c");
    await store.mcpDrop("code", "never");
    expect(JSON.parse(fsFiles.get(p))).toEqual({});
    now.mockRestore();
  });
});

describe("the AI assistants' lists of grants", () => {
  it("Redis: a set per name, each id once", async () => {
    useRedis();
    const store = await loadStore();
    await store.mcpIndexAdd("owner:a", "g1"); await store.mcpIndexAdd("owner:a", "g2"); await store.mcpIndexAdd("owner:a", "g1");
    expect(await store.mcpIndexList("owner:a")).toEqual(["g1", "g2"]);
    await store.mcpIndexRemove("owner:a", "g1");
    expect(await store.mcpIndexList("owner:a")).toEqual(["g2"]);
    expect(await store.mcpIndexList("owner:b")).toEqual([]);
  });

  it("files: the same, in .data/mcp.idx.json", async () => {
    const store = await loadStore();
    await store.mcpIndexAdd("owner:a", "g1"); await store.mcpIndexAdd("owner:a", "g2"); await store.mcpIndexAdd("owner:a", "g1");
    expect(await store.mcpIndexList("owner:a")).toEqual(["g1", "g2"]);
    await store.mcpIndexRemove("owner:a", "g1"); await store.mcpIndexRemove("owner:a", "g2"); await store.mcpIndexRemove("owner:z", "g2");
    expect(JSON.parse(fsFiles.get(path.join(process.cwd(), ".data", "mcp.idx.json")))).toEqual({});
  });
});

describe("what AI assistants did", () => {
  const entry = (n) => ({ at: `2026-12-06T0${n}:00:00.000Z`, event: `tool_${n}`, team: "u10" });

  it("Redis: one list for the site, newest first, cut back to its limit, kept when a team is removed", async () => {
    useRedis();
    const store = await loadStore();
    for (const n of [1, 2, 3]) await store.addMcpLog(entry(n), 2);
    expect((await store.getMcpLog()).map((e) => e.event)).toEqual(["tool_3", "tool_2"]);
    expect((await store.getMcpLog(1)).map((e) => e.event)).toEqual(["tool_3"]);
    await store.deleteData("u10");
    expect(redisStore.get("site:mcplog")).toHaveLength(2);
    redisStore.set("site:mcplog", ["{bad", JSON.stringify(entry(1))]);
    expect((await store.getMcpLog()).map((e) => e.event)).toEqual(["tool_1"]);
  });

  it("files: the same, in .data/site.mcplog.json", async () => {
    const store = await loadStore();
    expect(await store.getMcpLog()).toEqual([]);
    for (const n of [1, 2, 3]) await store.addMcpLog(entry(n), 2);
    const p = path.join(process.cwd(), ".data", "site.mcplog.json");
    expect(JSON.parse(fsFiles.get(p)).map((e) => e.event)).toEqual(["tool_3", "tool_2"]);
    await store.deleteData("u10");
    expect(fsFiles.has(p)).toBe(true);
  });
});

describe("store — the session plan library", () => {
  const plan = { format: "footballmgr-session-plan", version: 1, title: "Cycle 1 · Week 1" };
  const page = { type: "image/jpeg", w: 1600, h: 900, data: "/9j/AAAA" };
  const planFile = (id) => path.join(process.cwd(), ".data", `club.plan.${id}.json`);
  const pageFile = (id, n) => path.join(process.cwd(), ".data", `club.plan.${id}.page.${n}.json`);

  it("redis: the list, a plan and each page have a key of their own", async () => {
    useRedis();
    const s = await loadStore();
    expect(await s.getPlanIndex()).toEqual([]);
    expect(await s.getPlanDoc("p1")).toBeNull();
    expect(await s.getPlanPage("p1", 1)).toBeNull();
    await s.setPlanIndex([{ id: "p1" }]);
    await s.setPlanDoc("p1", plan);
    await s.setPlanPage("p1", 1, page);
    await s.setPlanPage("p1", 2, { ...page, data: "/9j/BBBB" });
    expect(redisStore.get("club:plans")).toEqual([{ id: "p1" }]);
    expect(redisStore.get("club:plan:p1")).toEqual(plan);
    expect(redisStore.get("club:plan:p1:page:2").data).toBe("/9j/BBBB");
    expect(await s.getPlanIndex()).toEqual([{ id: "p1" }]);
    expect(await s.getPlanDoc("p1")).toEqual(plan);
    expect(await s.getPlanPage("p1", 1)).toEqual(page);
    await s.deletePlanDoc("p1", 2);
    expect([...redisStore.keys()]).toEqual(["club:plans"]);
  });

  it("file backend: the same three, as files under .data", async () => {
    const s = await loadStore();
    expect(await s.getPlanIndex()).toEqual([]);
    await s.setPlanIndex([{ id: "p1" }]);
    await s.setPlanDoc("p1", plan);
    await s.setPlanPage("p1", 1, page);
    expect(fsFiles.has(path.join(process.cwd(), ".data", "club.plans.json"))).toBe(true);
    expect(fsFiles.has(planFile("p1"))).toBe(true);
    expect(fsFiles.has(pageFile("p1", 1))).toBe(true);
    expect(await s.getPlanIndex()).toEqual([{ id: "p1" }]);
    expect(await s.getPlanDoc("p1")).toEqual(plan);
    expect(await s.getPlanPage("p1", 1)).toEqual(page);
    // Deleting takes the plan and its pages, and copes with a page that never arrived.
    await s.deletePlanDoc("p1", 3);
    expect(fsFiles.has(planFile("p1"))).toBe(false);
    expect(fsFiles.has(pageFile("p1", 1))).toBe(false);
    expect(await s.getPlanDoc("p1")).toBeNull();
  });
});
