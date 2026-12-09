import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// A mobile signs in as the email beside it on a record, but only when
// everything that email can reach is on a row naming the same mobile
// (lib/mobileSignIn.js). The store is a stand-in; the directory and the teams
// are real, driven by TEAMS. Every name, number and address is made up.
const store = vi.hoisted(() => ({
  getData: vi.fn(), getClubAccess: vi.fn(), getStoredTeams: vi.fn(),
  mcpPut: vi.fn(), mcpGet: vi.fn(), mcpTake: vi.fn(), mcpDrop: vi.fn(), countHit: vi.fn()
}));
vi.mock("@/lib/store", () => store);

const KEYS = ["TEAMS", "ADMIN_EMAILS", "CLUB_ADMIN_EMAILS", "AUTH_SECRET"];
const MUM = "0412 345 678";
let saved, docs, access, kept, counts;
beforeEach(() => {
  saved = {};
  for (const k of KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
  process.env.AUTH_SECRET = "test-secret";
  process.env.ADMIN_EMAILS = "owner@club.com";
  process.env.TEAMS = JSON.stringify([{ slug: "a", name: "Team A", coachEmails: ["coach@a.com"] }, { slug: "b", name: "Team B" }]);
  docs = {
    a: { team: { staff: [{ role: "Manager", name: "Kim", mobile: "0400 111 222", email: "kim@a.com" }] },
      players: [{ id: "p1", name: "Ava", guardians: [{ name: "Mum", mobile: MUM, email: "Mum@A.com" }, { name: "Dad", mobile: "", email: "dad@a.com" }] }] },
    b: { players: [{ id: "p2", name: "Ben", parentName: "Jo", parentContact: "+61 499 000 111", parentEmails: ["jo@b.com"] }] }
  };
  access = {};
  kept = new Map(); counts = new Map();
  // As the app saves a record: parentEmails kept in step with its guardians.
  const inStep = (doc) => doc && { ...doc, players: (doc.players || []).map((p) => (Array.isArray(p.guardians)
    ? { ...p, parentEmails: [...new Set(p.guardians.map((g) => String(g.email || "").trim().toLowerCase()).filter(Boolean))] } : p)) };
  store.getData.mockImplementation(async (slug) => inStep(docs[slug]) ?? null);
  store.getClubAccess.mockImplementation(async () => access);
  store.getStoredTeams.mockResolvedValue([]);
  store.mcpPut.mockImplementation(async (kind, id, v) => { kept.set(kind + id, v); return v; });
  store.mcpGet.mockImplementation(async (kind, id) => kept.get(kind + id) ?? null);
  store.mcpTake.mockImplementation(async (kind, id) => { const v = kept.get(kind + id) ?? null; kept.delete(kind + id); return v; });
  store.mcpDrop.mockImplementation(async (kind, id) => { kept.delete(kind + id); });
  store.countHit.mockImplementation(async (key) => { counts.set(key, (counts.get(key) || 0) + 1); return counts.get(key); });
});
afterEach(() => {
  for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
});
async function load() {
  vi.resetModules();
  return import("@/lib/mobileSignIn");
}

describe("emailForMobile", () => {
  it("is the email beside the mobile: a guardian's, a staff row's, an older record's one parent", async () => {
    const { emailForMobile } = await load();
    expect(await emailForMobile(MUM)).toBe("mum@a.com");
    expect(await emailForMobile("+61412345678")).toBe("mum@a.com");
    expect(await emailForMobile("0400111222")).toBe("kim@a.com");
    expect(await emailForMobile("0499 000 111")).toBe("jo@b.com");
  });

  it("is nobody for a number on no record, beside no email, or that isn't a mobile", async () => {
    docs.a.players[0].guardians.push({ name: "Nan", mobile: "0433 333 333", email: "" });
    const { emailForMobile } = await load();
    expect(await emailForMobile("0455 555 555")).toBe(null);
    expect(await emailForMobile("0433 333 333")).toBe(null);
    expect(await emailForMobile("mum@a.com")).toBe(null);
    expect(await emailForMobile("")).toBe(null);
  });

  it("is nobody when the mobile is beside two different emails", async () => {
    docs.b.players[0].guardians = [{ name: "Mum", mobile: MUM, email: "other@b.com" }];
    const { emailForMobile } = await load();
    expect(await emailForMobile(MUM)).toBe(null);
  });

  // A coach writes these rows. Their own mobile beside someone else's email
  // must not make them that person.
  it("is nobody when the email is a super admin's, a club admin's, or has a role given at /admin", async () => {
    docs.a.players[0].guardians = [{ name: "Me", mobile: MUM, email: "owner@club.com" }];
    expect(await (await load()).emailForMobile(MUM)).toBe(null);

    docs.a.players[0].guardians = [{ name: "Me", mobile: MUM, email: "sec@club.com" }];
    access = { clubAdmins: ["sec@club.com"] };
    expect(await (await load()).emailForMobile(MUM)).toBe(null);

    docs.a.players[0].guardians = [{ name: "Me", mobile: MUM, email: "mum@a.com" }];
    access = { overrides: { "mum@a.com": { b: "coach" } } };
    expect(await (await load()).emailForMobile(MUM)).toBe(null);
  });

  it("is nobody when the email reaches a team, or a child, that the mobile isn't on", async () => {
    // Team A's coach puts their own mobile beside Team B's parent.
    docs.a.players[0].guardians = [{ name: "Me", mobile: MUM, email: "jo@b.com" }];
    expect(await (await load()).emailForMobile(MUM)).toBe(null);
    // A second child whose record has the email but not the mobile.
    docs.a.players = [
      { id: "p1", name: "Ava", guardians: [{ name: "Mum", mobile: MUM, email: "mum@a.com" }] },
      { id: "p3", name: "Eli", guardians: [{ name: "Mum", mobile: "", email: "mum@a.com" }] }
    ];
    expect(await (await load()).emailForMobile(MUM)).toBe(null);
    docs.a.players[1].guardians[0].mobile = "+61 412 345 678";
    expect(await (await load()).emailForMobile(MUM)).toBe("mum@a.com");
  });

  it("is nobody for a coach named only in the team's settings, or a player's own email", async () => {
    docs.a.players[0].guardians = [{ name: "Coach", mobile: MUM, email: "coach@a.com" }];
    expect(await (await load()).emailForMobile(MUM)).toBe(null);
    docs.a.players[0] = { id: "p1", name: "Ava", email: "ava@a.com", guardians: [{ name: "Ava", mobile: MUM, email: "ava@a.com" }] };
    expect(await (await load()).emailForMobile(MUM)).toBe(null);
  });

  it("is a coach who is also a parent, when both rows carry the mobile", async () => {
    docs.a.team.staff.push({ role: "Assistant coach", name: "Mum", mobile: MUM, email: "mum@a.com" });
    expect(await (await load()).emailForMobile(MUM)).toBe("mum@a.com");
    docs.a.team.staff[1].mobile = "";
    expect(await (await load()).emailForMobile(MUM)).toBe(null);
  });
});

describe("mobileAnswer", () => {
  it("says why a mobile can't sign in, for the super admin", async () => {
    docs.a.players.push({ id: "p3", name: "Eli", guardians: [{ name: "Mum", mobile: "", email: "mum@a.com" }] });
    docs.b.players[0].guardians = [{ name: "Boss", mobile: "0477 000 000", email: "owner@club.com" }];
    const { mobileAnswer } = await load();
    expect(await mobileAnswer("0400111222")).toEqual({ email: "kim@a.com" });
    expect((await mobileAnswer("nope")).why).toBe("That isn't a mobile number.");
    expect((await mobileAnswer("0455 555 555")).why).toContain("isn't beside an email on any record");
    expect((await mobileAnswer("0477 000 000")).why).toBe("This mobile is beside owner@club.com, a super admin, and a super admin can't sign in with a mobile. Sign in with the email.");
    expect((await mobileAnswer(MUM)).why).toBe("This mobile is beside mum@a.com, which is also parent of Eli in Team A (the mobile isn't on that record beside this email). Everything the email reaches must name this mobile. Sign in with the email.");
  });
});

describe("mobileStillBacks", () => {
  it("says whether the mobile still signs in as the email, kept for half a minute", async () => {
    const { mobileStillBacks, forgetMobileChecks } = await load();
    forgetMobileChecks();
    const t = Date.now();
    expect(await mobileStillBacks("+61412345678", "Mum@a.com", t)).toBe(true);
    expect(await mobileStillBacks("+61412345678", "dad@a.com", t)).toBe(false);
    docs.a.players[0].guardians[0].mobile = "";
    expect(await mobileStillBacks("+61412345678", "mum@a.com", t + 29000)).toBe(true);
    expect(await mobileStillBacks("+61412345678", "mum@a.com", t + 31000)).toBe(false);
  });

  it("is no when the records can't be read", async () => {
    const { mobileStillBacks, forgetMobileChecks } = await load();
    forgetMobileChecks();
    store.getData.mockRejectedValue(new Error("down"));
    expect(await mobileStillBacks("+61412345678", "mum@a.com")).toBe(false);
  });
});

describe("the codes", () => {
  it("are six digits, kept only as a hash, and right once", async () => {
    const { newCode, checkCode } = await load();
    const code = await newCode("+61412345678");
    expect(code).toMatch(/^\d{6}$/);
    expect(JSON.stringify([...kept.entries()])).not.toContain(code);
    expect(JSON.stringify([...kept.keys()])).not.toContain("61412345678");
    expect(await checkCode("+61499000111", code)).toBe(false);
    expect(await checkCode("+61412345678", code)).toBe(true);
    expect(await checkCode("+61412345678", code)).toBe(false);
  });

  it("end after five wrong tries, even for the right code", async () => {
    const { newCode, checkCode } = await load();
    const code = await newCode("+61412345678");
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect(await checkCode("+61412345678", wrong)).toBe(false);
    expect(await checkCode("+61412345678", code)).toBe(false);
    // A new code starts its own count.
    const next = await newCode("+61412345678");
    expect(await checkCode("+61412345678", next)).toBe(true);
  });

  it("take nothing that isn't six digits, or when no code was sent", async () => {
    const { newCode, checkCode } = await load();
    expect(await checkCode("+61412345678", "123456")).toBe(false);
    await newCode("+61412345678");
    for (const typed of ["", "12345", "1234567", "abcdef", null]) expect(await checkCode("+61412345678", typed)).toBe(false);
    expect(counts.size).toBe(0);
  });
});
