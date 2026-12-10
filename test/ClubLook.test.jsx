// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import ClubLook from "@/components/ClubLook";

// Club admin's "Club logo and kit": one logo and two kit colours, saved for
// every team of the club. Every name is made up.
const CLUBS = () => [
  { club: "Hilltop FC", name: "Hilltop FC", teams: 1, logo: "", logoFill: 1, logoSite: "", kit: { home: "green" }, mixed: false },
  { club: "Riverside FC", name: "Riverside FC", teams: 3, logo: "", logoFill: 1, logoSite: "", kit: { home: "sky", away: "navy" }, mixed: true }
];
let clubs, posts;
beforeEach(() => {
  clubs = CLUBS(); posts = [];
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    if (!String(url).includes("/api/club-look")) return { ok: false, json: async () => ({}) };
    if (init?.method === "POST") { posts.push(JSON.parse(init.body)); return { ok: true, json: async () => ({ ok: true, teams: 3 }) }; }
    return { ok: true, json: async () => ({ clubs }) };
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Club logo and kit", () => {
  it("shows the club's colours, and saves a changed one for every team of the club chosen", async () => {
    render(<ClubLook />);
    expect(await screen.findByRole("heading", { name: "Club logo and kit" })).toBeTruthy();
    const club = await screen.findByLabelText("Club");
    expect(club.value).toBe("Hilltop FC");
    fireEvent.change(club, { target: { value: "Riverside FC" } });
    expect(screen.getByText(/don't all have the same logo and colours yet/)).toBeTruthy();
    const home = screen.getByRole("group", { name: "Home kit colour" });
    expect(home.querySelector('[aria-pressed="true"]').getAttribute("aria-label")).toBe("sky blue");
    fireEvent.click(home.querySelector('[aria-label="white"]'));
    fireEvent.click(screen.getByRole("button", { name: "Save for all 3 teams" }));
    await waitFor(() => expect(posts.length).toBe(1));
    expect(posts[0]).toMatchObject({ club: "Riverside FC", logo: "", kit: { home: "white", away: "navy" } });
    expect(await screen.findByText("Saved for all 3 teams.")).toBeTruthy();
    expect(screen.getByLabelText("Club").value).toBe("Riverside FC");
  });

  it("one club needs no choosing, and a save that fails says so", async () => {
    clubs = [CLUBS()[0]];
    render(<ClubLook />);
    const save = await screen.findByRole("button", { name: "Save for its 1 team" });
    expect(screen.queryByLabelText("Club")).toBeNull();
    fetch.mockImplementation(async (url, init) => (init?.method === "POST" ? { ok: false, json: async () => ({ error: "No such club." }) } : { ok: true, json: async () => ({ clubs }) }));
    fireEvent.click(save);
    expect((await screen.findByRole("alert")).textContent).toBe("No such club.");
  });
});
