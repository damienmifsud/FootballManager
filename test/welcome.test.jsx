// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import Welcome, { CLUB_SITES } from "@/components/Welcome";
import { CLUBS } from "@/lib/clubs";

// FootballMGR's page about the service (www.footballmgr.au, and /welcome on
// any address). Open to anyone, so it carries no team's data: what the
// service is, the way to sign in, and the clubs' own hubs.
afterEach(cleanup);

describe("the page about the service", () => {
  it("says what FootballMGR is, with the mark and no team's crest at the top", () => {
    const { container } = render(<Welcome />);
    expect(screen.getByRole("heading", { level: 1, name: "FootballMGR" })).toBeTruthy();
    expect(screen.getByText("The team hub for community football clubs")).toBeTruthy();
    expect(container.querySelector(".auth-head .wel-mark svg path")).toBeTruthy();
    expect(container.querySelector(".auth-head img")).toBeNull();
  });

  // Sign-in starts at this address's own /login: on www it is www's, on a
  // development site that site's. It finishes at the club's address.
  it("Sign in goes to this address's own sign-in page", () => {
    render(<Welcome />);
    const signIn = screen.getByRole("link", { name: "Sign in" });
    expect(signIn.getAttribute("href")).toBe("/login");
  });

  it("lists what's in it, in sentence case and without emoji", () => {
    render(<Welcome />);
    const titles = ["Fixtures and results", "In or out", "Duties", "Your own calendar", "Ask", "On your phone"];
    for (const t of titles) expect(screen.getByText(t)).toBeTruthy();
    const text = document.body.textContent;
    expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it("links each club with a site of its own to its hub, named as that site names itself", () => {
    expect(CLUB_SITES).toEqual(CLUBS.filter((c) => c.site).map((c) => ({ key: c.key, name: c.name + " Team Hub", crest: c.crest, address: c.site + ".footballmgr.au" })));
    expect(CLUB_SITES.map((c) => c.address)).toContain("olympicfc.footballmgr.au");
    render(<Welcome />);
    const olympic = screen.getByRole("link", { name: /Olympic FC Team Hub/ });
    expect(olympic.getAttribute("href")).toBe("https://olympicfc.footballmgr.au/");
    expect(within(olympic).getByText("olympicfc.footballmgr.au")).toBeTruthy();
    expect(olympic.querySelector("img").getAttribute("alt")).toBe("");
  });

  it("every link is to sign-in or a club's hub: nothing else to follow", () => {
    const { container } = render(<Welcome />);
    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/login", ...CLUB_SITES.map((c) => "https://" + c.address + "/")]);
  });
});
