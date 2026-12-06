// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, act } from "@testing-library/react";
import TeamWizard from "@/components/TeamWizard";

// The team form in club admin while its save is out, on a slow connection.
// What has been sent can't be taken back, so the form is locked until the
// answer comes: nothing typed meanwhile is lost when it closes, Cancel can't
// pretend to cancel, and no other team's form can be opened only for the first
// save's answer to close it. A failure unlocks the form as it was, and says so
// by its buttons. Every save, removal and key rotation is held until the test
// answers it; the team list is read at once unless a test holds it too.
// Everyone and everything is made up.
const { fitLogo, fileToDataUrl } = vi.hoisted(() => ({ fitLogo: vi.fn(), fileToDataUrl: vi.fn() }));
vi.mock("@/lib/logoFit", () => ({ fitLogo, fileToDataUrl }));
const FITTED = "data:image/png;base64,Zml0dGVk";

const OTTERS = { slug: "u9-otters", name: "Riverside U9 Otters", ageGroup: "U9", password: "otter-code-1", calendarKey: "k1", coachEmails: [], source: "stored" };
const ROVERS = { slug: "u10-rovers", name: "Riverside U10 Rovers", ageGroup: "U10", password: "rover-code-2", calendarKey: "k2", coachEmails: [], source: "stored" };

