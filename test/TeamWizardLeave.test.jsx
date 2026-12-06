// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, act } from "@testing-library/react";
import TeamWizard from "@/components/TeamWizard";

// Leaving the team form in Club admin with changes in it. Edit on another team
// (or on the same team, which starts the form again) and Open (which leaves the
// page) would throw away what has been typed, so they ask first; with nothing
// changed they don't. The team's own logo arriving after the form opens is not
// a change. Cancel is the button for throwing it away, and does not ask.
// Everyone and everything is made up.
const { fitLogo, fileToDataUrl } = vi.hoisted(() => ({ fitLogo: vi.fn(), fileToDataUrl: vi.fn() }));
vi.mock("@/lib/logoFit", () => ({ fitLogo, fileToDataUrl }));
const FITTED = "data:image/png;base64,Zml0dGVk";
const OWN_LOGO = "data:image/png;base64,b3du";

const OTTERS = { slug: "u9-otters", name: "Riverside U9 Otters", ageGroup: "U9", password: "otter-code-1", calendarKey: "k1", coachEmails: [], source: "stored", hasLogo: true };
const ROVERS = { slug: "u10-rovers", name: "Riverside U10 Rovers", ageGroup: "U10", password: "rover-code-2", calendarKey: "k2", coachEmails: [], source: "stored" };

let saves;
beforeEach(() => {
  saves = [];
  fileToDataUrl.mockImplementation(async () => "data:image/jpeg;base64,cGljdHVyZQ==");
  fitLogo.mockImplementation(async () => FITTED);
  global.fetch = vi.fn((url, opts = {}) => {
    const method = opts.method || "GET";
    if (method === "GET") {
      // ?logo=<slug>: the team's own logo, fetched once its form is open.
      if (/[?&]logo=/.test(String(url))) return Promise.resolve({ ok: true, json: async () => ({ logo: OWN_LOGO }) });
      return Promise.resolve({ ok: true, json: async () => ({ teams: [OTTERS, ROVERS] }) });
    }
    return new Promise((resolve) => saves.push({ body: JSON.parse(opts.body), fail: () => resolve({ ok: false, status: 400, json: async () => ({ error: "Couldn't save that team." }) }) }));
  });
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); document.cookie = "team_slug=; path=/; max-age=0"; });

const open = async () => { render(<TeamWizard />); await screen.findByText(OTTERS.name); };
const button = (name) => screen.getByRole("button", { name });
const nameBox = () => screen.getByLabelText("Team name");
// Edit the Otters, and wait for their own logo to arrive in the form.
const editOtters = async () => {
  fireEvent.click(button(`Edit ${OTTERS.name}`));
  await waitFor(() => expect(document.querySelector(".lp-crest.lp-lg").getAttribute("src")).toBe(OWN_LOGO));
};
const asked = () => window.confirm.mock.calls.map((c) => c[0]);

