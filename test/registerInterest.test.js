import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  interestEntry, emailSetting, interestEmail, emailInterest, interestCsv, whenRegistered,
  confirmSetting, confirmationEmail, confirmInterest
} from "@/lib/registerInterest";
import { forgetToken } from "@/lib/mail";

// Register interest on the public site (lib/registerInterest.js): what the form
// sends, made into an entry; the copy emailed; the spreadsheet the super admin
// downloads. Every name and address is made up.
const AT = new Date("2026-12-06T05:05:00.000Z"); // Sun 6 Dec, 3:05 pm in Brisbane
const FORM = { name: "Sam Walker", email: "sam@example.com", club: "Southbank United", role: "Coach", teams: "2–3", page: "coaches" };
const ENTRY = { at: AT.toISOString(), ...FORM };

describe("interestEntry", () => {
  it("keeps what the form sent, with when", () => {
    expect(interestEntry(FORM, AT)).toEqual({ entry: ENTRY });
  });

  it("makes each answer one plain line, and cuts the free text to a sensible length", () => {
    const { entry } = interestEntry({ ...FORM, name: "  Sam\r\nBcc: someone@example.com\t Walker ", club: "x".repeat(500), email: " sam@example.com " }, AT);
    expect(entry.name).toBe("Sam Bcc: someone@example.com Walker");
    expect(entry.club).toHaveLength(160);
    expect(entry.email).toBe("sam@example.com");
    expect(interestEntry({ ...FORM, name: "", club: undefined }, AT).entry).toMatchObject({ name: "", club: "" });
  });

  it("refuses an entry without a real email, or with a choice the form doesn't offer, or from a page that isn't there", () => {
    for (const email of ["", "sam", "sam@example", "sam @example.com", "a@b@c.com x"]) expect(interestEntry({ ...FORM, email }).error, email).toBe("email");
    expect(interestEntry({ ...FORM, role: "Referee" }).error).toBe("role");
    expect(interestEntry({ ...FORM, teams: "40" }).error).toBe("teams");
    expect(interestEntry({ ...FORM, page: "nowhere" }).error).toBe("page");
    for (const body of [null, "sam@example.com", [FORM], 7]) expect(interestEntry(body).error).toBe("bad");
  });

  it("takes every role and team count the pages offer", () => {
    for (const role of ["Coach", "Team manager", "Club admin", "Parent"]) expect(interestEntry({ ...FORM, role }).entry.role).toBe(role);
    for (const teams of ["1", "2–3", "4–5", "6 or more"]) expect(interestEntry({ ...FORM, teams }).entry.teams).toBe(teams);
    for (const page of ["overview", "clubs", "teams", "coaches", "managers", "parents", "players"]) expect(interestEntry({ ...FORM, page }).entry.page).toBe(page);
  });
});

describe("the team on an entry", () => {
  it("keeps a team found in the draws, or one described, and drops anything else in it", () => {
    const found = { found: true, name: "Seaside FC U9 Sharks", club: "Seaside FC", age: "U9", gender: "Girls", extra: "x" };
    expect(interestEntry({ ...FORM, team: found }, AT).entry.team).toEqual({ found: true, name: "Seaside FC U9 Sharks", club: "Seaside FC", age: "U9", gender: "Girls" });
    const told = { found: false, club: "Seaside FC", clubListed: true, age: "U10", gender: "Boys", division: "Not sure" };
    expect(interestEntry({ ...FORM, team: told }, AT).entry.team).toEqual(told);
    expect(interestEntry({ ...FORM, team: { ...told, age: "U40", gender: "Mixed", clubListed: "yes" } }, AT).entry.team).toEqual({ ...told, age: "", gender: "", clubListed: false });
  });

  it("leaves the team out when there's none, or nothing in it, and never refuses the entry for it", () => {
    for (const team of [undefined, null, "Seaside", [], { found: true }, { found: false }, { found: false, club: "  " }]) {
      const { entry, error } = interestEntry({ ...FORM, team }, AT);
      expect(error, JSON.stringify(team)).toBeUndefined();
      expect(entry, JSON.stringify(team)).toEqual(ENTRY);
    }
  });

  it("is in the emailed copy and the spreadsheet, but never in the confirmation", () => {
    const found = interestEntry({ ...FORM, team: { found: true, name: "Seaside FC U9 Sharks", club: "Seaside FC", age: "U9" } }, AT).entry;
    expect(interestEmail(found, {}).text).toContain("Team:  Seaside FC U9 Sharks (found on Squadi: U9)");
    const told = interestEntry({ ...FORM, team: { found: false, club: "Bayside", age: "U10", gender: "Girls", division: "Not sure" } }, AT).entry;
    expect(interestEmail(told, {}).text).toContain("Team:  Not found on Squadi: Bayside (club as typed, not found on Squadi), U10, Girls, division Not sure");
    expect(interestCsv([told]).split("\r\n")[1]).toMatch(/,"Not found on Squadi: Bayside \(club as typed, not found on Squadi\), U10, Girls, division Not sure"$/);
    expect(confirmationEmail(found, {}).text).not.toMatch(/Seaside|Sharks/);
  });
});

