// @vitest-environment jsdom
import { pageFor } from "./helpers/wizardPages";
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@testing-library/react";
import TeamWizard, {
  DRIBL_IN_SEASON, MOVED_TO_COMPETITION, DRIBL_KEPT, HAND_CONNECTED, SCORES_UNREAD, LINK_BEING_READ, DRIBL_BY_HAND,
  arrived, scoresFrom, SCORES_BY_HAND, driblFound, majestriFound, driblCheck, LINK_UNREAD, LEAGUE_SCORES, TWO_TEAMS_UNREAD, TWO_TEAMS_NO_DRAW, TWO_TEAMS_NO_LINK, DRIBL_NOT_REREAD
} from "@/components/TeamWizard";
import { SQUADI_NEEDS_TEAM, DRIBL_NEEDS_COMPETITION, feedProvider as feedProviderOf } from "@/lib/feedLinks";
import { NO_MATCH_CENTRE, readDriblLink } from "@/lib/driblLink";
import { UNREACHABLE } from "@/lib/dribl";
import { COMP as MJ_COMP, TEAM_PAGE as MJ_TEAM_PAGE } from "./helpers/majestriPage";
import { politeness } from "@/lib/dribl";

// The real Dribl link reader, watched: what the wizard asks it for (whether
// Dribl's club list is read too is the super admin's alone).
vi.mock("@/lib/driblLink", async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, readDriblLink: vi.fn(real.readDriblLink) };
});

// "Today" is pinned for the whole file, before any date below is worked out:
// 17 June 2026. The made-up games are dated 7 June 2031, and
// a game counts as played once its date has passed, so on the real clock these
// tests would start failing on 8 June 2031. Only Date is pinned: waitFor, the save delays and every timer
// still run in real time.
vi.hoisted(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 5, 17, 12, 0, 0)); });
afterAll(() => { vi.useRealTimers(); });

// The Fixtures step of the team setup: a draw is set up from its website
// link when that link is the team's fixtures page. A Squadi link is looked up
// through /api/feed-link and fills in the three ids. A Dribl link is turned
// into the competition's fixtures request by the browser itself, which asks
// Dribl which match centre it is and reads the draw once. A Majestri link is
// read by the server too, which lists the competition's teams to choose ours
// from. What was found is read back under the field, and the link is kept as
// the draw's website link. The main league's draw is read from Squadi: a
// Dribl or Majestri link pasted there is moved to a competition of its own.
// The link readers are real; /api/teams, /api/feed-link and Dribl are stood
// in for. Every key, id and name is made up.
//
// Most tests here are the super admin's (scope "super"), who also sees the
// IDs and requests entered by hand and Dribl's workings; a club admin, the
// wizard's default, gets what they can act on (the last describes).

const KEY = "11111111-2222-4333-8444-555555555555";
const SQ = `https://registration.squadi.com/liveScoreSeasonFixture?organisationKey=aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee&yearId=8&competitionUniqueKey=${KEY}&divisionId=20001&teamId=300001`;
const DR = "https://winterleague.dribl.com/fixtures?date_range=all&season=AbCdEf1234&competition=1pQrStUv90&league=ZyXwVu5678&club=MnOpQr2468&timezone=Australia%2FBrisbane";
const REQUEST = "https://mc-api.dribl.com/api/fixtures?date_range=all&season=AbCdEf1234&competition=1pQrStUv90&league=ZyXwVu5678&club=MnOpQr2468&tenant=Tn12345678&timezone=Australia%2FBrisbane";
const LOOKUP = "https://mc-api.dribl.com/api/tenants?mc_link=winterleague.dribl.com&slug=winterleague";
// Dribl's club list for the match centre, asked for alongside the draw (for the club logo library): the super admin's only.
const CLUBS = "https://mc-api.dribl.com/api/list/clubs?tenant=Tn12345678";
const OTHER_SITE = "https://www.example.org/winter-cup/draw";
const FOUND = {
  ok: true, provider: "squadi", link: SQ, squadi: { competitionId: "777", divisionId: "20001", teamId: 300001 },
  found: { competition: "Metro | Winter League", division: "Under 8 Blues K1", team: "Riverside FC U8 Blues", games: 14 }
};
const READ_BACK = "Riverside FC U8 Blues · Under 8 Blues K1 · Metro | Winter League. 14 games found. They sync by themselves.";
// The main league's scores are the coaches' to enter, so its read-back says so.
const LEAGUE_READ_BACK = "Riverside FC U8 Blues · Under 8 Blues K1 · Metro | Winter League. 14 games found. They sync by themselves, and the coaches enter the scores.";
const SAVED = {
  slug: "u8-blues", name: "Riverside FC U8 Blues", ageGroup: "U8", password: "blue-kanga-42", calendarKey: "abc123", coachEmails: [], source: "stored",
  squadi: { competitionId: "777", divisionId: "20001", teamId: 300001, link: SQ },
  competitions: [{ id: "cdribl001", name: "Winter League", dribl: { url: REQUEST, team: "Riverside FC U8 Blues" }, link: DR }]
};

const game = (id, home, away, more = {}) => ({
  type: "fixtures", hash_id: id,
  attributes: { date: "2031-06-07T23:30:00.000000Z", round: "R1", full_round: "Round 1", home_team_name: home, away_team_name: away, ground_name: "Riverside Park", field_name: "Field 2", competition_name: "Winter League", league_name: "Under 8", bye_flag: false, ...more }
});
const US = "Riverside FC U8 Blues";
const ONE_TEAM = [game("g1", US, "Hilltop United U8"), game("g2", "Lakeside Rovers U8", US), game("g3", US, "Valley Wanderers U8")];
const TWO_TEAMS = [game("g1", "Riverside FC U8 Blues", "Hilltop United U8"), game("g2", "Riverside FC U8 Golds", "Lakeside Rovers U8"), game("g3", "Hilltop United U8", "Riverside FC U8 Golds"), game("g4", "Riverside FC U8 Blues", "Riverside FC U8 Golds")];
// What the read-back adds about logos when the made-up draw has none and its club list is empty (lib/dribl.js driblLogos): the super admin's only.
const NO_LOGOS = " Dribl gives no logos with these games (a game there has: date, round, full_round, home_team_name, away_team_name, ground_name, field_name, competition_name, league_name, bye_flag). Dribl's club list is empty.";
const FOUND_ON_DRIBL_PLAIN = "Riverside FC U8 Blues · Winter League · Under 8. 3 games found. They sync whenever a coach opens the team.";
const FOUND_ON_DRIBL = FOUND_ON_DRIBL_PLAIN + NO_LOGOS;
const WHICH_IS_OURS = "Winter League · Under 8. 4 games found, but the draw does not show which team is yours. Choose it in the team name box below.";

