// A coach for the dashboard's tests. The dashboard takes its role from
// /api/me, asked once as the page loads, so a test can't become a coach
// afterwards: withCoach() is given the test's fetch stub and answers /api/me
// itself, as a signed-in coach, as soon as the test calls signInAsCoach()
// (or as anyone else, with signInAs).
// Until then the question stays open, and the page shows what it shows to
// anyone whose role isn't known yet: nothing coach-shaped.
//
// A stub that answers /api/me itself (with someone signed in, with an answer
// that never comes, or with a request that fails) keeps its own answer, whatever the test does to the stub afterwards
// (mockImplementation, mockResolvedValue and their Once forms are all held to
// this). Every call is still recorded on the stub.
export const COACH = {
  mode: "account", email: "coach@example.com", admin: false, clubAdmin: false, teamSlug: "default", teamName: "Test FC",
  role: "coach", playerIds: [], playerNames: [],
  hats: [{ role: "coach", playerIds: [], playerNames: [] }],
  teams: [{ teamSlug: "default", teamName: "Test FC", hats: [{ role: "coach", playerIds: [], playerNames: [] }], mine: true }],
  canSwitch: false, memberships: []
};

let gate = null;
const newGate = () => { let open; const asked = new Promise((r) => { open = r; }); return { asked, open }; };
const isMe = (url) => String(url).split("?")[0].endsWith("/api/me");
const answer = (me) => ({ ok: true, status: 200, json: async () => me });
// Is this the stub's own answer to /api/me: someone signed in?
const signedIn = async (r) => { try { return !!r && r.ok && (await r.json())?.mode === "account"; } catch { return false; } };

export function withCoach(stub) {
  gate = newGate();
  const mine = gate;
  const later = () => mine.asked.then(answer);
  const held = (impl) => function (url, ...rest) {
    const out = impl ? impl.call(this, url, ...rest) : undefined;
    if (!isMe(url)) return out;
    // A request that fails stays failed: the page then has nobody signed in.
    return Promise.resolve(out).then(async (r) => ((await signedIn(r)) ? r : later()));
  };
  const set = stub.mockImplementation.bind(stub), once = stub.mockImplementationOnce.bind(stub);
  const current = stub.getMockImplementation();
  stub.mockImplementation = (impl) => { set(held(impl)); return stub; };
  stub.mockImplementationOnce = (impl) => { once(held(impl)); return stub; };
  stub.mockResolvedValue = (v) => stub.mockImplementation(() => Promise.resolve(v));
  stub.mockResolvedValueOnce = (v) => stub.mockImplementationOnce(() => Promise.resolve(v));
  stub.mockRejectedValue = (e) => stub.mockImplementation(() => Promise.reject(e));
  stub.mockRejectedValueOnce = (e) => stub.mockImplementationOnce(() => Promise.reject(e));
  stub.mockReturnValue = (v) => stub.mockImplementation(() => v);
  stub.mockReturnValueOnce = (v) => stub.mockImplementationOnce(() => v);
  set(held(current));
  return stub;
}

// From here on this test is signed in: as `me` (an /api/me answer), or as a coach.
export const signInAs = (me) => { gate?.open(me); };
export const signInAsCoach = () => signInAs(COACH);
// A parent of the players named: signInAs(parentOf(["p1"], ["Sam Smith"])).
export const parentOf = (playerIds, playerNames) => {
  const hat = { role: "parent", playerIds, playerNames };
  return { ...COACH, email: "parent@example.com", role: "parent", playerIds, playerNames, hats: [hat], teams: [{ ...COACH.teams[0], hats: [hat] }] };
};