describe("the emailed copy", () => {
  const ON = { RESEND_API_KEY: "re_test", REGISTER_INTEREST_EMAILS: "owner@example.com, helper@example.com", NOTIFY_FROM: "FootballMGR <hello@example.com>" };

  it("goes only when there's somewhere to send it and the key to send it with", () => {
    expect(emailSetting(ON)).toEqual({ on: true, to: ["owner@example.com", "helper@example.com"] });
    expect(emailSetting({ ...ON, REGISTER_INTEREST_EMAILS: " , " }).on).toBe(false);
    expect(emailSetting({ ...ON, RESEND_API_KEY: "" }).on).toBe(false);
  });

  it("says who, from which page and when, in Brisbane", () => {
    const { subject, text } = interestEmail(ENTRY, ON);
    expect(subject).toBe("Register interest: Sam Walker · Coach · 2–3 teams");
    expect(text).toContain("Name:  Sam Walker\nEmail: sam@example.com\nClub:  Southbank United\nRole:  Coach\nTeams: 2–3\nTeam:  (not given)\nPage:  /for/coaches (Coaches · FootballMGR)\nWhen:  Sun 6 Dec 2026, 3:05 pm (Brisbane)");
    expect(interestEmail({ ...ENTRY, name: "", teams: "1", page: "overview" }, ON).subject).toBe("Register interest: sam@example.com · Coach · 1 team");
  });

  it("from a development site, says so", () => {
    const { subject, text } = interestEmail(ENTRY, { ...ON, APP_ENV: "development" });
    expect(subject.startsWith("[Development site] Register interest:")).toBe(true);
    expect(text).toMatch(/DEVELOPMENT site/);
  });

  it("is sent through Resend to the people listed, with a reply going to the person who registered", async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true }));
    expect(await emailInterest(ENTRY, ON, fetchImpl)).toBe("emailed");
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.headers.Authorization).toBe("Bearer re_test");
    expect(JSON.parse(init.body)).toMatchObject({ from: "FootballMGR <hello@example.com>", to: ["owner@example.com", "helper@example.com"], reply_to: "sam@example.com", subject: "Register interest: Sam Walker · Coach · 2–3 teams" });
    expect(await emailInterest(ENTRY, ON, async () => ({ ok: false, status: 422 }))).toBe("email failed (422)");
    const never = vi.fn();
    expect(await emailInterest(ENTRY, {}, never)).toBe("email not configured");
    expect(never).not.toHaveBeenCalled();
  });
});