let teams;
let saves;      // bodies sent to /api/teams (POST or PATCH)
let lookups;    // links sent to /api/feed-link
let teamsSent;  // the team name sent with each of them, or null
let lookup;     // what /api/feed-link answers: { ok, status, json }, an Error, or a function of the link
let hold;       // a promise the first request of a read waits on before answering
let dribl;      // what Dribl answers: { centre, draw }, each { status, json } or an Error
let asked;      // every request this browser made of Dribl: { url, opts }
beforeEach(() => {
  teams = [SAVED];
  saves = []; lookups = []; teamsSent = []; asked = []; hold = null;
  lookup = { ok: true, status: 200, json: FOUND };
  dribl = { centre: { status: 200, json: { data: { type: "tenants", id: "Tn12345678", attributes: { slug: "winterleague", mc_link: "winterleague.dribl.com" } } } }, draw: { status: 200, json: { data: ONE_TEAM } }, clubs: { status: 200, json: { data: [] } } };
  vi.mocked(readDriblLink).mockClear();
  global.fetch = vi.fn(async (url, opts = {}) => {
    const u = String(url), method = opts.method || "GET";
    if (u.startsWith("https://mc-api.dribl.com/")) {
      asked.push({ url: u, opts });
      const isLookup = u.startsWith("https://mc-api.dribl.com/api/tenants");
      if (isLookup && hold) await hold;
      const answer = isLookup ? dribl.centre : u.startsWith("https://mc-api.dribl.com/api/list/clubs") ? dribl.clubs : dribl.draw;
      if (answer instanceof Error) throw answer;
      return { ok: answer.status >= 200 && answer.status < 300, status: answer.status, json: async () => answer.json };
    }
    if (u.includes("/api/feed-link")) {
      const { link, team } = JSON.parse(opts.body);
      lookups.push(link); teamsSent.push(team ?? null);
      if (hold) await hold;
      const answer = typeof lookup === "function" ? lookup(link, team) : lookup;
      if (answer instanceof Error) throw answer;
      return { ok: answer.ok, status: answer.status, json: async () => answer.json };
    }
    if (!u.includes("/api/teams")) throw new Error("unexpected fetch " + url);
    if (method === "GET") return { ok: true, json: async () => ({ teams: JSON.parse(JSON.stringify(teams)) }) };
    const body = JSON.parse(opts.body);
    saves.push({ method, body });
    return { ok: true, json: async () => ({ ok: true, team: { slug: "new-team", name: body.name, password: body.password, source: "stored", coachEmails: [] } }) };
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
// Dribl asked again after a wait (lib/dribl.js): instant here.
const realWait = politeness.wait;
beforeEach(() => { politeness.wait = async () => {}; });
afterEach(() => { politeness.wait = realWait; });

// Who is setting up: the super admin, or a club admin. A club admin is the
// wizard's default, so they get it rendered with no scope at all.
const SUPER = "super", CLUB = "club";
const wizard = (who) => (who === CLUB ? <TeamWizard /> : <TeamWizard scope={who} />);

// A step of the form, by its title: only the one showing is found (the others
// are there, but hidden).
const shownStep = (title) => {
  const s = [...document.querySelectorAll("section.adm-step")].find((el) => el.querySelector("h4")?.textContent === title);
  if (!s) throw new Error(`There is no ${title} step.`);
  if (s.hidden) throw new Error(`The ${title} step is not the one showing.`);
  return s;
};
const step = () => within(shownStep("Fixtures"));
// A box used here must be showing: not in another step, nor in a fold left shut.
const shown = (el) => { if (el?.closest("[hidden]")) throw new Error(`"${el.getAttribute("aria-label")}" is not showing.`); return el; };
const field = (label) => shown(step().getByLabelText(label));
// Moving between steps as the admin does, by the step list ("3. Fixtures").
const goTo = (title) => fireEvent.click(screen.getByRole("button", { name: new RegExp(`^\\d+\\. ${pageFor(title)}$`) }));
// Opening a fold of the Fixtures step by its button, unless it is open already.
const openFold = (name) => {
  const b = [...shownStep("Fixtures").querySelectorAll("button[aria-expanded]")].find((el) => el.getAttribute("aria-label") === name);
  if (!b) throw new Error(`There is no "${name}" here.`);
  if (shown(b).getAttribute("aria-expanded") !== "true") fireEvent.click(b);
};
const MAIN_BY_HAND = "Enter by hand: the main league's draw";
const byHand = (who) => openFold(who === "Squadi" || who === "Second Squadi" ? MAIN_BY_HAND : `Enter by hand: the draw of ${who}`);
const moreFor = (who) => openFold(`More options for ${who}`);
const link = (who) => field(`${who} website link`);
const startCreate = async (who = SUPER) => {
  render(wizard(who));
  await screen.findByText("Riverside FC U8 Blues");
  fireEvent.click(screen.getByRole("button", { name: "Add a team" }));
  fireEvent.change(screen.getByLabelText("Team name"), { target: { value: "Riverside FC U9 Reds" } });
  goTo("Fixtures");
};
const startEdit = async (who = SUPER) => {
  render(wizard(who));
  fireEvent.click(await screen.findByRole("button", { name: "Edit Riverside FC U8 Blues" }));
  goTo("Fixtures");
};
// Pasting returns false when the field took the paste over to read it.
const paste = (who, text) => fireEvent.paste(link(who), { clipboardData: { getData: () => text } });
// The whole text arriving in one change, as when a phone's keyboard puts a copied link in without a paste.
const type = (who, text) => fireEvent.change(link(who), { target: { value: text } });
// Typed out, a few characters at a time.
// The field is found once: finding it again for every few characters was most of these tests' time.
const typeOut = (who, text) => { const el = link(who); for (let n = Math.min(3, text.length); ; n = Math.min(n + 3, text.length)) { fireEvent.change(el, { target: { value: text.slice(0, n) } }); if (n === text.length) break; } };
// The three Squadi ids, entered by hand: the super admin's, in the row's "Enter by hand" fold.
const ids = (who) => { byHand(who); return ["competition ID", "division ID", "team ID"].map((k) => field(`${who} ${k}`).value); };
const setId = (who, k, value) => { byHand(who); fireEvent.change(field(`${who} ${k}`), { target: { value } }); };
const readButton = (who) => step().queryByRole("button", { name: `Read link for ${who}` });
// The note sits under the field's own line, inside the field.
const noteUnder = (who) => link(who).parentElement.nextElementSibling;
const noteOf = (who) => { const n = noteUnder(who); return n ? [n.textContent, n.className, n.getAttribute("role")] : null; };
// A Dribl fixtures request, entered by hand: the super admin's too.
const request = (who) => { byHand(who); return field(`${who} Dribl fixtures request`); };
const teamBox = (who) => step().queryByLabelText(`${who} team name on Dribl`);
const offered = (who) => { const id = teamBox(who).getAttribute("list"); return id ? [...document.getElementById(id).querySelectorAll("option")].map((o) => o.value) : null; };
const addCompetition = (name) => {
  fireEvent.click(step().getByRole("button", { name: "Add a competition" }));
  const n = step().getAllByLabelText(/^Competition \d+ name$/).length;
  if (name) fireEvent.change(field(`Competition ${n} name`), { target: { value: name } });
};
// A new team is created from the last step, Check and create. A competition
// added here starts with no match format of its own (its games are planned in
// the team's), so none is sent: the toEqual checks below would catch one.
const create = async () => {
  goTo("Check and create");
  fireEvent.click(screen.getByRole("button", { name: "Create team" }));
  await waitFor(() => expect(saves).toHaveLength(1));
  return saves[0].body;
};
const saveEdit = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(saves).toHaveLength(1));
  return saves[0].body;
};

describe("the main league's link", () => {
  it("pasting the team's Squadi fixtures link looks it up, fills in the three ids and reads back what it found; the link is saved with them", async () => {
    await startCreate();
    expect(link("Squadi").getAttribute("placeholder")).toBe("Paste the draw's page link (https://…)");
    expect(paste("Squadi", `  ${SQ}\n`)).toBe(false);
    await waitFor(() => expect(ids("Squadi")).toEqual(["777", "20001", "300001"]));
    expect(lookups).toEqual([SQ]); // the link as read, without the stray space
    expect(link("Squadi").value).toBe(SQ);
    expect(noteOf("Squadi")).toEqual([LEAGUE_READ_BACK, "adm-msg ok", "status"]);
    expect(asked).toEqual([]); // Dribl is asked nothing about a Squadi link
    expect(readDriblLink).not.toHaveBeenCalled();
    expect((await create()).squadi).toEqual({ competitionId: "777", divisionId: "20001", teamId: "300001", link: SQ });
  });

  it("Read link appears once what is typed is a page on Squadi or Dribl; pressing it, or Enter, reads it, once at a time", async () => {
    await startCreate();
    expect(readButton("Squadi")).toBeNull();
    typeOut("Squadi", SQ.slice(0, 20));
    expect(readButton("Squadi")).toBeNull();
    typeOut("Squadi", SQ);
    expect(link("Squadi").value).toBe(SQ);
    expect(lookups).toEqual([]); // typing alone asks nothing
    expect(readButton("Squadi").textContent).toBe("Read link");
    // It sits after the Open link, at the end of the field's line.
    expect(readButton("Squadi").previousElementSibling.getAttribute("aria-label")).toBe("Open the Squadi website link in a new tab");
    let release;
    hold = new Promise((r) => { release = r; });
    fireEvent.click(readButton("Squadi"));
    await waitFor(() => expect(readButton("Squadi").textContent).toBe("Reading…"));
    expect(readButton("Squadi").disabled).toBe(true);
    fireEvent.keyDown(link("Squadi"), { key: "Enter" }); // not asked twice while one is on its way
    release();
    await waitFor(() => expect(ids("Squadi")).toEqual(["777", "20001", "300001"]));
    expect(readButton("Squadi").textContent).toBe("Read link");
    expect(lookups).toEqual([SQ]);
    hold = null;
    fireEvent.keyDown(link("Squadi"), { key: "Enter" });
    await waitFor(() => expect(lookups).toEqual([SQ, SQ]));
    fireEvent.keyDown(link("Squadi"), { key: "a" });
    expect(lookups).toHaveLength(2);
  });

  it("a link put in whole is read even when the browser never said it was pasted; the same link typed out is not", async () => {
    await startCreate();
    type("Squadi", `${SQ} `); // one change holding the whole link, as a phone keyboard's clipboard does it
    await waitFor(() => expect(ids("Squadi")).toEqual(["777", "20001", "300001"]));
    expect(lookups).toEqual([SQ]);
    expect(link("Squadi").value).toBe(SQ);
    expect(noteUnder("Squadi").textContent).toBe(LEAGUE_READ_BACK);
    // Replacing it whole with another link reads the new one too.
    const SQ2 = SQ.replace("divisionId=20001", "divisionId=20444").replace("teamId=300001", "teamId=399999");
    lookup = { ok: true, status: 200, json: { ...FOUND, link: SQ2, squadi: { competitionId: "777", divisionId: "20444", teamId: 399999 } } };
    type("Squadi", SQ2);
    await waitFor(() => expect(ids("Squadi")).toEqual(["777", "20444", "399999"]));
    expect(lookups).toEqual([SQ, SQ2]);
    // Cutting most of it away is not a link arriving, and neither is a letter typed.
    type("Squadi", SQ2.slice(0, 40));
    type("Squadi", SQ2.slice(0, 41));
    expect(lookups).toHaveLength(2);
  });

  it("a link to any other site is simply the website link it always was: nothing to read, nothing asked, saved as typed", async () => {
    await startCreate();
    expect(paste("Squadi", OTHER_SITE)).toBe(true); // an ordinary paste, left to the browser
    type("Squadi", OTHER_SITE);
    expect(readButton("Squadi")).toBeNull();
    fireEvent.keyDown(link("Squadi"), { key: "Enter" });
    expect(noteUnder("Squadi")).toBeNull();
    expect(step().getByRole("link", { name: "Open the Squadi website link in a new tab" }).getAttribute("href")).toBe(OTHER_SITE);
    expect((await create()).squadi).toEqual({ competitionId: "", divisionId: "", teamId: "", link: OTHER_SITE });
    expect([lookups, asked]).toEqual([[], []]);
  });

  it("a Squadi page that does not name one team is said so, gently, and kept as the link it is", async () => {
    await startCreate();
    const wholeDivision = SQ.replace("&teamId=300001", "");
    paste("Squadi", wholeDivision);
    expect(noteOf("Squadi")).toEqual([SQUADI_NEEDS_TEAM, "adm-msg warn", "status"]);
    expect(ids("Squadi")).toEqual(["", "", ""]);
    expect(lookups).toEqual([]);
    expect(link("Squadi").value).toBe(wholeDivision);
    type("Squadi", wholeDivision + "&r=3");
    expect(noteUnder("Squadi")).toBeNull(); // typing puts the note away
    expect((await create()).squadi).toEqual({ competitionId: "", divisionId: "", teamId: "", link: wholeDivision + "&r=3" });
  });

  it("a Dribl link here is moved to a competition of its own and read there; the main league's row is left without it", async () => {
    await startCreate();
    expect(paste("Squadi", DR)).toBe(false);
    expect(noteOf("Squadi")).toEqual([MOVED_TO_COMPETITION("Dribl"), "adm-msg ok", "status"]);
    expect(MOVED_TO_COMPETITION("Dribl")).toBe("That's a draw on Dribl, so it has been added under Other competitions. The main league's draw is read from Squadi.");
    expect(link("Squadi").value).toBe("");
    expect(readButton("Squadi")).toBeNull();
    // The new competition takes the draw's own name, and its fixtures request is filled in from the link.
    await waitFor(() => expect(noteOf("Winter League")).toEqual([FOUND_ON_DRIBL, "adm-msg ok", "status"]));
    expect(step().getAllByLabelText(/^Competition \d+ name$/).map((el) => el.value)).toEqual(["Winter League"]);
    expect(link("Winter League").value).toBe(DR);
    expect(request("Winter League").value).toBe(REQUEST);
    expect(asked.map((a) => a.url)).toEqual([LOOKUP, REQUEST, CLUBS]);
    expect(lookups).toEqual([]);
    expect(readDriblLink).toHaveBeenCalledTimes(1);
    expect(readDriblLink).toHaveBeenCalledWith(DR, { team: "", withClubs: true });
    expect(ids("Squadi")).toEqual(["", "", ""]);
    // Typing in the main league's row puts its note away.
    type("Squadi", "h");
    expect(noteUnder("Squadi")).toBeNull();
    type("Squadi", "");
    const body = await create();
    expect(body).not.toHaveProperty("squadi");
    expect(body.competitions).toEqual([{ name: "Winter League", dribl: { url: REQUEST, team: "" }, scores: true, link: DR }]);
  });

  it("with eight competitions already, a Dribl or Majestri link here is turned away with a warning, the main league is left as it was, and nobody is asked anything", async () => {
    await startCreate();
    for (let n = 0; n < 8; n++) fireEvent.click(step().getByRole("button", { name: "Add a competition" }));
    expect(step().queryByRole("button", { name: "Add a competition" })).toBeNull();
    paste("Squadi", DR);
    expect(noteOf("Squadi")).toEqual([DRIBL_IN_SEASON, "adm-msg warn", "status"]);
    expect(DRIBL_IN_SEASON).toBe("The main league's games come from Squadi. A draw on Dribl or Majestri goes in a competition of its own, and all 8 are in use: remove one below, or paste the link into one of them.");
    expect(link("Squadi").value).toBe("");
    paste("Squadi", MJ_COMP);
    expect(noteOf("Squadi")).toEqual([DRIBL_IN_SEASON, "adm-msg warn", "status"]);
    expect(link("Squadi").value).toBe("");
    expect(step().getAllByLabelText(/^Competition \d+ name$/).map((el) => [el.value, noteUnder(`Competition ${el.getAttribute("aria-label").match(/\d+/)[0]}`)]))
      .toEqual(Array.from({ length: 8 }, () => ["", null]));
    expect([lookups, asked]).toEqual([[], []]);
    expect(readDriblLink).not.toHaveBeenCalled();
    expect(ids("Squadi")).toEqual(["", "", ""]);
  });

  it("what Squadi could not tell us is shown as it was said, and the ids are left alone", async () => {
    await startCreate();
    setId("Squadi", "competition ID", "55");
    lookup = { ok: false, status: 400, json: { error: "Squadi did not recognise the competition in that link." } };
    paste("Squadi", SQ);
    await waitFor(() => expect(noteOf("Squadi")).toEqual(["Squadi did not recognise the competition in that link.", "adm-msg err", "alert"]));
    expect(ids("Squadi")).toEqual(["55", "", ""]);
    lookup = new Error("network down");
    fireEvent.click(readButton("Squadi"));
    await waitFor(() => expect(noteUnder("Squadi").textContent).toBe("network down"));
    lookup = { ok: true, status: 200, json: { ok: true } }; // an answer with no ids in it is not trusted
    fireEvent.click(readButton("Squadi"));
    await waitFor(() => expect(noteUnder("Squadi").textContent).toBe("Couldn't read that link. Try again."));
    expect(ids("Squadi")).toEqual(["55", "", ""]);
    expect(link("Squadi").value).toBe(SQ); // the link is still the link
  });

  it("says so when no games are out yet, or when the draw could not be read", async () => {
    await startCreate();
    lookup = { ok: true, status: 200, json: { ...FOUND, found: { ...FOUND.found, team: "", games: 0 } } };
    paste("Squadi", SQ);
    await waitFor(() => expect(noteUnder("Squadi")?.textContent).toBe(
      "Under 8 Blues K1 · Metro | Winter League. No games are published for this team yet. They sync by themselves once they are. If that is not right, check the link is your team's."));
    lookup = { ok: true, status: 200, json: { ...FOUND, found: { ...FOUND.found, team: "", games: null } } };
    fireEvent.click(readButton("Squadi"));
    await waitFor(() => expect(noteUnder("Squadi").textContent).toBe(
      "Under 8 Blues K1 · Metro | Winter League. The draw could not be read just now, but the link is good. Its games sync by themselves."));
    lookup = { ok: true, status: 200, json: { ...FOUND, found: { ...FOUND.found, games: 1 } } };
    fireEvent.click(readButton("Squadi"));
    await waitFor(() => expect(noteUnder("Squadi").textContent).toMatch(/\. 1 game found\. They sync by themselves, and the coaches enter the scores\.$/));
  });

  it("an id changed by hand puts the read-back away; the link stays the draw's link", async () => {
    await startCreate();
    paste("Squadi", SQ);
    await waitFor(() => expect(ids("Squadi")).toEqual(["777", "20001", "300001"]));
    setId("Squadi", "team ID", "300002");
    expect(noteUnder("Squadi")).toBeNull();
    expect((await create()).squadi).toEqual({ competitionId: "777", divisionId: "20001", teamId: "300002", link: SQ });
  });

  it("a save pressed while a link is still being read waits for it, rather than keeping the link and none of what it finds", async () => {
    await startCreate();
    let release;
    hold = new Promise((r) => { release = r; });
    paste("Squadi", SQ);
    await waitFor(() => expect(readButton("Squadi").textContent).toBe("Reading…"));
    goTo("Check and create");
    fireEvent.click(screen.getByRole("button", { name: "Create team" }));
    expect((await screen.findByRole("alert")).textContent).toBe(LINK_BEING_READ);
    expect(saves).toEqual([]);
    // The link is on another step: the error offers the way back to it.
    fireEvent.click(screen.getByRole("button", { name: "Go to Fixtures" }));
    expect(readButton("Squadi").textContent).toBe("Reading…");
    expect(screen.queryByRole("button", { name: "Go to Fixtures" })).toBeNull();
    release();
    await waitFor(() => expect(ids("Squadi")).toEqual(["777", "20001", "300001"]));
    expect((await create()).squadi).toEqual({ competitionId: "777", divisionId: "20001", teamId: "300001", link: SQ });
  });

  it("each of two teams has its own link", async () => {
    await startCreate();
    expect(step().queryByLabelText("Second Squadi website link")).toBeNull();
    moreFor("the main league");
    fireEvent.click(step().getByRole("button", { name: "Add a second team" }));
    const SQ2 = SQ.replace("divisionId=20001", "divisionId=20002").replace("teamId=300001", "teamId=300002");
    lookup = (asked) => ({ ok: true, status: 200, json: asked === SQ ? FOUND : { ...FOUND, link: SQ2, squadi: { competitionId: "777", divisionId: "20002", teamId: 300002 } } });
    paste("Squadi", SQ);
    paste("Second Squadi", SQ2);
    await waitFor(() => expect([ids("Squadi"), ids("Second Squadi")]).toEqual([["777", "20001", "300001"], ["777", "20002", "300002"]]));
    fireEvent.change(field("Squadi team label"), { target: { value: "Red" } });
    fireEvent.change(field("Second Squadi team label"), { target: { value: "White" } });
    expect((await create()).squadi).toEqual([
      { label: "Red", competitionId: "777", divisionId: "20001", teamId: "300001", link: SQ },
      { label: "White", competitionId: "777", divisionId: "20002", teamId: "300002", link: SQ2 }
    ]);
  });

  it("an answer that comes back after the link was changed is not written over the new one", async () => {
    await startCreate();
    let release;
    hold = new Promise((r) => { release = r; });
    paste("Squadi", SQ);
    await waitFor(() => expect(lookups).toEqual([SQ]));
    const another = SQ.replace("teamId=300001", "teamId=300009");
    type("Squadi", another); // changed while Squadi was answering
    expect(readButton("Squadi").textContent).toBe("Read link"); // not left reading for ever
    release();
    await new Promise((r) => setTimeout(r, 20));
    expect(ids("Squadi")).toEqual(["", "", ""]);
    expect(link("Squadi").value).toBe(another);
    expect(noteUnder("Squadi")).toBeNull();
  });
});

describe("a competition's link — on Squadi", () => {
  it("fills in its ids and, when it has no name yet, takes Squadi's name for the competition", async () => {
    await startCreate();
    addCompetition();
    paste("Competition 1", SQ);
    await waitFor(() => expect(field("Competition 1 name").value).toBe("Metro | Winter League"));
    expect(ids("Metro | Winter League")).toEqual(["777", "20001", "300001"]);
    expect(noteOf("Metro | Winter League")).toEqual([READ_BACK, "adm-msg ok", "status"]);
    expect((await create()).competitions).toEqual([{ name: "Metro | Winter League", squadi: { competitionId: "777", divisionId: "20001", teamId: "300001" }, scores: true, link: SQ }]);
  });

  it("keeps a name already typed, and an id changed by hand puts the read-back away", async () => {
    await startCreate();
    addCompetition("Winterfest");
    paste("Winterfest", SQ);
    await waitFor(() => expect(ids("Winterfest")).toEqual(["777", "20001", "300001"]));
    expect(field("Competition 1 name").value).toBe("Winterfest");
    expect(noteUnder("Winterfest").textContent).toBe(READ_BACK);
    setId("Winterfest", "division ID", "20009");
    expect(noteUnder("Winterfest")).toBeNull();
    expect((await create()).competitions).toEqual([{ name: "Winterfest", squadi: { competitionId: "777", divisionId: "20009", teamId: "300001" }, scores: true, link: SQ }]);
  });

  it("takes the place of a Dribl request on the row: a competition has one source", async () => {
    await startCreate();
    addCompetition("Winterfest");
    fireEvent.change(request("Winterfest"), { target: { value: REQUEST } });
    fireEvent.change(teamBox("Winterfest"), { target: { value: US } });
    paste("Winterfest", SQ);
    await waitFor(() => expect(ids("Winterfest")).toEqual(["777", "20001", "300001"]));
    expect(request("Winterfest").value).toBe("");
    expect(teamBox("Winterfest")).toBeNull();
    expect((await create()).competitions).toEqual([{ name: "Winterfest", squadi: { competitionId: "777", divisionId: "20001", teamId: "300001" }, scores: true, link: SQ }]);
  });
});

describe("a competition's link — on Dribl", () => {
  it("pasting the fixtures page link asks Dribl which match centre it is, fills in the fixtures request and reads back the draw", async () => {
    await startCreate();
    addCompetition();
    expect(paste("Competition 1", ` ${DR} `)).toBe(false);
    await waitFor(() => expect(request("Winter League").value).toBe(REQUEST));
    // A competition with no name yet takes the draw's own name for it.
    expect(field("Competition 1 name").value).toBe("Winter League");
    expect(link("Winter League").value).toBe(DR);
    expect(noteOf("Winter League")).toEqual([FOUND_ON_DRIBL, "adm-msg ok", "status"]);
    // The super admin's read asks for Dribl's club list too, for the club logo library.
    expect(readDriblLink).toHaveBeenCalledTimes(1);
    expect(readDriblLink).toHaveBeenCalledWith(DR, { team: "", withClubs: true });
    // Three plain requests (the match centre, the draw, its club list), all to Dribl's API and all without cookies; our own server is not asked to read it.
    expect(asked).toEqual([
      { url: LOOKUP, opts: { headers: { Accept: "application/json" }, credentials: "omit", cache: "no-store" } },
      { url: REQUEST, opts: { headers: { Accept: "application/json" }, credentials: "omit", cache: "no-store" } },
      { url: CLUBS, opts: { headers: { Accept: "application/json" }, credentials: "omit", cache: "no-store" } }
    ]);
    expect(lookups).toEqual([]);
    // The team's name is left for the sync to work out, as the draw shows it.
    expect(teamBox("Winter League").value).toBe("");
    expect((await create()).competitions).toEqual([{ name: "Winter League", dribl: { url: REQUEST, team: "" }, scores: true, link: DR }]);
  });

  it("typing the link and pressing Read link, or Enter, does the same, and says when it is reading", async () => {
    await startCreate();
    addCompetition("Cup");
    typeOut("Cup", DR);
    expect(asked).toEqual([]);
    let release;
    hold = new Promise((r) => { release = r; });
    fireEvent.click(readButton("Cup"));
    await waitFor(() => expect(readButton("Cup").textContent).toBe("Reading…"));
    fireEvent.keyDown(link("Cup"), { key: "Enter" });
    release();
    await waitFor(() => expect(request("Cup").value).toBe(REQUEST));
    expect(asked.map((a) => a.url)).toEqual([LOOKUP, REQUEST, CLUBS]);
    expect(field("Competition 1 name").value).toBe("Cup"); // a name already typed is kept
    hold = null;
    fireEvent.keyDown(link("Cup"), { key: "Enter" });
    await waitFor(() => expect(asked).toHaveLength(6));
  });

  it("when the draw has more than one of the club's teams, it asks which is ours and offers the names as Dribl spells them", async () => {
    dribl.draw = { status: 200, json: { data: TWO_TEAMS } };
    await startCreate();
    addCompetition("Cup");
    paste("Cup", DR);
    await waitFor(() => expect(noteOf("Cup")).toEqual([WHICH_IS_OURS, "adm-msg warn", "status"]));
    expect(request("Cup").value).toBe(REQUEST);
    expect(offered("Cup")).toEqual(["Riverside FC U8 Golds", "Hilltop United U8", "Riverside FC U8 Blues", "Lakeside Rovers U8"]);
    fireEvent.change(teamBox("Cup"), { target: { value: "Riverside FC U8 Golds" } });
    expect(noteUnder("Cup")).toBeNull(); // answered
    expect(offered("Cup")).toHaveLength(4); // still offered, should it need changing
    expect((await create()).competitions).toEqual([{ name: "Cup", dribl: { url: REQUEST, team: "Riverside FC U8 Golds" }, scores: true, link: DR }]);
  });

  it("reads the draw for the team name already in the row, and says so when that name is not in it", async () => {
    dribl.draw = { status: 200, json: { data: TWO_TEAMS } };
    await startCreate();
    addCompetition("Cup");
    fireEvent.change(request("Cup"), { target: { value: REQUEST } });
    fireEvent.change(teamBox("Cup"), { target: { value: "Golds" } });
    paste("Cup", DR);
    await waitFor(() => expect(noteOf("Cup")).toEqual(["Riverside FC U8 Golds · Winter League · Under 8. 3 games found. They sync whenever a coach opens the team." + NO_LOGOS, "adm-msg ok", "status"]));
    expect(readDriblLink).toHaveBeenLastCalledWith(DR, { team: "Golds", withClubs: true });
    expect(teamBox("Cup").value).toBe("Golds"); // what was typed is kept
    fireEvent.change(teamBox("Cup"), { target: { value: "Seaside FC" } });
    fireEvent.click(readButton("Cup"));
    await waitFor(() => expect(noteOf("Cup")).toEqual(['No team called "Seaside FC" is in this Dribl draw.', "adm-msg err", "alert"]));
    expect(readDriblLink).toHaveBeenLastCalledWith(DR, { team: "Seaside FC", withClubs: true });
    expect(request("Cup").value).toBe(REQUEST);
  });

  it("takes the place of Squadi ids on the row: a competition has one source", async () => {
    await startCreate();
    addCompetition("Cup");
    setId("Cup", "competition ID", "55"); // left over from an earlier try
    paste("Cup", DR);
    await waitFor(() => expect(request("Cup").value).toBe(REQUEST));
    expect(ids("Cup")).toEqual(["", "", ""]);
    expect((await create()).competitions).toEqual([{ name: "Cup", dribl: { url: REQUEST, team: "" }, scores: true, link: DR }]);
  });

  it("when Dribl cannot be asked, says so, keeps the link, and leaves the row's source as it was", async () => {
    dribl.centre = new TypeError("Failed to fetch");
    await startCreate();
    addCompetition("Cup");
    paste("Cup", DR);
    await waitFor(() => expect(noteOf("Cup")).toEqual([`${UNREACHABLE} ${DRIBL_BY_HAND}`, "adm-msg err", "alert"]));
    expect(request("Cup").value).toBe("");
    expect(link("Cup").value).toBe(DR);
    expect(asked.map((a) => a.url)).toEqual([LOOKUP]);
    expect((await create()).competitions).toEqual([{ name: "Cup", link: DR }]);
  });

  it("when Dribl does not name the match centre, says what it answered and how to carry on by hand", async () => {
    dribl.centre = { status: 200, json: { data: [] } };
    await startCreate();
    addCompetition("Cup");
    setId("Cup", "competition ID", "55");
    paste("Cup", DR);
    await waitFor(() => expect(noteUnder("Cup")?.textContent).toBe(`${NO_MATCH_CENTRE} Its answer has: data. ${DRIBL_BY_HAND}`));
    expect(asked.map((a) => a.url)).toEqual([LOOKUP, "https://mc-api.dribl.com/api/tenants?slug=winterleague"]);
    expect(ids("Cup")).toEqual(["55", "", ""]); // nothing was found, so nothing was replaced
    expect(request("Cup").value).toBe("");
  });

  it("fills the request in even when its draw could not be read, and says why", async () => {
    dribl.draw = { status: 503, json: {} };
    await startCreate();
    addCompetition("Cup");
    paste("Cup", DR);
    await waitFor(() => expect(noteOf("Cup")).toEqual(["The fixtures request is filled in, but Dribl did not give its draw: Dribl responded 503", "adm-msg err", "alert"]));
    expect(request("Cup").value).toBe(REQUEST);
    expect(offered("Cup")).toBeNull();
  });

  it("says when the draw is not published yet", async () => {
    dribl.draw = { status: 200, json: { data: [] } };
    await startCreate();
    addCompetition("Cup");
    paste("Cup", DR);
    await waitFor(() => expect(noteOf("Cup")).toEqual(["The fixtures request is filled in. Dribl lists no games in this draw yet. Once it does, they sync whenever a coach opens the team.", "adm-msg warn", "status"]));
    expect(request("Cup").value).toBe(REQUEST);
    expect(field("Competition 1 name").value).toBe("Cup");
  });

  it("a Dribl page that names no competition is said so, and Dribl is asked nothing", async () => {
    await startCreate();
    addCompetition("Cup");
    paste("Cup", "https://winterleague.dribl.com/fixtures?date_range=all");
    expect(noteOf("Cup")).toEqual([DRIBL_NEEDS_COMPETITION, "adm-msg warn", "status"]);
    expect(asked).toEqual([]);
  });

  it("the page link put in the request box by mistake is moved to the link box and read there, pasted or not", async () => {
    await startCreate();
    addCompetition("Cup");
    // Pasted over nothing.
    expect(fireEvent.paste(request("Cup"), { clipboardData: { getData: () => ` ${DR}\n` } })).toBe(false);
    await waitFor(() => expect(request("Cup").value).toBe(REQUEST));
    expect(link("Cup").value).toBe(DR);
    expect(noteUnder("Cup").textContent).toBe(FOUND_ON_DRIBL);
    expect(asked.map((a) => a.url)).toEqual([LOOKUP, REQUEST, CLUBS]);
    // Put in whole without a paste, over the request that is there: the request is replaced by the one the link gives.
    const DR2 = DR.replace("league=ZyXwVu5678", "league=OtHeR12345");
    fireEvent.change(request("Cup"), { target: { value: DR2 } });
    await waitFor(() => expect(request("Cup").value).toBe(REQUEST.replace("league=ZyXwVu5678", "league=OtHeR12345")));
    expect(link("Cup").value).toBe(DR2);
    // A request pasted there is left exactly where it is, and so is anything that is not a whole page link.
    expect(fireEvent.paste(request("Cup"), { clipboardData: { getData: () => REQUEST } })).toBe(true);
    fireEvent.change(request("Cup"), { target: { value: "https://winterleague.dribl.com/fixtures?date_range=all" } });
    expect(request("Cup").value).toBe("https://winterleague.dribl.com/fixtures?date_range=all");
    expect(link("Cup").value).toBe(DR2);
    expect(asked).toHaveLength(6);
  });

  it("typing the request in by hand puts away what the link was read as, the offered names with it", async () => {
    dribl.draw = { status: 200, json: { data: TWO_TEAMS } };
    await startCreate();
    addCompetition("Cup");
    paste("Cup", DR);
    await waitFor(() => expect(offered("Cup")).toHaveLength(4));
    const byHandRequest = REQUEST.replace("league=ZyXwVu5678", "league=OtHeR12345");
    fireEvent.change(request("Cup"), { target: { value: byHandRequest } });
    expect(noteUnder("Cup")).toBeNull();
    expect(offered("Cup")).toBeNull();
    expect((await create()).competitions).toEqual([{ name: "Cup", dribl: { url: byHandRequest, team: "" }, scores: true, link: DR }]);
  });

  it("an answer that comes back after the link was changed is not written over the row", async () => {
    await startCreate();
    addCompetition("Cup");
    let release;
    hold = new Promise((r) => { release = r; });
    paste("Cup", DR);
    await waitFor(() => expect(asked).toHaveLength(1));
    const another = DR.replace("Brisbane", "Sydney"); // a small edit, as if typed
    type("Cup", another);
    expect(readButton("Cup").textContent).toBe("Read link"); // not left reading for ever
    release();
    await new Promise((r) => setTimeout(r, 20));
    expect(request("Cup").value).toBe("");
    expect(link("Cup").value).toBe(another);
    expect(noteUnder("Cup")).toBeNull();
    expect(readButton("Cup").disabled).toBe(false);
  });

  it("a save pressed while Dribl is still answering waits for it", async () => {
    await startCreate();
    addCompetition("Cup");
    let release;
    hold = new Promise((r) => { release = r; });
    paste("Cup", DR);
    await waitFor(() => expect(readButton("Cup").textContent).toBe("Reading…"));
    goTo("Check and create");
    fireEvent.click(screen.getByRole("button", { name: "Create team" }));
    expect((await screen.findByRole("alert")).textContent).toBe(LINK_BEING_READ);
    expect(saves).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Go to Fixtures" }));
    release();
    await waitFor(() => expect(request("Cup").value).toBe(REQUEST));
    expect((await create()).competitions).toEqual([{ name: "Cup", dribl: { url: REQUEST, team: "" }, scores: true, link: DR }]);
  });
});

describe("a competition's link — on Majestri", () => {
  const TEAMS = ["Riverside Rockets", "Hilltop Hawks", "Lakeside Lions & Co", "Valley Vipers", "Riverside Rovers"];
  const NUMBERS = { "Riverside Rockets": "7001", "Valley Vipers": "7004" };
  const GAMES = { "Riverside Rockets": 5, "Valley Vipers": 3 };
  const OTHER_COMP = MJ_COMP.replace("compID=9001", "compID=9002");
  // /api/feed-link as it answers a Majestri link: our team is the one the link
  // is the page of, else the name sent when it is one of the page's teams.
  const majestri = (link, team) => {
    const ours = link === MJ_TEAM_PAGE ? "Riverside Rockets" : TEAMS.find((n) => n === team) || "";
    const url = link.startsWith(OTHER_COMP) ? OTHER_COMP : MJ_COMP;
    return {
      ok: true, status: 200, json: {
        ok: true, provider: "majestri", link, majestri: { url, ...(ours ? { team: ours, ...(NUMBERS[ours] ? { teamId: NUMBERS[ours] } : {}) } : {}) },
        found: { competition: "Winter Fives 2031", division: "Under 9 Mixed", season: "2031", teams: TEAMS, games: 9, ours, ourGames: GAMES[ours] || 0 }
      }
    };
  };
  const CHOOSE = "Winter Fives 2031 · Under 9 Mixed. 9 games found for 5 teams. Choose yours in the team box below.";
  const ROCKETS = "Riverside Rockets · Winter Fives 2031 · Under 9 Mixed. 5 games found. They sync by themselves.";
  const VIPERS = "Valley Vipers · Winter Fives 2031 · Under 9 Mixed. 3 games found. They sync by themselves.";
  const teamOn = (who) => step().queryByLabelText(`${who} team on Majestri`);
  const choices = (who) => [...teamOn(who).querySelectorAll("option")].map((o) => o.value);
  const choose = (who, name) => fireEvent.change(teamOn(who), { target: { value: name } });
  beforeEach(() => { lookup = majestri; });

  it("pasting the competition's page link has the server read it, takes its name, and asks which of its teams is ours", async () => {
    await startCreate();
    addCompetition();
    expect(teamOn("Competition 1")).toBeNull();
    expect(paste("Competition 1", `${MJ_COMP} `)).toBe(false);
    await waitFor(() => expect(noteOf("Winter Fives 2031")).toEqual([CHOOSE, "adm-msg warn", "status"]));
    expect(field("Competition 1 name").value).toBe("Winter Fives 2031");
    expect([lookups, teamsSent, asked]).toEqual([[MJ_COMP], [null], []]); // read by the server; Dribl is asked nothing
    expect(teamOn("Winter Fives 2031").tagName).toBe("SELECT");
    expect(choices("Winter Fives 2031")).toEqual(["", ...TEAMS]);
    expect(teamOn("Winter Fives 2031").value).toBe("");
    // Choosing ours checks it against the page, which finds Majestri's number for it.
    choose("Winter Fives 2031", "Valley Vipers");
    await waitFor(() => expect(noteOf("Winter Fives 2031")).toEqual([VIPERS, "adm-msg ok", "status"]));
    expect([lookups, teamsSent]).toEqual([[MJ_COMP, MJ_COMP], [null, "Valley Vipers"]]);
    expect(ids("Winter Fives 2031")).toEqual(["", "", ""]);
    expect((await create()).competitions).toEqual([{ name: "Winter Fives 2031", majestri: { url: MJ_COMP, team: "Valley Vipers", teamId: "7004" }, scores: true, link: MJ_COMP }]);
  });

  it("a team's own page names our team, so there is nothing to choose, and a name already typed is kept", async () => {
    await startCreate();
    addCompetition("Winter cup");
    paste("Winter cup", MJ_TEAM_PAGE);
    await waitFor(() => expect(noteOf("Winter cup")).toEqual([ROCKETS, "adm-msg ok", "status"]));
    expect(teamOn("Winter cup").value).toBe("Riverside Rockets");
    expect((await create()).competitions).toEqual([{ name: "Winter cup", majestri: { url: MJ_COMP, team: "Riverside Rockets", teamId: "7001" }, scores: true, link: MJ_TEAM_PAGE }]);
  });

  it("takes the place of Squadi ids or a Dribl request on the row, and a Squadi link read after it takes its place", async () => {
    lookup = (l, team) => (feedProviderOf(l) === "majestri" ? majestri(l, team) : { ok: true, status: 200, json: FOUND });
    await startCreate();
    addCompetition("Winter cup");
    setId("Winter cup", "competition ID", "5");
    fireEvent.change(request("Winter cup"), { target: { value: REQUEST } });
    expect(teamBox("Winter cup")).not.toBeNull();
    paste("Winter cup", MJ_COMP);
    await waitFor(() => expect(noteOf("Winter cup")?.[0]).toBe(CHOOSE));
    expect([ids("Winter cup"), request("Winter cup").value, teamBox("Winter cup")]).toEqual([["", "", ""], "", null]);
    choose("Winter cup", "Valley Vipers");
    await waitFor(() => expect(noteOf("Winter cup")?.[0]).toBe(VIPERS));
    paste("Winter cup", SQ);
    await waitFor(() => expect(ids("Winter cup")).toEqual(["777", "20001", "300001"]));
    expect(teamOn("Winter cup")).toBeNull();
    expect((await create()).competitions).toEqual([{ name: "Winter cup", squadi: { competitionId: "777", divisionId: "20001", teamId: "300001" }, scores: true, link: SQ }]);
  });

  it("the draw goes with its link: changed to another site or another competition it is gone; the same competition's page in another form keeps it", async () => {
    await startCreate();
    addCompetition("Winter cup");
    paste("Winter cup", MJ_COMP);
    await waitFor(() => expect(noteOf("Winter cup")?.[0]).toBe(CHOOSE));
    choose("Winter cup", "Valley Vipers");
    await waitFor(() => expect(noteOf("Winter cup")?.[0]).toBe(VIPERS));
    typeOut("Winter cup", OTHER_COMP); // typed out, so not read
    expect([teamOn("Winter cup"), noteUnder("Winter cup"), lookups.length]).toEqual([null, null, 2]);
    typeOut("Winter cup", MJ_TEAM_PAGE.replace("teamID=7001", "teamID=7004"));
    expect(teamOn("Winter cup").value).toBe("Valley Vipers");
    type("Winter cup", OTHER_SITE);
    expect(teamOn("Winter cup")).toBeNull();
    expect((await create()).competitions).toEqual([{ name: "Winter cup", link: OTHER_SITE }]);
  });

  it("an answer for a team since changed in the box is not written over the newer one", async () => {
    await startCreate();
    addCompetition("Winter cup");
    paste("Winter cup", MJ_COMP);
    await waitFor(() => expect(noteOf("Winter cup")?.[0]).toBe(CHOOSE));
    let release;
    hold = new Promise((r) => { release = r; });
    choose("Winter cup", "Riverside Rockets");
    await waitFor(() => expect(lookups).toHaveLength(2));
    hold = null;
    choose("Winter cup", "Valley Vipers");
    await waitFor(() => expect(noteOf("Winter cup")?.[0]).toBe(VIPERS));
    release();
    await new Promise((r) => setTimeout(r, 20));
    expect([noteOf("Winter cup")?.[0], teamOn("Winter cup").value]).toEqual([VIPERS, "Valley Vipers"]);
    expect((await create()).competitions[0].majestri).toEqual({ url: MJ_COMP, team: "Valley Vipers", teamId: "7004" });
  });

  it("a team chosen while Majestri cannot be read is saved by its name alone, not under the number of the team before it", async () => {
    await startCreate();
    addCompetition("Winter cup");
    paste("Winter cup", MJ_TEAM_PAGE);
    await waitFor(() => expect(noteOf("Winter cup")?.[0]).toBe(ROCKETS));
    lookup = { ok: false, status: 400, json: { error: "Majestri could not be reached." } };
    choose("Winter cup", "Valley Vipers");
    await waitFor(() => expect(noteOf("Winter cup")).toEqual(["Majestri could not be reached.", "adm-msg err", "alert"]));
    expect((await create()).competitions).toEqual([{ name: "Winter cup", majestri: { url: MJ_COMP, team: "Valley Vipers" }, scores: true, link: MJ_TEAM_PAGE }]);
  });

  it("a row with no team chosen is not sent: it asks for the team, with the way back to it", async () => {
    await startCreate();
    addCompetition("Winter cup");
    paste("Winter cup", MJ_COMP);
    await waitFor(() => expect(noteOf("Winter cup")?.[0]).toBe(CHOOSE));
    goTo("Check and create");
    fireEvent.click(screen.getByRole("button", { name: "Create team" }));
    expect(screen.getByRole("alert").textContent).toBe("Choose your team for Winter cup in its team box.");
    expect(saves).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Go to Fixtures" }));
    choose("Winter cup", "Valley Vipers");
    await waitFor(() => expect(noteOf("Winter cup")).toEqual([VIPERS, "adm-msg ok", "status"]));
    expect((await create()).competitions).toEqual([{ name: "Winter cup", majestri: { url: MJ_COMP, team: "Valley Vipers", teamId: "7004" }, scores: true, link: MJ_COMP }]);
  });

  it("on the main league's row it is moved to a competition of its own, after those already there, and read there", async () => {
    await startCreate();
    addCompetition("Winterfest");
    type("Squadi", MJ_COMP); // put in whole, without a paste
    expect(noteOf("Squadi")).toEqual([MOVED_TO_COMPETITION("Majestri"), "adm-msg ok", "status"]);
    expect(MOVED_TO_COMPETITION("Majestri")).toBe("That's a draw on Majestri, so it has been added under Other competitions. The main league's draw is read from Squadi.");
    expect(link("Squadi").value).toBe("");
    await waitFor(() => expect(noteOf("Winter Fives 2031")).toEqual([CHOOSE, "adm-msg warn", "status"]));
    expect(field("Competition 2 name").value).toBe("Winter Fives 2031");
    expect(link("Winter Fives 2031").value).toBe(MJ_COMP);
    expect([field("Competition 1 name").value, link("Winterfest").value, noteUnder("Winterfest")]).toEqual(["Winterfest", "", null]);
    expect([lookups, teamsSent, asked]).toEqual([[MJ_COMP], [null], []]); // read by the server, once, for the new competition
    choose("Winter Fives 2031", "Valley Vipers");
    await waitFor(() => expect(noteOf("Winter Fives 2031")).toEqual([VIPERS, "adm-msg ok", "status"]));
    const body = await create();
    expect(body).not.toHaveProperty("squadi");
    expect(body.competitions).toEqual([
      { name: "Winterfest" },
      { name: "Winter Fives 2031", majestri: { url: MJ_COMP, team: "Valley Vipers", teamId: "7004" }, scores: true, link: MJ_COMP }
    ]);
  });

  describe("one already saved", () => {
    const SAVED_MJ = { id: "cmaj001", name: "Winter Fives", majestri: { url: MJ_COMP, team: "Riverside Rockets", teamId: "7001" }, link: MJ_COMP };
    beforeEach(() => { teams = [{ ...SAVED, competitions: [SAVED_MJ, { id: "cmaj002", name: "Spring Fives", majestri: { url: OTHER_COMP, team: "Hilltop Hawks" } }] }]; });

    it("shows its team again on Edit, and one saved without a link shows its page as the link; opening the form asks nobody anything", async () => {
      await startEdit();
      expect([link("Winter Fives").value, teamOn("Winter Fives").tagName, teamOn("Winter Fives").value]).toEqual([MJ_COMP, "INPUT", "Riverside Rockets"]);
      expect([link("Spring Fives").value, teamOn("Spring Fives").value]).toEqual([OTHER_COMP, "Hilltop Hawks"]);
      expect([noteUnder("Winter Fives"), lookups]).toEqual([null, []]);
      // Sent with a change to the list, each row goes as the form shows it.
      fireEvent.change(field("Competition 2 name"), { target: { value: "Spring Fives 2031" } });
      expect((await saveEdit()).competitions).toEqual([SAVED_MJ, { id: "cmaj002", name: "Spring Fives 2031", majestri: { url: OTHER_COMP, team: "Hilltop Hawks" }, link: OTHER_COMP }]);
    });

    it("Read link reads it for the saved team; a name that is no longer one of its teams is cleared, to be chosen again", async () => {
      await startEdit();
      fireEvent.click(readButton("Winter Fives"));
      await waitFor(() => expect(noteOf("Winter Fives")).toEqual([ROCKETS, "adm-msg ok", "status"]));
      expect([teamsSent, teamOn("Winter Fives").tagName, teamOn("Winter Fives").value]).toEqual([["Riverside Rockets"], "SELECT", "Riverside Rockets"]);
      fireEvent.change(teamOn("Spring Fives"), { target: { value: "Mountain Goats" } });
      fireEvent.click(readButton("Spring Fives"));
      await waitFor(() => expect(noteOf("Spring Fives")?.[0]).toBe(CHOOSE));
      expect([teamsSent[1], teamOn("Spring Fives").value]).toEqual(["Mountain Goats", ""]);
    });

    it("a team typed in by hand is saved by its name alone, not under Majestri's number for the team before it", async () => {
      await startEdit();
      fireEvent.change(teamOn("Winter Fives"), { target: { value: "Valley Vipers" } });
      expect(noteUnder("Winter Fives")).toBeNull();
      expect((await saveEdit()).competitions[0]).toEqual({ id: "cmaj001", name: "Winter Fives", majestri: { url: MJ_COMP, team: "Valley Vipers" }, link: MJ_COMP });
      expect(lookups).toEqual([]);
    });

    it("when Majestri cannot be read, says so and leaves the row as it was", async () => {
      lookup = { ok: false, status: 400, json: { error: "Majestri could not be reached." } };
      await startEdit();
      fireEvent.click(readButton("Winter Fives"));
      await waitFor(() => expect(noteOf("Winter Fives")).toEqual(["Majestri could not be reached.", "adm-msg err", "alert"]));
      expect(teamOn("Winter Fives").value).toBe("Riverside Rockets");
      // Sent with a change to another row, this one goes as it was saved.
      fireEvent.change(field("Competition 2 name"), { target: { value: "Spring Fives 2031" } });
      expect((await saveEdit()).competitions[0]).toEqual(SAVED_MJ);
    });
  });
});

describe("where a competition's scores come from", () => {
  const scoresSwitch = (who, site) => step().queryByRole("switch", { name: `Scores for ${who} from ${site}` });
  const noteFor = (sw) => sw.closest(".adm-swrow").nextElementSibling.textContent;

  it("a competition on Squadi is set to take its scores from there when it is added; turned off, they are entered by hand; the main league has no such choice", async () => {
    lookup = { ok: true, status: 200, json: { ...FOUND, found: { ...FOUND.found, results: 9 } } };
    await startCreate();
    moreFor("the main league");
    expect(step().queryAllByRole("switch", { name: /^Scores for / })).toEqual([]);
    paste("Squadi", SQ);
    // The main league's read-back leaves its scores out: the coaches enter them.
    await waitFor(() => expect(noteOf("Squadi")?.[0]).toBe(LEAGUE_READ_BACK));
    expect(step().queryAllByRole("switch", { name: /^Scores for / })).toEqual([]); // the main league's scores are entered by hand
    addCompetition("Winterfest");
    moreFor("Winterfest");
    expect(scoresSwitch("Winterfest", "Squadi")).toBeNull(); // no draw yet, no choice
    paste("Winterfest", SQ);
    await waitFor(() => expect(scoresSwitch("Winterfest", "Squadi")).not.toBeNull());
    const sw = scoresSwitch("Winterfest", "Squadi");
    expect([sw.getAttribute("aria-checked"), noteFor(sw)]).toEqual(["true", scoresFrom("Squadi")]);
    expect(scoresFrom("Squadi")).toBe("A game's score comes in from Squadi once the competition confirms the result. A score already in the app is never changed.");
    fireEvent.click(sw);
    expect([scoresSwitch("Winterfest", "Squadi").getAttribute("aria-checked"), noteFor(scoresSwitch("Winterfest", "Squadi"))]).toEqual(["false", SCORES_BY_HAND]);
    const body = await create();
    expect(body.competitions).toEqual([{ name: "Winterfest", squadi: { competitionId: "777", divisionId: "20001", teamId: "300001" }, link: SQ }]);
    expect(body.squadi).not.toHaveProperty("scores");
  });

  it("the read-back of a Dribl or Majestri draw says how many of our games came with their scores", () => {
    expect(driblFound({ draw: { games: 3, ourGames: 3, ourResults: 2, ours: US, competition: "Winter League", league: "Under 8" }, problem: "" }).text)
      .toBe("Riverside FC U8 Blues · Winter League · Under 8. 3 games found, 2 with their scores. They sync whenever a coach opens the team.");
    expect(majestriFound({ competition: "Winter Fives 2031", division: "Under 9 Mixed", teams: ["A", "B"], games: 9, ours: "Riverside Rockets", ourGames: 5, ourResults: 1 }).text)
      .toBe("Riverside Rockets · Winter Fives 2031 · Under 9 Mixed. 5 games found, 1 with its score. They sync by themselves.");
  });

  it("says when Dribl's answer is not one this app reads results from, naming what a game carried, and nothing when it is", () => {
    const shape = (statuses, fields = ["date", "home_team_name", "away_team_name", "status", "home_goals_for"]) => ({ fields, statuses, scoreFields: [] });
    const base = { games: 4, ourGames: 4, ours: US, competition: "Winter League", league: "Under 8" };
    expect(driblCheck({ ...base, ourPast: 3, ourFinished: 3, ourResults: 3, shape: shape({ complete: 3, pending: 1 }) })).toBe("");
    expect(driblCheck({ ...base, ourPast: 3, ourFinished: 3, ourResults: 1, shape: shape({ complete: 3, pending: 1 }) }))
      .toBe("Dribl calls 2 games of ours finished but gives no score this app can read. A game there has: date, home_team_name, away_team_name, status, home_goals_for.");
    expect(driblCheck({ ...base, ourPast: 2, ourFinished: 0, ourResults: 0, shape: shape({ "(none)": 4 }, ["date", "home_team_name"]) }))
      .toBe("Dribl gives these games no status this app reads, so no scores are taken from them. A game there has: date, home_team_name.");
    expect(driblCheck({ ...base, ourPast: 0, ourFinished: 0, ourResults: 0, shape: shape({ "(none)": 4 }) })).toBe(""); // nothing played yet: nothing to read
    expect(driblCheck({ ...base, ourPast: 2, ourFinished: 1, ourResults: 1, shape: shape({ complete: 1, "Awaiting adjudication": 2 }) }))
      .toBe('Dribl uses a status this app does not know ("Awaiting adjudication"), and takes no score from a game with it.');
    const warned = driblFound({ draw: { ...base, ourPast: 3, ourFinished: 3, ourResults: 0, ourGames: 3, shape: shape({ complete: 3 }) }, problem: "" });
    expect(warned.kind).toBe("warn");
    expect(warned.text).toMatch(/^Riverside FC U8 Blues · Winter League · Under 8\. 3 games found\. They sync whenever a coach opens the team\. Dribl calls 3 games of ours finished but gives no score/);
    // A club admin is told what it means for them instead, without Dribl's workings.
    const plain = driblFound({ draw: { ...base, ourPast: 3, ourFinished: 3, ourResults: 0, ourGames: 3, shape: shape({ complete: 3 }) }, problem: "" }, { admin: false });
    expect(plain).toEqual({ kind: "warn", text: `Riverside FC U8 Blues · Winter League · Under 8. 3 games found. They sync whenever a coach opens the team. ${SCORES_UNREAD}` });
  });

  it("names the site the draw is on: Dribl for a Dribl request, Majestri for a Majestri page", async () => {
    await startCreate();
    addCompetition("Cup");
    fireEvent.change(request("Cup"), { target: { value: REQUEST } });
    moreFor("Cup");
    expect(scoresSwitch("Cup", "Dribl").getAttribute("aria-checked")).toBe("true");
    expect(noteFor(scoresSwitch("Cup", "Dribl"))).toBe(scoresFrom("Dribl"));
    expect(scoresFrom("Majestri")).toBe("A game's score comes in from Majestri once the result is shown there. A score already in the app is never changed.");
  });

  it("one saved without the choice shows it off, and turned on it is sent; one saved with it keeps it", async () => {
    teams = [{ ...SAVED, competitions: [{ id: "cw", name: "Winterfest", squadi: { competitionId: "777", divisionId: "All", teamId: 300001 }, link: SQ }, { id: "cs", name: "Spring Cup", squadi: { competitionId: "778", divisionId: "1", teamId: 300001 }, scores: true }] }];
    await startEdit();
    moreFor("Winterfest");
    moreFor("Spring Cup");
    expect([scoresSwitch("Winterfest", "Squadi").getAttribute("aria-checked"), scoresSwitch("Spring Cup", "Squadi").getAttribute("aria-checked")]).toEqual(["false", "true"]);
    fireEvent.click(scoresSwitch("Winterfest", "Squadi"));
    const body = await saveEdit();
    expect(body.competitions.map((c) => [c.name, c.scores ?? false])).toEqual([["Winterfest", true], ["Spring Cup", true]]);
    expect(body.competitions[0].squadi.divisionId).toBe("All");
  });
});

describe("a team that was set up from links", () => {
  it("shows them again on Edit, and opening the form asks nobody anything", async () => {
    await startEdit();
    expect(link("Squadi").value).toBe(SQ);
    expect(ids("Squadi")).toEqual(["777", "20001", "300001"]);
    expect(link("Winter League").value).toBe(DR);
    expect(request("Winter League").value).toBe(REQUEST);
    expect(teamBox("Winter League").value).toBe(US);
    expect(offered("Winter League")).toBeNull(); // names are only offered once a draw has been read
    expect([noteUnder("Squadi"), noteUnder("Winter League")]).toEqual([null, null]);
    expect(readButton("Squadi").textContent).toBe("Read link");
    expect(readButton("Winter League").textContent).toBe("Read link");
    expect([lookups, asked]).toEqual([[], []]);
  });

  it("a read that finds what was saved changes nothing: saving then sends none of it", async () => {
    await startEdit();
    fireEvent.click(readButton("Winter League"));
    await waitFor(() => expect(noteUnder("Winter League")?.textContent).toBe(FOUND_ON_DRIBL));
    expect(readDriblLink).toHaveBeenCalledWith(DR, { team: US, withClubs: true });
    const body = await saveEdit();
    expect(saves[0].method).toBe("PATCH");
    expect(body).toEqual({ changedOnly: true, slug: "u8-blues" });
  });

  it("saving them with a change sends them as they were apart from it, and nothing of what a read showed", async () => {
    await startEdit();
    fireEvent.click(readButton("Winter League"));
    await waitFor(() => expect(noteUnder("Winter League")?.textContent).toBe(FOUND_ON_DRIBL));
    setId("Squadi", "division ID", "20002");
    fireEvent.change(field("Competition 1 name"), { target: { value: "Winter League 2031" } });
    const body = await saveEdit();
    expect(body.squadi).toEqual({ competitionId: "777", divisionId: "20002", teamId: 300001, link: SQ });
    expect(body.competitions).toEqual([{ id: "cdribl001", name: "Winter League 2031", dribl: { url: REQUEST, team: US }, link: DR }]);
    expect(JSON.stringify(body)).not.toMatch(/"note"|"teams"|games found/);
  });
});

describe("a draw connected by its IDs, with no link", () => {
  beforeEach(() => {
    teams = [{ ...SAVED, squadi: { competitionId: "777", divisionId: "20001", teamId: 300001 }, competitions: [{ id: "cdribl001", name: "Winter League", dribl: { url: REQUEST, team: US } }] }];
  });
  const connected = (row) => within(row).queryByText(HAND_CONNECTED);

  it("says it is connected to its draw, and the super admin finds what it was connected by already open", async () => {
    await startEdit(SUPER);
    expect(HAND_CONNECTED).toBe("Connected to its draw.");
    expect(connected(link("Squadi").closest(".adm-line"))).not.toBeNull();
    expect(connected(link("Winter League").closest(".adm-comp"))).not.toBeNull();
    const fold = (name) => step().getByRole("button", { name }).getAttribute("aria-expanded");
    expect([fold(MAIN_BY_HAND), fold("Enter by hand: the draw of Winter League")]).toEqual(["true", "true"]);
    expect(ids("Squadi")).toEqual(["777", "20001", "300001"]);
    expect(request("Winter League").value).toBe(REQUEST);
    // A link given to the row says what it is instead.
    type("Squadi", OTHER_SITE);
    expect(connected(link("Squadi").closest(".adm-line"))).toBeNull();
    expect([lookups, asked]).toEqual([[], []]);
  });

  it("a club admin is told it is connected, sees none of how, and a save leaves it as it was", async () => {
    await startEdit(CLUB);
    expect(connected(link("Squadi").closest(".adm-line"))).not.toBeNull();
    expect(connected(link("Winter League").closest(".adm-comp"))).not.toBeNull();
    expect(step().queryByRole("button", { name: /by hand$/ })).toBeNull();
    expect(screen.queryByLabelText("Squadi competition ID")).toBeNull();
    expect(screen.queryByLabelText("Winter League Dribl fixtures request")).toBeNull();
    // The competition renamed goes with the draw it could not see; the main
    // league, untouched, isn't sent, so it stays as it is.
    fireEvent.change(field("Competition 1 name"), { target: { value: "Winter League 2031" } });
    expect(await saveEdit()).toEqual({
      changedOnly: true, slug: "u8-blues",
      competitions: [{ id: "cdribl001", name: "Winter League 2031", dribl: { url: REQUEST, team: US } }]
    });
  });
});

describe("a club admin's links (the wizard's default)", () => {
  it("a Squadi link fills in the draw the club admin never has to see, and it is saved with the link", async () => {
    await startCreate(CLUB);
    paste("Squadi", SQ);
    await waitFor(() => expect(noteOf("Squadi")).toEqual([LEAGUE_READ_BACK, "adm-msg ok", "status"]));
    expect(step().queryByRole("button", { name: /by hand$/ })).toBeNull();
    expect(screen.queryByLabelText("Squadi competition ID")).toBeNull();
    expect((await create()).squadi).toEqual({ competitionId: "777", divisionId: "20001", teamId: "300001", link: SQ });
  });

  it("a Dribl link is read without Dribl's club list, and nothing is said of logos", async () => {
    await startCreate(CLUB);
    addCompetition();
    paste("Competition 1", DR);
    await waitFor(() => expect(noteOf("Winter League")).toEqual([FOUND_ON_DRIBL_PLAIN, "adm-msg ok", "status"]));
    expect(readDriblLink).toHaveBeenCalledTimes(1);
    expect(readDriblLink).toHaveBeenCalledWith(DR, { team: "", withClubs: false });
    expect(asked.map((a) => a.url)).toEqual([LOOKUP, REQUEST]); // no club list
    expect(field("Competition 1 name").value).toBe("Winter League");
    // The request it filled in is not shown, nor any way to enter one by hand.
    expect(step().queryByRole("button", { name: /by hand$/ })).toBeNull();
    expect(screen.queryByLabelText("Winter League Dribl fixtures request")).toBeNull();
    expect(screen.queryByLabelText("Winter League competition ID")).toBeNull();
    expect(teamBox("Winter League").value).toBe("");
    expect((await create()).competitions).toEqual([{ name: "Winter League", dribl: { url: REQUEST, team: "" }, scores: true, link: DR }]);
  });

  it("a Dribl or Majestri link pasted for the main league is moved to a competition and read there, the club list left alone", async () => {
    await startCreate(CLUB);
    paste("Squadi", DR);
    expect(noteOf("Squadi")).toEqual([MOVED_TO_COMPETITION("Dribl"), "adm-msg ok", "status"]);
    expect(link("Squadi").value).toBe("");
    await waitFor(() => expect(noteOf("Winter League")).toEqual([FOUND_ON_DRIBL_PLAIN, "adm-msg ok", "status"]));
    expect(readDriblLink).toHaveBeenCalledWith(DR, { team: "", withClubs: false });
    expect(asked.map((a) => a.url)).toEqual([LOOKUP, REQUEST]);
    const body = await create();
    expect(body).not.toHaveProperty("squadi");
    expect(body.competitions).toEqual([{ name: "Winter League", dribl: { url: REQUEST, team: "" }, scores: true, link: DR }]);
  });

  it("a Dribl link that can't be read is kept, and the club admin is told what to do next and where it shows, without the workings", async () => {
    dribl.centre = new TypeError("Failed to fetch");
    await startCreate(CLUB);
    addCompetition("Cup");
    paste("Cup", DR);
    await waitFor(() => expect(noteOf("Cup")).toEqual([DRIBL_KEPT, "adm-msg warn", "status"]));
    // Said before saving, so it says what will happen, and the promise is one the team list keeps.
    expect(DRIBL_KEPT).toBe("The link will be kept when you save, so families can open the draw, but its games can't be read from it yet. Try Read link again later, or ask whoever runs this site to connect it: the team list shows Draw not connected until then.");
    expect(link("Cup").value).toBe(DR);
    expect(asked.map((a) => a.url)).toEqual([LOOKUP]);
    expect(readDriblLink).toHaveBeenCalledWith(DR, { team: "", withClubs: false });
    // Nor what Dribl answered when it does not name its match centre.
    dribl.centre = { status: 200, json: { data: [] } };
    fireEvent.click(readButton("Cup"));
    await waitFor(() => expect(asked).toHaveLength(3));
    await waitFor(() => expect(noteOf("Cup")).toEqual([DRIBL_KEPT, "adm-msg warn", "status"]));
    expect(teamBox("Cup")).toBeNull(); // no request was found, so there is no team to name
    expect((await create()).competitions).toEqual([{ name: "Cup", link: DR }]);
  });

  it("what Dribl's draw says is told without the fixtures request's workings", async () => {
    dribl.draw = { status: 503, json: {} };
    await startCreate(CLUB);
    addCompetition("Cup");
    paste("Cup", DR);
    await waitFor(() => expect(noteOf("Cup")).toEqual(["The link will be kept when you save. Dribl didn't give its draw just now: it is read again whenever a coach opens the team.", "adm-msg warn", "status"]));
    dribl.draw = { status: 200, json: { data: [] } };
    fireEvent.click(readButton("Cup"));
    await waitFor(() => expect(noteOf("Cup")).toEqual(["Dribl lists no games in this draw yet. Once it does, they sync whenever a coach opens the team.", "adm-msg warn", "status"]));
    // Which of the club's teams is ours is theirs to say, in the team name box.
    dribl.draw = { status: 200, json: { data: TWO_TEAMS } };
    fireEvent.click(readButton("Cup"));
    await waitFor(() => expect(noteOf("Cup")).toEqual([WHICH_IS_OURS, "adm-msg warn", "status"]));
    // And a name that isn't in the draw is said as it is: it is theirs to put right.
    fireEvent.change(teamBox("Cup"), { target: { value: "Seaside FC" } });
    fireEvent.click(readButton("Cup"));
    await waitFor(() => expect(noteOf("Cup")).toEqual(['No team called "Seaside FC" is in this Dribl draw.', "adm-msg err", "alert"]));
    expect(readDriblLink).toHaveBeenLastCalledWith(DR, { team: "Seaside FC", withClubs: false });
    fireEvent.change(teamBox("Cup"), { target: { value: "Riverside FC U8 Golds" } });
    expect((await create()).competitions).toEqual([{ name: "Cup", dribl: { url: REQUEST, team: "Riverside FC U8 Golds" }, scores: true, link: DR }]);
  });

  it("a draw whose scores can't be read is said in words a club admin can act on, where the super admin gets Dribl's workings", async () => {
    // Our three games were played before today, and Dribl calls them complete, with no score this app can read.
    const played = { date: "2026-06-07T23:30:00.000000Z", status: "complete" };
    dribl.draw = { status: 200, json: { data: ONE_TEAM.map((g) => ({ ...g, attributes: { ...g.attributes, ...played } })) } };
    const fields = "date, round, full_round, home_team_name, away_team_name, ground_name, field_name, competition_name, league_name, bye_flag, status";
    await startCreate(CLUB);
    addCompetition("Cup");
    paste("Cup", DR);
    await waitFor(() => expect(noteOf("Cup")).toEqual([`${FOUND_ON_DRIBL_PLAIN} ${SCORES_UNREAD}`, "adm-msg warn", "status"]));
    expect(SCORES_UNREAD).toBe("Scores can't be read from this draw yet, so the coaches enter them by hand.");
    expect(noteUnder("Cup").textContent).not.toMatch(/a game there has|club list|logos/i);
    cleanup();
    await startCreate(SUPER);
    addCompetition("Cup");
    paste("Cup", DR);
    await waitFor(() => expect(noteOf("Cup")).toEqual([
      `${FOUND_ON_DRIBL_PLAIN} Dribl calls 3 games of ours finished but gives no score this app can read. A game there has: ${fields}. Dribl gives no logos with these games (a game there has: ${fields}). Dribl's club list is empty.`,
      "adm-msg warn", "status"
    ]));
  });
});

describe("each row keeps what is its own", () => {
  it("a Dribl link put over the main league's own link moves to a competition, and the main league keeps its link and draw", async () => {
    await startEdit();
    paste("Squadi", DR);
    expect(noteOf("Squadi")).toEqual([MOVED_TO_COMPETITION("Dribl"), "adm-msg ok", "status"]);
    expect(link("Squadi").value).toBe(SQ);
    expect(ids("Squadi")).toEqual(["777", "20001", "300001"]);
    await waitFor(() => expect(step().getAllByLabelText(/^Competition \d+ name$/)).toHaveLength(2));
    await waitFor(() => expect(asked.length).toBeGreaterThan(0));
    const body = await saveEdit();
    // The main league is as it was, so it isn't sent: it stays as it is.
    expect("squadi" in body).toBe(false);
    expect(body.competitions).toHaveLength(2);
    expect(body.competitions[1]).toMatchObject({ link: DR, dribl: { url: REQUEST } });
  });

  it("for a club admin the draw goes with the link: a link changed leaves no old draw behind, and reading the new one fills it in", async () => {
    await startEdit(CLUB);
    expect(step().getByText(LEAGUE_SCORES)).toBeTruthy();
    // Typed out, a Squadi link isn't read: it says so, and the old draw is gone.
    const SQ2 = SQ.replace("divisionId=20001", "divisionId=20444");
    typeOut("Squadi", SQ2);
    expect(link("Squadi").value).toBe(SQ2);
    expect(lookups).toEqual([]);
    expect(step().getByText(LINK_UNREAD)).toBeTruthy();
    expect(LINK_UNREAD).toBe("No games come in from this link until it is read. Press Read link.");
    // Read, the note goes and the draw it found is the one kept.
    lookup = { ok: true, status: 200, json: { ...FOUND, link: SQ2, squadi: { competitionId: "777", divisionId: "20444", teamId: 300002 } } };
    fireEvent.click(readButton("Squadi"));
    await waitFor(() => expect(noteOf("Squadi")?.[1]).toBe("adm-msg ok"));
    expect(step().queryByText(LINK_UNREAD)).toBeNull();
    // Changed to a link nothing is read from, nothing of the old draw is sent with it.
    type("Squadi", OTHER_SITE);
    const body = await saveEdit();
    expect(body.squadi).toEqual({ competitionId: "", divisionId: "", teamId: "", link: OTHER_SITE });
  });

  it("the site's owner keeps the IDs when a link is changed, as they can see and change them", async () => {
    await startEdit();
    type("Squadi", OTHER_SITE);
    expect(ids("Squadi")).toEqual(["777", "20001", "300001"]);
  });

  it("Remove the main league's draw empties it, and the edit sends none", async () => {
    await startEdit();
    fireEvent.click(step().getByRole("button", { name: "Remove the main league's draw" }));
    expect(link("Squadi").value).toBe("");
    expect(ids("Squadi")).toEqual(["", "", ""]);
    expect(step().queryByRole("button", { name: "Remove the main league's draw" })).toBeNull();
    expect((await saveEdit()).squadi).toEqual({});
  });

  it("two teams in the main league each need their link read before saving", async () => {
    await startCreate();
    paste("Squadi", SQ);
    await waitFor(() => expect(noteOf("Squadi")?.[0]).toBe(LEAGUE_READ_BACK));
    moreFor("the main league");
    fireEvent.click(step().getByRole("button", { name: "Add a second team" }));
    fireEvent.change(field("Squadi team label"), { target: { value: "McKay" } });
    fireEvent.change(field("Second Squadi team label"), { target: { value: "McKain" } });
    typeOut("Second Squadi", SQ.replace("divisionId=20001", "divisionId=20444"));
    goTo("Check and create");
    fireEvent.click(screen.getByRole("button", { name: "Create team" }));
    expect(screen.getByRole("alert").textContent).toBe(TWO_TEAMS_UNREAD);
    expect(TWO_TEAMS_UNREAD).toBe("With two teams in the main league, each one's link has to be read before saving: press Read link on each, or remove one.");
    expect(saves).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Go to Fixtures" }));
    // Either team can go: the one left is the main league's only one.
    fireEvent.click(step().getByRole("button", { name: "Remove the second team" }));
    expect(field("Squadi website link").value).toBe(SQ);
    expect(step().queryByLabelText("Squadi team label")).toBeNull();
    expect((await create()).squadi).toEqual({ competitionId: "777", divisionId: "20001", teamId: "300001", link: SQ });
  });

  it("with eight competitions, a club admin's Dribl link put over the main league's own leaves its link and draw as they were", async () => {
    await startEdit(CLUB);
    for (let n = 0; n < 7; n++) fireEvent.click(step().getByRole("button", { name: "Add a competition" }));
    paste("Squadi", DR);
    expect(noteOf("Squadi")).toEqual([DRIBL_IN_SEASON, "adm-msg warn", "status"]);
    expect(link("Squadi").value).toBe(SQ);
    // Nothing is changed (the rows added are empty): the main league and the
    // competitions stay as they are.
    expect(await saveEdit()).toEqual({ changedOnly: true, slug: "u8-blues" });
  });

  it("a club admin's link to another site added to a main league connected by hand keeps its draw", async () => {
    teams = [{ ...SAVED, squadi: { competitionId: "777", divisionId: "20001", teamId: 300001 } }];
    await startEdit(CLUB);
    expect(step().getByText(HAND_CONNECTED)).toBeTruthy();
    type("Squadi", OTHER_SITE);
    expect(step().queryByText(LINK_UNREAD)).toBeNull();
    const body = await saveEdit();
    expect(body.squadi).toMatchObject({ competitionId: "777", divisionId: "20001", link: OTHER_SITE });
    expect(String(body.squadi.teamId)).toBe("300001");
  });

  it("a club admin's Squadi link put over a main league connected by hand is the draw from then on: unread, it says so", async () => {
    teams = [{ ...SAVED, squadi: { competitionId: "777", divisionId: "20001", teamId: 300001, link: OTHER_SITE } }];
    await startEdit(CLUB);
    typeOut("Squadi", SQ.replace("divisionId=20001", "divisionId=20444"));
    expect(step().getByText(LINK_UNREAD)).toBeTruthy();
    expect((await saveEdit()).squadi).toMatchObject({ competitionId: "", divisionId: "", teamId: "" });
  });

  it("a club admin's new link typed into a competition takes its old draw away, so it says no games come in until it is read; the site's owner keeps theirs", async () => {
    const DR2 = DR.replace("season=AbCdEf1234", "season=NeWsEaSoN9");
    await startEdit(CLUB);
    typeOut("Winter League", DR2);
    expect(step().getByText(LINK_UNREAD)).toBeTruthy();
    expect((await saveEdit()).competitions).toEqual([{ id: "cdribl001", name: "Winter League", link: DR2 }]);
    cleanup(); saves = [];
    await startEdit(SUPER);
    typeOut("Winter League", DR2);
    expect(step().queryByText(LINK_UNREAD)).toBeNull();
    expect((await saveEdit()).competitions[0]).toMatchObject({ dribl: { url: REQUEST }, link: DR2 });
  });

  it("a club admin's Dribl draw whose games can't be read is kept as its link only, so it is flagged and nothing says games come in; the site's owner keeps the request", async () => {
    // Our first game's date isn't one the app can read: Dribl's answer isn't what the app expects.
    dribl.draw = { status: 200, json: { data: [game("g1", US, "Hilltop United U8", { date: "not a date" }), ...ONE_TEAM.slice(1)] } };
    await startCreate(CLUB);
    addCompetition("Cup");
    paste("Cup", DR);
    await waitFor(() => expect(noteOf("Cup")).toEqual([DRIBL_KEPT, "adm-msg warn", "status"]));
    goTo("Check and create");
    const fixtures = [...document.querySelectorAll(".adm-check-row")].find((r) => r.querySelector("dt").textContent === "Fixtures").querySelector("dd");
    expect(fixtures.textContent).toBe("Main league not added yetAlso CupNo games come in from Cup until its draw is connected.");
    expect((await create()).competitions).toEqual([{ name: "Cup", link: DR }]);
    cleanup(); saves = [];
    await startCreate(SUPER);
    addCompetition("Cup");
    paste("Cup", DR);
    await waitFor(() => expect(noteOf("Cup")?.[1]).toBe("adm-msg err"));
    expect((await create()).competitions[0]).toMatchObject({ dribl: { url: REQUEST }, link: DR });
  });

  it("two teams in the main league: the last step says when one isn't read yet, and one with no Squadi link to read is asked for its draw", async () => {
    await startCreate();
    paste("Squadi", SQ);
    await waitFor(() => expect(noteOf("Squadi")?.[0]).toBe(LEAGUE_READ_BACK));
    moreFor("the main league");
    fireEvent.click(step().getByRole("button", { name: "Add a second team" }));
    fireEvent.change(field("Squadi team label"), { target: { value: "McKay" } });
    fireEvent.change(field("Second Squadi team label"), { target: { value: "McKain" } });
    typeOut("Second Squadi", SQ.replace("divisionId=20001", "divisionId=20444"));
    goTo("Check and create");
    const fixtures = () => [...document.querySelectorAll(".adm-check-row")].find((r) => r.querySelector("dt").textContent === "Fixtures").querySelector("dd").textContent;
    expect(fixtures()).toBe("Main league: a team's link isn't read yet, so no games can be read from it");
    fireEvent.click(screen.getByRole("button", { name: "Create team" }));
    expect(screen.getByRole("alert").textContent).toBe(TWO_TEAMS_UNREAD);
    // A link to another site has nothing to read: not told to press Read link.
    goTo("Fixtures");
    type("Second Squadi", OTHER_SITE);
    expect(readButton("Second Squadi")).toBeNull();
    goTo("Check and create");
    const NOT_CONNECTED = "Main league: a team's draw isn't connected, so no games can be read from it";
    expect(fixtures()).toBe(NOT_CONNECTED);
    fireEvent.click(screen.getByRole("button", { name: "Create team" }));
    expect(screen.getByRole("alert").textContent).toBe(TWO_TEAMS_NO_DRAW);
    expect(TWO_TEAMS_NO_DRAW).toBe("With two teams in the main league, each one needs its draw: its team's Squadi fixtures link, read, or its competition ID, division ID and team ID.");
    // Nor is one with only some of its IDs.
    goTo("Fixtures");
    type("Second Squadi", "");
    setId("Second Squadi", "competition ID", "777");
    goTo("Check and create");
    expect(fixtures()).toBe(NOT_CONNECTED);
    fireEvent.click(screen.getByRole("button", { name: "Create team" }));
    expect(screen.getByRole("alert").textContent).toBe(TWO_TEAMS_NO_DRAW);
    expect(saves).toEqual([]);
  });

  it("a club admin, who has no ID boxes, is asked for each team's Squadi link, not its IDs", async () => {
    await startCreate(CLUB);
    paste("Squadi", SQ);
    await waitFor(() => expect(noteOf("Squadi")?.[0]).toBe(LEAGUE_READ_BACK));
    moreFor("the main league");
    fireEvent.click(step().getByRole("button", { name: "Add a second team" }));
    fireEvent.change(field("Squadi team label"), { target: { value: "McKay" } });
    fireEvent.change(field("Second Squadi team label"), { target: { value: "McKain" } });
    type("Second Squadi", OTHER_SITE);
    goTo("Check and create");
    fireEvent.click(screen.getByRole("button", { name: "Create team" }));
    expect(screen.getByRole("alert").textContent).toBe(TWO_TEAMS_NO_LINK);
    expect(TWO_TEAMS_NO_LINK).toBe("With two teams in the main league, each one needs its team's Squadi fixtures link, read: paste it into each, or remove one.");
    expect(saves).toEqual([]);
  });

  it("one main league with only some of its IDs is said to be missing some, not a link", async () => {
    await startCreate();
    setId("Squadi", "competition ID", "777");
    goTo("Check and create");
    const fixtures = [...document.querySelectorAll(".adm-check-row")].find((r) => r.querySelector("dt").textContent === "Fixtures").querySelector("dd");
    expect(fixtures.textContent).toBe("Main league's draw IDs aren't all there, so no games can be read from it yet");
  });

  it("a club admin's saved Dribl link that can't be read again keeps its draw, and says so rather than that it is unconnected", async () => {
    dribl.centre = new TypeError("Failed to fetch");
    await startEdit(CLUB);
    fireEvent.click(readButton("Winter League"));
    await waitFor(() => expect(noteOf("Winter League")).toEqual([DRIBL_NOT_REREAD, "adm-msg warn", "status"]));
    expect(DRIBL_NOT_REREAD).toBe("The link couldn't be read again just now. The draw already connected stays as it was, and its games still come in.");
    // Sent with a change to its name, it keeps its draw.
    fireEvent.change(field("Competition 1 name"), { target: { value: "Winter League 2031" } });
    expect((await saveEdit()).competitions[0]).toMatchObject({ name: "Winter League 2031", dribl: { url: REQUEST }, link: DR });
  });

  it("a competition removed takes its own open folds with it: the one below keeps its own", async () => {
    await startCreate();
    addCompetition("Alpha");
    addCompetition("Beta");
    moreFor("Alpha");
    const fold = (who) => step().getByRole("button", { name: `More options for ${who}` }).getAttribute("aria-expanded");
    expect([fold("Alpha"), fold("Beta")]).toEqual(["true", "false"]);
    fireEvent.click(step().getByRole("button", { name: "Remove Alpha" }));
    expect(field("Competition 1 name").value).toBe("Beta");
    expect(fold("Beta")).toBe("false");
  });

  it("a competition's format can be put back to the team's own, before or after it is confirmed", async () => {
    await startCreate();
    addCompetition("Cup");
    moreFor("Cup");
    fireEvent.click(step().getByRole("button", { name: "Set the format of Cup" }));
    fireEvent.click(step().getByRole("button", { name: "Plan Cup in the team's own format" }));
    expect(step().getByText("Not set: its games are planned in the team's own format.")).toBeTruthy();
    fireEvent.click(step().getByRole("button", { name: "Set the format of Cup" }));
    fireEvent.click(step().getByRole("button", { name: "Confirm how Cup is played" }));
    fireEvent.click(step().getByRole("button", { name: "Plan Cup in the team's own format" }));
    expect(step().getByText("Not set: its games are planned in the team's own format.")).toBeTruthy();
    expect((await create()).competitions).toEqual([{ name: "Cup" }]);
  });

  it("a format left unconfirmed in a shut fold: saving says so, and the fold opens again to answer it", async () => {
    await startCreate();
    addCompetition("Cup");
    moreFor("Cup");
    fireEvent.click(step().getByRole("button", { name: "Set the format of Cup" }));
    const more = () => step().getByRole("button", { name: "More options for Cup" });
    fireEvent.click(more()); // shut it with the format still to confirm
    expect(more().getAttribute("aria-expanded")).toBe("false");
    goTo("Check and create");
    fireEvent.click(screen.getByRole("button", { name: "Create team" }));
    expect(screen.getByRole("alert").textContent).toBe("Confirm how Cup is played (its match format) before saving.");
    fireEvent.click(screen.getByRole("button", { name: "Go to Fixtures" }));
    expect(more().getAttribute("aria-expanded")).toBe("true");
    // Shut again and saved again, it opens again.
    fireEvent.click(more());
    goTo("Check and create");
    fireEvent.click(screen.getByRole("button", { name: "Create team" }));
    goTo("Fixtures");
    expect(more().getAttribute("aria-expanded")).toBe("true");
    expect(saves).toEqual([]);
  });
});

describe("arrived — how much text one change to a box brought", () => {
  it("is a character for a letter typed, and the whole of a link pasted into an empty box", () => {
    expect(arrived("", "h")).toBe(1);
    expect(arrived("https://a.dribl.co", "https://a.dribl.com")).toBe(1);
    expect(arrived("", SQ)).toBe(SQ.length);
  });

  it("is only what is new when text is put into the middle, or replaces part of what was there", () => {
    expect(arrived("abcdef", "abcXYZdef")).toBe(3);
    expect(arrived("abc123def", "abcXYZ98def")).toBe(5);
    expect(arrived("teamId=300001", "teamId=300009")).toBe(1);
  });

  it("is nothing when text is taken away or nothing changed, and the new link when one replaces another", () => {
    expect(arrived("abcdef", "abc")).toBe(0);
    expect(arrived("abcdef", "abef")).toBe(0);
    expect(arrived(SQ, SQ)).toBe(0);
    expect(arrived("", "")).toBe(0);
    expect(arrived(DR, SQ)).toBeGreaterThan(40);
  });
});
