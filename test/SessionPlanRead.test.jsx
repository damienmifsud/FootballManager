// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import React, { useState } from "react";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import fs from "fs";
import path from "path";
import { PlanCheck, readPlanFromPdf, pagesTextOf, checkedPlan } from "@/components/SessionPlanRead";
import { planStrings } from "@/lib/sessionPlanCheck";

// A club plan read from its PDF (components/SessionPlanRead.jsx): the form
// it is checked in, and the call that fetches the copy.
const WEEK1 = JSON.parse(fs.readFileSync(path.join(process.cwd(), "lib", "sessionPlans", "session-plan-cycle1-week1.json"), "utf8"));
const copy = (v) => JSON.parse(JSON.stringify(v));
function pagesText(plan) {
  const pages = Array.from({ length: plan.source.pages }, () => []);
  for (const { value, pages: on } of planStrings(plan)) pages[(on ? on[0] : 1) - 1].push(value);
  return pages.map((p) => p.join("\n"));
}
const PAGES = Array.from({ length: 5 }, (_, i) => ({ n: i + 1, w: 1600, h: 900, url: "data:image/jpeg;base64,AAAA" }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function Host({ start, text, seen }) {
  const [plan, setPlan] = useState(start);
  seen.plan = plan;
  return <PlanCheck plan={plan} onChange={setPlan} pages={PAGES} pagesText={text} />;
}

describe("PlanCheck", () => {
  it("a copy that matches its pages has no amber line, and shows each diagram's crop", () => {
    const seen = {};
    render(<Host start={WEEK1} text={pagesText(WEEK1)} seen={seen} />);
    expect(screen.getByRole("status").textContent).toMatch(/^Every line is on its page of the PDF as written/);
    expect(document.querySelectorAll(".pc-amber").length).toBe(0);
    expect(screen.getAllByRole("img").length).toBe(WEEK1.sessions.flatMap((s) => s.blocks).filter((b) => b.box).length);
    expect(screen.getByLabelText("Week beginning (the Monday)").value).toBe("2027-01-11");
  });

  it("a line that is not on its page is amber until it is put right", () => {
    const wrong = copy(WEEK1);
    wrong.sessions[0].blocks[1].setup[0].v = "30 × 25m, 3 zones of 10m";
    const seen = {};
    render(<Host start={wrong} text={pagesText(WEEK1)} seen={seen} />);
    expect(screen.getByRole("status").textContent).toMatch(/^1 line is not on the page as written/);
    const field = screen.getByDisplayValue("30 × 25m, 3 zones of 10m");
    expect(field.className).toBe("pc-amber");
    expect(screen.getByText("Not on page 2 as written. Check it.")).toBeTruthy();
    // Add plan refuses amber lines once; agreed to, the plan goes as it is.
    expect(checkedPlan(seen.plan, pagesText(WEEK1)).error).toMatch(/^1 line is still amber/);
    expect(checkedPlan(seen.plan, pagesText(WEEK1), 1).plan.sessions[0].blocks[1].setup[0].v).toBe("30 × 25m, 3 zones of 10m");
    fireEvent.change(field, { target: { value: "30 × 20m, 3 zones of 10m" } });
    expect(screen.queryByText("Not on page 2 as written. Check it.")).toBeNull();
    expect(seen.plan.sessions[0].blocks[1].setup[0].v).toBe("30 × 20m, 3 zones of 10m");
    expect(checkedPlan(seen.plan).plan).toEqual(WEEK1);
  });

  it("minutes and the week can be changed, and a diagram can be the whole page", () => {
    const seen = {};
    render(<Host start={WEEK1} text={pagesText(WEEK1)} seen={seen} />);
    fireEvent.change(screen.getByLabelText("Week beginning (the Monday)"), { target: { value: "2027-01-18" } });
    fireEvent.change(screen.getAllByLabelText("Minutes")[0], { target: { value: "12" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Use the whole page instead" })[0]);
    expect(seen.plan.weekOf).toBe("2027-01-18");
    expect(seen.plan.sessions[0].blocks[0].mins).toBe(12);
    expect(seen.plan.sessions.flatMap((s) => s.blocks).find((b) => b.box).box).toEqual([0, 0, 1, 1]);
    // A block with its minutes rubbed out can't be added.
    fireEvent.change(screen.getAllByLabelText("Minutes")[0], { target: { value: "" } });
    expect(checkedPlan(seen.plan).error).toBe("Every session and block needs a name and its minutes.");
  }, 30000);
});

describe("readPlanFromPdf", () => {
  const item = (str, x, y) => ({ str, transform: [1, 0, 0, 1, x, y] });
  const loadPdf = async () => ({ getDocument: () => ({ promise: Promise.resolve({ numPages: 1, getPage: async () => ({ getTextContent: async () => ({ items: [item("second line of the page", 10, 100), item("first line of the page", 10, 200)] }) }) }) }) });
  const fileOf = (size) => { const f = new File(["%PDF-"], "plan.pdf"); f.arrayBuffer = async () => new ArrayBuffer(1); if (size) Object.defineProperty(f, "size", { value: size }); return f; };
  const file = fileOf();

  it("reads each page's words in the PDF's order and down the page", async () => {
    expect(await pagesTextOf(file, loadPdf)).toEqual(["second line of the page first line of the page\ffirst line of the page second line of the page"]);
  });

  it("sends the PDF and its words, and gives the week the plan prints as its Monday", async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 8));
    const { weekOf, ...rest } = WEEK1;
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ plan: rest, weekLabel: "11 Jan" }) }));
    vi.stubGlobal("fetch", fetchMock);
    const blob = new File(["%PDF-"], "plan.pdf");
    blob.arrayBuffer = async () => new ArrayBuffer(1);
    const got = await readPlanFromPdf(blob, loadPdf, {});
    vi.useRealTimers();
    expect(got.plan.weekOf).toBe("2027-01-11");
    expect(got.pagesText.length).toBe(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/session-plan/convert");
    expect(init.body.get("pdf").name).toBe("plan.pdf");
    expect(JSON.parse(init.body.get("pages"))).toEqual(got.pagesText);
  });

  it("says what the server said, and refuses a PDF that is too big or has no words", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({ error: "The assistant is busy. Try again in a minute." }) })));
    await expect(readPlanFromPdf(file, loadPdf, {})).rejects.toThrow("The assistant is busy. Try again in a minute.");
    await expect(readPlanFromPdf(fileOf(4 * 1024 * 1024), loadPdf, {})).rejects.toThrow(/over 3.5 MB/);
    const empty = async () => ({ getDocument: () => ({ promise: Promise.resolve({ numPages: 1, getPage: async () => ({ getTextContent: async () => ({ items: [] }) }) }) }) });
    await expect(readPlanFromPdf(file, empty, {})).rejects.toThrow(/no words to read/);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  });
});