describe("the confirmation to the person who registered", () => {
  const ON = { RESEND_API_KEY: "re_test", REGISTER_INTEREST_FROM: "FootballMGR <hello@example.com>" };

  it("needs the key and a sender of our own: REGISTER_INTEREST_FROM, else the change emails' NOTIFY_FROM", () => {
    expect(confirmSetting(ON)).toEqual({ on: true, from: "FootballMGR <hello@example.com>", replyTo: "" });
    expect(confirmSetting({ RESEND_API_KEY: "re_test", NOTIFY_FROM: "Team <team@example.com>" }).from).toBe("Team <team@example.com>");
    expect(confirmSetting({ ...ON, NOTIFY_FROM: "Team <team@example.com>" }).from).toBe("FootballMGR <hello@example.com>");
    expect(confirmSetting({ ...ON, REGISTER_INTEREST_REPLY_TO: " owner@example.com " }).replyTo).toBe("owner@example.com");
    expect(confirmSetting({ RESEND_API_KEY: "re_test" }).on).toBe(false);
    expect(confirmSetting({ REGISTER_INTEREST_FROM: "FootballMGR <hello@example.com>" }).on).toBe(false);
  });

  it("says it went through, there's no need to register again, and what they picked", () => {
    const { subject, text } = confirmationEmail(ENTRY, ON);
    expect(subject).toBe("You're on the list for FootballMGR");
    expect(text).toBe([
      "Thanks for registering your interest in FootballMGR. You're on the list, so there's no need to register again.",
      "",
      "We'll be in touch when FootballMGR opens to new teams, and we'll only use your email for that.",
      "",
      "You registered as: Coach, 2–3 teams.",
      "",
      "Didn't register? Someone may have typed your address by mistake. Reply to this email and we'll take it off the list.",
      "",
      "FootballMGR",
      "https://www.footballmgr.au"
    ].join("\n"));
    expect(confirmationEmail({ ...ENTRY, page: "clubs", role: "Club admin", teams: "1" }, ON).text).toContain("opens to new clubs, and");
    expect(confirmationEmail({ ...ENTRY, page: "clubs", role: "Club admin", teams: "1" }, ON).text).toContain("You registered as: Club admin, 1 team.");
  });

  it("never carries anything typed into the form, as anyone can type anyone's address there", () => {
    const typed = { ...ENTRY, name: "Win a prize at spam.example", club: "Click http://spam.example now" };
    const { subject, text } = confirmationEmail(typed, ON);
    for (const words of ["spam.example", "Win a prize", "Click", "Sam Walker", "Southbank"]) expect(subject + text, words).not.toContain(words);
  });

  it("from a development site, says so", () => {
    expect(confirmationEmail(ENTRY, { ...ON, APP_ENV: "development" }).subject).toBe("[Development site] You're on the list for FootballMGR");
  });

  it("goes through Resend to the person who registered alone, with replies to REGISTER_INTEREST_REPLY_TO when it's set", async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true }));
    expect(await confirmInterest(ENTRY, ON, fetchImpl)).toBe("confirmed");
    const sent = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(sent).toEqual({ from: "FootballMGR <hello@example.com>", to: ["sam@example.com"], subject: "You're on the list for FootballMGR", text: expect.any(String) });
    await confirmInterest(ENTRY, { ...ON, REGISTER_INTEREST_REPLY_TO: "owner@example.com" }, fetchImpl);
    expect(JSON.parse(fetchImpl.mock.calls[1][1].body).reply_to).toBe("owner@example.com");
    expect(await confirmInterest(ENTRY, ON, async () => ({ ok: false, status: 403 }))).toBe("confirmation failed (403)");
    const never = vi.fn();
    expect(await confirmInterest(ENTRY, { RESEND_API_KEY: "re_test" }, never)).toBe("confirmation not configured");
    expect(never).not.toHaveBeenCalled();
  });
});

