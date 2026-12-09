// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@testing-library/react";
import fs from "fs";
import path from "path";
import ClubPlans from "@/components/ClubPlans";
import { indexEntryOf, sanitizePlan, PLAN_FORMAT } from "@/lib/sessionPlan";

// Session plans at /admin (components/ClubPlans.jsx): whoever looks after the
// club's plans lists them, hides one from coaches, shows it again and deletes.
const WEEK1 = JSON.parse(fs.readFileSync(path.join(process.cwd(), "lib", "sessionPlans", "session-plan-cycle1-week1.json"), "utf8"));
const WEEK2 = JSON.parse(fs.readFileSync(path.join(process.cwd(), "lib", "sessionPlans", "session-plan-cycle1-week2.json"), "utf8"));
const REF = sanitizePlan({ format: PLAN_FORMAT, version: 1, title: "My rondo sheet", reference: true, source: { file: "r.pdf", pages: 2 }, focus: {} });
const rowsNow = () => [
  indexEntryOf("p00000000000b", WEEK2, { addedBy: "td@club.com", addedAt: 2 }),
  { ...indexEntryOf("p00000000000a", WEEK1, { addedBy: "td@club.com", addedAt: 1 }), hidden: true },
  indexEntryOf("p00000000000c", REF, { addedBy: "coach@a.com", addedAt: 3, owner: "coach" })
];
const json = (body, ok = true, status = ok ? 200 : 500) => Promise.resolve({ ok, status, json: async () => body });
const writes = () => fetch.mock.calls.filter((c) => c[1]?.method).map((c) => [c[1].method, String(c[0]), c[1].body ? JSON.parse(c[1].body) : null]);

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn((url, init) => (init?.method ? json({ ok: true }) : json({ plans: rowsNow(), manage: true }))));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const section = (name) => within(screen.getByRole("region", { name }));
const titles = (name) => [...screen.getByRole("region", { name }).querySelectorAll(".adm-row-main")].map((e) => e.firstChild.textContent + (e.textContent.includes("(hidden)") ? " (hidden)" : ""));

describe("ClubPlans", () => {
  it("lists the club's plans by week, hidden ones marked, and coaches' own apart", async () => {
    render(<ClubPlans />);
    await screen.findByText("Cycle 1 · Week 2");
    expect(fetch.mock.calls[0][0]).toBe("/api/session-plan?manage=1");
    expect(titles("The club's session plans")).toEqual(["Cycle 1 · Week 1 (hidden)", "Cycle 1 · Week 2"]);
    expect(titles("Coaches' own")).toEqual(["My rondo sheet"]);
    expect(section("Coaches' own").getByText(/added by coach@a.com/)).toBeTruthy();
  });

  it("Add plan never does nothing: it says what is missing", async () => {
    render(<ClubPlans />);
    fireEvent.click(await screen.findByRole("button", { name: "Add plan" }));
    expect(screen.getByRole("alert").textContent).toBe("Choose the plan's PDF first.");
    fireEvent.change(screen.getByLabelText("Plan PDF"), { target: { files: [{ name: "Under 9 skills night.pdf" }] } });
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Add plan" }));
    expect(screen.getByRole("alert").textContent).toMatch(/^The site doesn't have the data for this PDF yet\. Choose “Read the plan from this PDF”, or its data file\./);
    expect(writes()).toEqual([]);
  });

  it("a plan the site knows needs only its PDF: the data is found by the PDF's name", async () => {
    render(<ClubPlans />);
    await screen.findByText("Cycle 1 · Week 2");
    fireEvent.change(screen.getByLabelText("Plan PDF"), { target: { files: [{ name: "Cycle 1 Week 3 Session Plans (1).pdf" }] } });
    expect(await screen.findByRole("button", { name: "Add Cycle 1 · Week 3" })).toBeTruthy();
    expect(screen.getByText("The site has the data for Cycle 1 · Week 3, so no data file is needed.")).toBeTruthy();
  });

  it("hides a plan from coaches and shows it again, without deleting it", async () => {
    render(<ClubPlans />);
    fireEvent.click(await screen.findByRole("button", { name: "Hide Cycle 1 · Week 2" }));
    expect((await screen.findByRole("status")).textContent).toContain("Cycle 1 · Week 2 is hidden from coaches.");
    fireEvent.click(screen.getByRole("button", { name: "Show Cycle 1 · Week 1" }));
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()).toEqual([
      ["POST", "/api/session-plan", { action: "hide", id: "p00000000000b" }],
      ["POST", "/api/session-plan", { action: "show", id: "p00000000000a" }]
    ]);
  });

  it("deleting asks first", async () => {
    render(<ClubPlans />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete Cycle 1 · Week 2" }));
    expect(writes()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete Cycle 1 · Week 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete for every team" }));
    expect((await screen.findByRole("status")).textContent).toBe("Cycle 1 · Week 2 is deleted.");
    expect(writes()).toEqual([["DELETE", "/api/session-plan?id=p00000000000b", null]]);
  });

  it("says why when it is refused", async () => {
    fetch.mockImplementation(() => json({ error: "Only a club admin can change the club's plans." }, false, 403));
    render(<ClubPlans />);
    expect((await screen.findByRole("alert")).textContent).toBe("Only a club admin can change the club's plans.");
  });
});
