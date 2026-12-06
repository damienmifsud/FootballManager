import { describe, it, expect, vi } from "vitest";
import {
  interestEntry, emailSetting, interestEmail, emailInterest, interestCsv, whenRegistered,
  confirmSetting, confirmationEmail, confirmInterest
} from "@/lib/registerInterest";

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
    expect(text).toContain("Name:  Sam Walker\nEmail: sam@example.com\nClub:  Southbank United\nRole:  Coach\nTeams: 2–3\nPage:  /for/coaches (Coaches · FootballMGR)\nWhen:  Sun 6 Dec 2026, 3:05 pm (Brisbane)");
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

describe("the spreadsheet", () => {
  it("has a row per entry, newest first, with when in Brisbane and the page's address", () => {
    const later = { ...ENTRY, at: "2026-12-06T23:30:00.000Z", name: "Kim, the manager", club: 'The "Reds"', page: "overview", role: "Team manager" };
    expect(interestCsv([later, ENTRY])).toBe(
      "When (Brisbane),Name,Email,Club,Role,Teams,Page\r\n" +
      '2026-12-07 09:30,"Kim, the manager",sam@example.com,"The ""Reds""",Team manager,2–3,/\r\n' +
      "2026-12-06 15:05,Sam Walker,sam@example.com,Southbank United,Coach,2–3,/for/coaches\r\n"
    );
  });

  it("shows a typed formula as typed, never working it out", () => {
    const rows = interestCsv([{ ...ENTRY, name: "=HYPERLINK(\"http://x\")", club: "+61 400", email: "@x" }]).split("\r\n")[1];
    expect(rows).toBe('2026-12-06 15:05,"\'=HYPERLINK(""http://x"")",\'@x,\'+61 400,Coach,2–3,/for/coaches');
  });

  it("is just its heading with no entries yet", () => {
    expect(interestCsv([])).toBe("When (Brisbane),Name,Email,Club,Role,Teams,Page\r\n");
  });
});

describe("whenRegistered", () => {
  it("is the day and time in Brisbane, or nothing for a time that isn't one", () => {
    expect(whenRegistered(AT.toISOString())).toBe("Sun 6 Dec 2026, 3:05 pm");
    expect(whenRegistered("not a time")).toBe("");
  });
});