describe("the copy and the confirmation through Microsoft 365", () => {
  const MS = { M365_TENANT_ID: "tenant-1111", M365_CLIENT_ID: "client-2222", M365_CLIENT_SECRET: "secret-3333", M365_MAILBOX: "hello@example.com" };
  // Microsoft's stand-in: a token, then Graph accepting each email.
  const microsoft = (token = { ok: true, status: 200, body: { access_token: "token-1", expires_in: 3600 } }) => vi.fn(async (url) =>
    String(url).startsWith("https://login.microsoftonline.com/")
      ? { ok: token.ok, status: token.status, json: async () => token.body }
      : { ok: true, status: 202, json: async () => ({}) });
  const sent = (f) => f.mock.calls.filter(([url]) => String(url).startsWith("https://graph.microsoft.com/")).map(([url, init]) => [url, JSON.parse(init.body).message]);
  beforeEach(() => { forgetToken(); vi.spyOn(console, "warn").mockImplementation(() => {}); });
  afterEach(() => { vi.restoreAllMocks(); });

  it("need no Resend key or sender: both come from FootballMGR's mailbox", () => {
    expect(emailSetting({ ...MS, REGISTER_INTEREST_EMAILS: "owner@example.com" })).toEqual({ on: true, to: ["owner@example.com"] });
    expect(confirmSetting(MS)).toEqual({ on: true, from: "hello@example.com", replyTo: "" });
    expect(confirmSetting({ ...MS, REGISTER_INTEREST_FROM: "Other <other@example.com>", REGISTER_INTEREST_REPLY_TO: "owner@example.com" })).toEqual({ on: true, from: "hello@example.com", replyTo: "owner@example.com" });
    expect(emailSetting({ ...MS, M365_CLIENT_SECRET: "", REGISTER_INTEREST_EMAILS: "owner@example.com" }).on).toBe(false);
  });

  it("go through Graph from the mailbox: the copy to the people listed, the confirmation to the person who registered", async () => {
    const f = microsoft();
    expect(await emailInterest(ENTRY, { ...MS, REGISTER_INTEREST_EMAILS: "owner@example.com" }, f)).toBe("emailed");
    expect(await confirmInterest(ENTRY, { ...MS, REGISTER_INTEREST_REPLY_TO: "owner@example.com" }, f)).toBe("confirmed");
    const [copy, confirmation] = sent(f);
    expect(copy[0]).toBe("https://graph.microsoft.com/v1.0/users/hello%40example.com/sendMail");
    expect(copy[1]).toMatchObject({
      subject: "Register interest: Sam Walker · Coach · 2–3 teams",
      toRecipients: [{ emailAddress: { address: "owner@example.com" } }],
      replyTo: [{ emailAddress: { address: "sam@example.com" } }]
    });
    expect(confirmation[1]).toMatchObject({
      subject: "You're on the list for FootballMGR",
      toRecipients: [{ emailAddress: { address: "sam@example.com" } }],
      replyTo: [{ emailAddress: { address: "owner@example.com" } }]
    });
    expect(f.mock.calls.filter(([url]) => String(url).startsWith("https://api.resend.com"))).toHaveLength(0);
  });

  it("say what went wrong when Microsoft won't let the app in", async () => {
    const f = microsoft({ ok: false, status: 400, body: { error: "invalid_client" } });
    expect(await emailInterest(ENTRY, { ...MS, REGISTER_INTEREST_EMAILS: "owner@example.com" }, f)).toBe("email failed (sign-in 400)");
    expect(await confirmInterest(ENTRY, MS, f)).toBe("confirmation failed (sign-in 400)");
    expect(sent(f)).toHaveLength(0);
  });
});

describe("the spreadsheet", () => {
  it("has a row per entry, newest first, with when in Brisbane and the page's address", () => {
    const later = { ...ENTRY, at: "2026-12-06T23:30:00.000Z", name: "Kim, the manager", club: 'The "Reds"', page: "overview", role: "Team manager" };
    expect(interestCsv([later, ENTRY])).toBe(
      "When (Brisbane),Name,Email,Club,Role,Teams,Page,Team\r\n" +
      '2026-12-07 09:30,"Kim, the manager",sam@example.com,"The ""Reds""",Team manager,2–3,/,\r\n' +
      "2026-12-06 15:05,Sam Walker,sam@example.com,Southbank United,Coach,2–3,/for/coaches,\r\n"
    );
  });

  it("shows a typed formula as typed, never working it out", () => {
    const rows = interestCsv([{ ...ENTRY, name: "=HYPERLINK(\"http://x\")", club: "+61 400", email: "@x" }]).split("\r\n")[1];
    expect(rows).toBe('2026-12-06 15:05,"\'=HYPERLINK(""http://x"")",\'@x,\'+61 400,Coach,2–3,/for/coaches,');
  });

  it("is just its heading with no entries yet", () => {
    expect(interestCsv([])).toBe("When (Brisbane),Name,Email,Club,Role,Teams,Page,Team\r\n");
  });
});

describe("whenRegistered", () => {
  it("is the day and time in Brisbane, or nothing for a time that isn't one", () => {
    expect(whenRegistered(AT.toISOString())).toBe("Sun 6 Dec 2026, 3:05 pm");
    expect(whenRegistered("not a time")).toBe("");
  });
});
