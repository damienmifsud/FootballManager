// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { AuthHeader, AuthFooter } from "@/components/AuthShell";
import { ClubProvider } from "@/components/ClubContext";

afterEach(cleanup);

describe("the sign-in shell's club", () => {
  it("is Olympic FC with no club", () => {
    const { container } = render(<><AuthHeader /><AuthFooter /></>);
    expect(container.querySelector(".auth-title").textContent).toBe("Olympic FCTeam hub");
    expect(container.querySelector(".auth-crest").getAttribute("src")).toBe("/crests/olympic-fc.png");
    expect(screen.getByText("Olympic FC team hub · footballmgr.au")).toBeTruthy();
  });
  it("is the club the layout names: its name and crest", () => {
    const { container } = render(<ClubProvider club={{ key: "eastern-suburbs", name: "Eastern Suburbs FC", crest: "/crests/eastern-suburbs.png" }}><AuthHeader /><AuthFooter /></ClubProvider>);
    expect(container.querySelector(".auth-title").textContent).toBe("Eastern Suburbs FCTeam hub");
    expect(container.querySelector(".auth-crest").getAttribute("src")).toBe("/crests/eastern-suburbs.png");
    expect(screen.getByText("Eastern Suburbs FC team hub · footballmgr.au")).toBeTruthy();
  });
  it("a club with no crest here shows its initials", () => {
    const { container } = render(<ClubProvider club={{ key: "peninsula-power", name: "Peninsula Power", crest: "" }}><AuthHeader /></ClubProvider>);
    expect(container.querySelector(".auth-crest")).toBe(null);
    expect(container.querySelector(".auth-disc").textContent).toBe("PP");
  });
});
