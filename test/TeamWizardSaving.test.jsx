// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, act } from "@testing-library/react";
import TeamWizard from "@/components/TeamWizard";

// The team form in club admin while its save is out, on a slow connection.
// What has been sent can't be taken back, so the form is locked until the
// answer comes: nothing typed meanwhile is lost when it closes, Cancel can't
// pretend to cancel, and no other team's form can be opened only for the first
// save's answer to close it. A failure unlocks the form as it was, and says so
// by its buttons. Every request but the team list is held until the test
// answers it. Everyone and everything is made up.
vi.mock("@/lib/logoFit", () => ({ fitLogo: vi.fn(), fileToDataUrl: vi.fn() }));

const OTTERS = { slug: "u9-otters", name: "Riverside U9 Otters", ageGroup: "U9", password: "otter-code-1", calendarKey: "k1", coachEmails: [], source: "stored" };
const ROVERS = { slug: "u10-rovers", name: "Riverside U10 Rovers", ageGroup: "U10", password: "rover-code-2", calendarKey: "k2", coachEmails: [], source: "stored" };

let teams, gates;
beforeEach(() => {
  teams = [OTTERS, ROVERS];
  gates = [];
  global.fetch = vi.fn((url, opts = {}) => {
    const method = opts.method || "GET";
    if (method === "GET") {
      if (/[?&]logo=/.test(String(url))) return Promise.resolve({ ok: true, json: async () => ({ logo: "" }) });
      return Promise.resolve({ ok: true, json: async () => ({ teams: JSON.parse(JSON.stringify(teams)) }) });
    }
    const body = JSON.parse(opts.body);
    return new Promise((resolve) => gates.push({
      method, body,
      answer: () => {
        if (method === "PATCH" && body.name) teams = teams.map((t) => (t.slug === body.slug ? { ...t, name: body.name } : t));
        resolve({ ok: true, json: async () => ({ ok: true }) });
      },
      fail: (error = "Couldn't save that team.") => resolve({ ok: false, status: 400, json: async () => ({ error }) })
    }));
  });
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const open = async () => { render(<TeamWizard />); await screen.findByText(OTTERS.name); };
const button = (name) => screen.getByRole("button", { name });
const off = (el) => el.matches(":disabled"); // disabled itself, or by the locked form around it
const nameBox = () => screen.getByLabelText("Team name");
const startSaving = async () => {
  await open();
  fireEvent.click(button(`Edit ${OTTERS.name}`));
  fireEvent.change(nameBox(), { target: { value: "Riverside U9 Otters Blue" } });
  fireEvent.click(button("Save changes"));
  await waitFor(() => expect(gates).toHaveLength(1));
};

describe("TeamWizard — the form while its save is out", () => {
  it("is locked: every field, Cancel and the save button wait, and the button says Saving…", async () => {
    await startSaving();
    expect(button("Saving…")).toBeTruthy();
    expect(off(button("Saving…"))).toBe(true);
    expect(off(button("Cancel"))).toBe(true);
    expect(off(nameBox())).toBe(true);
    expect(off(screen.getByLabelText("Team code"))).toBe(true);
    expect(off(button("Rotate calendar key"))).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("every team's Edit and Remove wait too, and are back once it is answered", async () => {
    await startSaving();
    for (const t of [OTTERS, ROVERS]) {
      expect(off(button(`Edit ${t.name}`))).toBe(true);
      expect(off(button(`Remove ${t.name}`))).toBe(true);
    }
    await act(async () => { gates[0].answer(); });
    await screen.findByRole("button", { name: "Add a team" });
    // The first team's row now has its new name.
    for (const name of ["Riverside U9 Otters Blue", ROVERS.name]) expect(off(button(`Edit ${name}`))).toBe(false);
  });

  it("Edit on another team does nothing meanwhile; once the save is answered, that team's form opens and stays open", async () => {
    await startSaving();
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    expect(nameBox().value).toBe("Riverside U9 Otters Blue"); // still the first form
    await act(async () => { gates[0].answer(); });
    await screen.findByRole("button", { name: "Add a team" });
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    fireEvent.change(nameBox(), { target: { value: "Riverside U10 Rovers Gold" } });
    await new Promise((r) => setTimeout(r, 200));
    // Nothing from the first save closes it.
    expect(nameBox().value).toBe("Riverside U10 Rovers Gold");
    expect(gates).toHaveLength(1);
  });

  it("Cancel does nothing while the save is out: the save goes on, and the form closes when it is kept", async () => {
    await startSaving();
    fireEvent.click(button("Cancel"));
    expect(nameBox().value).toBe("Riverside U9 Otters Blue");
    await act(async () => { gates[0].answer(); });
    await screen.findByRole("button", { name: "Add a team" });
    expect(screen.getByText("Riverside U9 Otters Blue")).toBeTruthy();
  });
});

describe("TeamWizard — a save that fails", () => {
  it("unlocks the form with everything as typed, and says why by its buttons", async () => {
    await startSaving();
    await act(async () => { gates[0].fail("That team code is already in use."); });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("That team code is already in use.");
    // By the buttons at the foot of the form, not at the top of the list.
    expect(alert.closest(".adm-wizard")).toBeTruthy();
    expect(alert.nextElementSibling?.classList.contains("adm-actions")).toBe(true);
    expect(nameBox().value).toBe("Riverside U9 Otters Blue");
    expect(off(nameBox())).toBe(false);
    expect(off(button("Cancel"))).toBe(false);
    expect(off(button("Save changes"))).toBe(false);
    // Fixed and saved again.
    fireEvent.change(screen.getByLabelText("Team code"), { target: { value: "otter-code-9" } });
    fireEvent.click(button("Save changes"));
    await waitFor(() => expect(gates).toHaveLength(2));
    expect(gates[1].body).toMatchObject({ slug: OTTERS.slug, name: "Riverside U9 Otters Blue", password: "otter-code-9" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("Cancel after a failure closes the form, and the failure goes with it", async () => {
    await startSaving();
    await act(async () => { gates[0].fail(); });
    await screen.findByRole("alert");
    fireEvent.click(button("Cancel"));
    expect(screen.queryByLabelText("Team name")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("one team's failure is not shown on the next team's form", async () => {
    await startSaving();
    await act(async () => { gates[0].fail(); });
    await screen.findByRole("alert");
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    expect(nameBox().value).toBe(ROVERS.name);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a failure with no form open is not shown on a new team's form", async () => {
    await open();
    fireEvent.click(button(`Remove ${ROVERS.name}`));
    await waitFor(() => expect(gates).toHaveLength(1));
    await act(async () => { gates[0].fail("Couldn't remove that team."); });
    await screen.findByRole("alert");
    fireEvent.click(button("Add a team"));
    expect(screen.getByLabelText("Team name").value).toBe("");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("with no form open, a failure is said at the top as before", async () => {
    await open();
    fireEvent.click(button(`Remove ${ROVERS.name}`));
    await waitFor(() => expect(gates).toHaveLength(1));
    await act(async () => { gates[0].fail("Couldn't remove that team."); });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Couldn't remove that team.");
    expect(alert.closest(".adm-wizard")).toBeNull();
  });
});

describe("TeamWizard — rotating the calendar key from the form", () => {
  it("the form stays open to type in, and its save button does not claim to be saving", async () => {
    await open();
    fireEvent.click(button(`Edit ${OTTERS.name}`));
    fireEvent.click(button("Rotate calendar key"));
    await waitFor(() => expect(gates).toHaveLength(1));
    expect(gates[0].body).toEqual({ slug: OTTERS.slug, rotateCalendarKey: true });
    expect(screen.queryByRole("button", { name: "Saving…" })).toBeNull();
    expect(off(button("Save changes"))).toBe(true); // one request at a time
    expect(off(nameBox())).toBe(false);
    expect(off(button("Cancel"))).toBe(false);
    await act(async () => { gates[0].answer(); });
    await waitFor(() => expect(off(button("Save changes"))).toBe(false));
  });
});