describe("TeamWizard — leaving a form with changes in it", () => {
  it("with nothing changed, Edit on another team opens it without asking, though the team's own logo arrived meanwhile", async () => {
    await open();
    await editOtters();
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    expect(asked()).toEqual([]);
    expect(nameBox().value).toBe(ROVERS.name);
  });

  it("with a change, Edit on another team asks first; Cancel keeps the form as typed", async () => {
    await open();
    await editOtters();
    fireEvent.change(nameBox(), { target: { value: "Riverside U9 Otters Blue" } });
    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    expect(asked()).toEqual([`Discard your changes to ${OTTERS.name}?\n\nOK: discard them and edit ${ROVERS.name}.\nCancel: keep editing.`]);
    expect(nameBox().value).toBe("Riverside U9 Otters Blue");
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe(`Edit ${OTTERS.name}`);
  });

  it("OK discards the changes and opens the other team", async () => {
    await open();
    await editOtters();
    fireEvent.click(screen.getByRole("button", { name: "U10" }));
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    expect(asked()).toHaveLength(1);
    expect(nameBox().value).toBe(ROVERS.name);
  });

  it("a change undone is no change: nothing is asked", async () => {
    await open();
    await editOtters();
    fireEvent.change(nameBox(), { target: { value: "Riverside U9 Otters Blue" } });
    fireEvent.change(nameBox(), { target: { value: OTTERS.name } });
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    expect(asked()).toEqual([]);
  });

  it("a logo chosen in the form is a change", async () => {
    await open();
    await editOtters();
    fireEvent.change(document.querySelector(".lp input[type=file]"), { target: { files: [new File(["x"], "crest.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => expect(document.querySelector(".lp-crest.lp-lg").getAttribute("src")).toBe(FITTED));
    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    expect(asked()).toHaveLength(1);
    expect(nameBox().value).toBe(OTTERS.name);
  });

  it("Edit on the same team asks before starting again from what is saved", async () => {
    await open();
    await editOtters();
    fireEvent.change(nameBox(), { target: { value: "Riverside U9 Otters Blue" } });
    fireEvent.click(button(`Edit ${OTTERS.name}`));
    expect(asked()).toEqual([`Discard your changes to ${OTTERS.name}?\n\nOK: discard them and start again from what is saved.\nCancel: keep editing.`]);
    expect(nameBox().value).toBe(OTTERS.name);
  });

  it("Open asks too: Cancel stays on the form, OK goes to the team", async () => {
    await open();
    await editOtters();
    fireEvent.change(nameBox(), { target: { value: "Riverside U9 Otters Blue" } });
    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(button(`Open ${ROVERS.name}`));
    expect(asked()).toEqual([`Discard your changes to ${OTTERS.name}?\n\nOK: discard them and open ${ROVERS.name}.\nCancel: keep editing.`]);
    expect(document.cookie).not.toContain("team_slug=");
    expect(nameBox().value).toBe("Riverside U9 Otters Blue");
    fireEvent.click(button(`Open ${ROVERS.name}`));
    expect(document.cookie).toContain(`team_slug=${ROVERS.slug}`);
  });

  it("with no form open, or nothing changed, Open does not ask", async () => {
    await open();
    fireEvent.click(button(`Open ${ROVERS.name}`));
    await editOtters();
    fireEvent.click(button(`Open ${ROVERS.name}`));
    expect(asked()).toEqual([]);
  });

  it("a new team's form names what would be lost", async () => {
    await open();
    fireEvent.click(button("Add a team"));
    fireEvent.click(button(`Edit ${OTTERS.name}`)); // nothing typed: no question
    expect(asked()).toEqual([]);
    fireEvent.click(button("Cancel"));
    fireEvent.click(button("Add a team"));
    fireEvent.change(nameBox(), { target: { value: "Riverside U8 Kingfishers" } });
    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(button(`Edit ${OTTERS.name}`));
    expect(asked()).toEqual([`Discard the new team you started (Riverside U8 Kingfishers)?\n\nOK: discard them and edit ${OTTERS.name}.\nCancel: keep editing.`]);
    expect(nameBox().value).toBe("Riverside U8 Kingfishers");
  });

  it("after a failed save, what was typed is still unsaved, so Edit asks", async () => {
    await open();
    await editOtters();
    fireEvent.change(nameBox(), { target: { value: "Riverside U9 Otters Blue" } });
    fireEvent.click(button("Save changes"));
    await waitFor(() => expect(saves).toHaveLength(1));
    await act(async () => { saves[0].fail(); });
    await screen.findByRole("alert");
    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    expect(asked()).toHaveLength(1);
    expect(nameBox().value).toBe("Riverside U9 Otters Blue");
  });

  it("Cancel throws the changes away without asking", async () => {
    await open();
    await editOtters();
    fireEvent.change(nameBox(), { target: { value: "Riverside U9 Otters Blue" } });
    fireEvent.click(button("Cancel"));
    expect(asked()).toEqual([]);
    expect(screen.queryByLabelText("Team name")).toBeNull();
  });
});