let teams, gates, holdList, lists, fits, siteReads;
beforeEach(() => {
  teams = [OTTERS, ROVERS];
  gates = [];
  holdList = false; // true: the next reads of the team list wait in `lists` until released
  lists = [];
  fits = []; // pictures being fitted, each finished by the test
  siteReads = []; // reads of a club's website for its logos, each answered by the test
  fileToDataUrl.mockImplementation(async () => "data:image/jpeg;base64,cGljdHVyZQ==");
  fitLogo.mockImplementation(() => new Promise((resolve) => fits.push(resolve)));
  global.fetch = vi.fn((url, opts = {}) => {
    const method = opts.method || "GET";
    if (method === "GET") {
      const list = () => ({ ok: true, json: async () => ({ teams: JSON.parse(JSON.stringify(teams)) }) });
      if (holdList) return new Promise((resolve) => lists.push(() => resolve(list())));
      return Promise.resolve(list());
    }
    const body = JSON.parse(opts.body);
    if (String(url).includes("/api/logo-site")) {
      const answer = (j) => ({ ok: true, json: async () => j });
      if (body.action === "image") return Promise.resolve(answer({ picture: "data:image/png;base64,c2l0ZQ==" }));
      return new Promise((resolve) => siteReads.push(() => resolve(answer({ site: "https://valleywanderers.example/", candidates: [{ url: "https://valleywanderers.example/crest.png", kind: "logo" }] }))));
    }
    return new Promise((resolve, reject) => gates.push({
      method, body,
      answer: () => {
        if (method === "PATCH" && body.name) teams = teams.map((t) => (t.slug === body.slug ? { ...t, name: body.name } : t));
        resolve({ ok: true, json: async () => ({ ok: true }) });
      },
      fail: (error = "Couldn't save that team.") => resolve({ ok: false, status: 400, json: async () => ({ error }) }),
      drop: () => reject(new TypeError("Failed to fetch")) // never reached the server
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
    const controls = [...document.querySelector(".adm-wizard").querySelectorAll("input, button, textarea, select")];
    expect(controls.length).toBeGreaterThan(20);
    expect(controls.filter((c) => !off(c)).map((c) => c.getAttribute("aria-label") || c.textContent)).toEqual([]);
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

  it("Edit on another team does nothing meanwhile, nor while the team list is read again after it; then that team's form opens", async () => {
    await startSaving();
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    expect(nameBox().value).toBe("Riverside U9 Otters Blue"); // still the first form
    // The save is kept; the list is read again before the form closes.
    holdList = true;
    await act(async () => { gates[0].answer(); });
    await waitFor(() => expect(lists).toHaveLength(1));
    expect(off(button(`Edit ${ROVERS.name}`))).toBe(true);
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    expect(nameBox().value).toBe("Riverside U9 Otters Blue");
    holdList = false;
    await act(async () => { lists[0](); });
    await screen.findByRole("button", { name: "Add a team" });
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    expect(nameBox().value).toBe(ROVERS.name);
  });

  it("Open waits too, so the page is not left with the save half sent", async () => {
    await startSaving();
    for (const t of [OTTERS, ROVERS]) expect(off(button(`Open ${t.name}`))).toBe(true);
    await act(async () => { gates[0].answer(); });
    await screen.findByRole("button", { name: "Add a team" });
    expect(off(button(`Open ${ROVERS.name}`))).toBe(false);
  });

  it("says it is still waiting after 20 seconds, and stops saying so once the save is answered", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await startSaving();
      await act(async () => { vi.advanceTimersByTime(19_000); });
      expect(screen.queryByText("Still waiting for the server. Keep this page open.")).toBeNull();
      await act(async () => { vi.advanceTimersByTime(1_500); });
      expect(screen.getByText("Still waiting for the server. Keep this page open.")).toBeTruthy();
      expect(button("Saving…")).toBeTruthy();
      await act(async () => { gates[0].fail(); });
      await screen.findByRole("alert");
      expect(screen.queryByText("Still waiting for the server. Keep this page open.")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("Cancel does nothing while the save is out: the save goes on, and the form closes when it is kept", async () => {
    // (jsdom lets a click through to a control held only by a disabled fieldset; a
    // browser does not. Cancel is disabled itself as well, which this checks.)
    await startSaving();
    fireEvent.click(button("Cancel"));
    expect(nameBox().value).toBe("Riverside U9 Otters Blue");
    await act(async () => { gates[0].answer(); });
    await screen.findByRole("button", { name: "Add a team" });
    expect(screen.getByText("Riverside U9 Otters Blue")).toBeTruthy();
  });
});

describe("TeamWizard — creating a team while its save is out", () => {
  it("the new team's form is locked the same way, and a failure leaves it as typed", async () => {
    await open();
    fireEvent.click(button("Add a team"));
    fireEvent.change(nameBox(), { target: { value: "Riverside U8 Kingfishers" } });
    fireEvent.change(screen.getByLabelText("Player import"), { target: { value: "Sam Smith" } });
    fireEvent.click(button("Create team"));
    await waitFor(() => expect(gates).toHaveLength(1));
    expect(gates[0].method).toBe("POST");
    expect(button("Saving…")).toBeTruthy();
    const controls = [...document.querySelector(".adm-wizard").querySelectorAll("input, button, textarea, select")];
    expect(controls.filter((c) => !off(c)).map((c) => c.getAttribute("aria-label") || c.textContent)).toEqual([]);
    await act(async () => { gates[0].fail("A team with that name already exists."); });
    expect((await screen.findByRole("alert")).textContent).toBe("A team with that name already exists.");
    expect(document.querySelector(".adm-fieldset").disabled).toBe(false);
    expect(nameBox().value).toBe("Riverside U8 Kingfishers");
    expect(screen.getByLabelText("Player import").value).toBe("Sam Smith");
    for (const b of ["Create team", "Cancel"]) expect(off(button(b))).toBe(false);
  });
});

describe("TeamWizard — a new logo on its way", () => {
  const upload = () => fireEvent.change(document.querySelector(".lp input[type=file]"), { target: { files: [new File(["x"], "crest.jpg", { type: "image/jpeg" })] } });

  it("Save waits for it and says why; once it is ready the save carries it", async () => {
    await open();
    fireEvent.click(button(`Edit ${OTTERS.name}`));
    upload();
    await waitFor(() => expect(fits).toHaveLength(1));
    fireEvent.click(button("Save changes"));
    expect((await screen.findByRole("alert")).textContent).toBe("The new logo isn't ready yet. Give it a moment, then save.");
    expect(gates).toHaveLength(0);
    await act(async () => { fits[0](FITTED); });
    await waitFor(() => expect(document.querySelector(".lp-crest.lp-lg").getAttribute("src")).toBe(FITTED));
    fireEvent.click(button("Save changes"));
    await waitFor(() => expect(gates).toHaveLength(1));
    expect(gates[0].body).toMatchObject({ slug: OTTERS.slug, logo: FITTED, logoFill: 1 });
  });

  it("one that arrives after Cancel is dropped: nothing breaks, and the next form never gets it", async () => {
    await open();
    fireEvent.click(button(`Edit ${OTTERS.name}`));
    upload();
    await waitFor(() => expect(fits).toHaveLength(1));
    fireEvent.click(button("Cancel"));
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    await act(async () => { fits[0](FITTED); });
    // The card is still there, with the other team's form as it opened.
    expect(screen.getByText(OTTERS.name)).toBeTruthy();
    expect(nameBox().value).toBe(ROVERS.name);
    expect(document.querySelector(".lp-crest.lp-lg").getAttribute("src")).not.toBe(FITTED);
    fireEvent.click(button("Save changes"));
    await waitFor(() => expect(gates).toHaveLength(1));
    expect("logo" in gates[0].body).toBe(false);
  });

  it("reading the club's site for logos does not hold Save back: no picture is on its way yet", async () => {
    await open();
    fireEvent.click(button(`Edit ${OTTERS.name}`));
    fireEvent.change(screen.getByLabelText("Or find it on the club's website"), { target: { value: "valleywanderers.example" } });
    fireEvent.click(button("Find logos"));
    await waitFor(() => expect(siteReads).toHaveLength(1));
    fireEvent.click(button("Save changes"));
    await waitFor(() => expect(gates).toHaveLength(1));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("one picked from the club's site and still on its way when another team's form is opened is dropped", async () => {
    await open();
    fireEvent.click(button(`Edit ${OTTERS.name}`));
    fireEvent.change(screen.getByLabelText("Or find it on the club's website"), { target: { value: "valleywanderers.example" } });
    fireEvent.click(button("Find logos"));
    await waitFor(() => expect(siteReads).toHaveLength(1));
    await act(async () => { siteReads[0](); });
    fireEvent.click(await screen.findByRole("button", { name: "Logo 1 of 1: a logo" }));
    await waitFor(() => expect(fits).toHaveLength(1));
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    await act(async () => { fits[0](FITTED); });
    expect(nameBox().value).toBe(ROVERS.name);
    expect(document.querySelector(".lp-crest.lp-lg").getAttribute("src")).not.toBe(FITTED);
    fireEvent.click(button("Save changes"));
    await waitFor(() => expect(gates).toHaveLength(1));
    expect("logo" in gates[0].body).toBe(false);
  });

  it("one still on its way when another team's form is opened is dropped too", async () => {
    await open();
    fireEvent.click(button(`Edit ${OTTERS.name}`));
    upload();
    await waitFor(() => expect(fits).toHaveLength(1));
    fireEvent.click(button(`Edit ${ROVERS.name}`));
    await act(async () => { fits[0](FITTED); });
    expect(nameBox().value).toBe(ROVERS.name);
    expect(document.querySelector(".lp-crest.lp-lg").getAttribute("src")).not.toBe(FITTED);
    // And Save is not held back by the old team's picture.
    fireEvent.click(button("Save changes"));
    await waitFor(() => expect(gates).toHaveLength(1));
    expect("logo" in gates[0].body).toBe(false);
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

  it("no connection is said in plain words, by the form's buttons, and the form is left as typed", async () => {
    await startSaving();
    await act(async () => { gates[0].drop(); });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Couldn't reach the server. Check the connection and try again.");
    expect(alert.closest(".adm-wizard")).toBeTruthy();
    expect(nameBox().value).toBe("Riverside U9 Otters Blue");
    expect(off(button("Save changes"))).toBe(false);
  });

  it("no connection when removing a team is said in plain words at the top", async () => {
    await open();
    fireEvent.click(button(`Remove ${ROVERS.name}`));
    await waitFor(() => expect(gates).toHaveLength(1));
    await act(async () => { gates[0].drop(); });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Couldn't reach the server. Check the connection and try again.");
    expect(alert.closest(".adm-wizard")).toBeNull();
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

  it("a failed removal stays at the top by the team rows when a new team's form is opened, not by its buttons", async () => {
    await open();
    fireEvent.click(button(`Remove ${ROVERS.name}`));
    await waitFor(() => expect(gates).toHaveLength(1));
    await act(async () => { gates[0].fail("Couldn't remove that team."); });
    await screen.findByRole("alert");
    fireEvent.click(button("Add a team"));
    expect(screen.getByLabelText("Team name").value).toBe("");
    const alerts = screen.getAllByRole("alert");
    expect(alerts.map((a) => a.textContent)).toEqual(["Couldn't remove that team."]);
    expect(alerts[0].closest(".adm-wizard")).toBeNull();
  });

  it("with a form open, a failed removal of another team is said at the top, not by the form's buttons", async () => {
    await open();
    fireEvent.click(button(`Edit ${OTTERS.name}`));
    fireEvent.click(button(`Remove ${ROVERS.name}`));
    await waitFor(() => expect(gates).toHaveLength(1));
    await act(async () => { gates[0].fail("Couldn't remove that team."); });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Couldn't remove that team.");
    expect(alert.closest(".adm-wizard")).toBeNull();
    // Cancel closes the form; the failure is about the list, so it stays.
    fireEvent.click(button("Cancel"));
    expect(screen.getByRole("alert").textContent).toBe("Couldn't remove that team.");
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
