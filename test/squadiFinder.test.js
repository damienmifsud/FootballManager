import { describe, it, expect } from "vitest";
import { squadiFinders, SQUADI_FINDERS, finderLink, SQUADI_FIXTURES_PAGE } from "@/lib/squadiFinder";
import { feedProvider } from "@/lib/feedLinks";

describe("finding a team on Squadi", () => {
  it("opens the fixtures page with the year, organisation and competition chosen", () => {
    const u = new URL(finderLink(SQUADI_FINDERS[0]));
    expect(u.origin + u.pathname).toBe(SQUADI_FIXTURES_PAGE);
    expect(u.searchParams.get("yearId")).toBe("9");
    expect(u.searchParams.get("organisationKey")).toBe("74f39f3a-6e73-48a8-b837-705aba4c4512");
    expect(u.searchParams.get("competitionUniqueKey")).toBe("51b128e2-c6ac-4416-8ae6-dc59504cdaf2");
    expect(u.searchParams.get("divisionId")).toBe("All");
    expect(u.searchParams.get("teamId")).toBeNull();
    expect(feedProvider(u.href)).toBe("squadi");
  });
  it("marks the competition a team's division names", () => {
    expect(squadiFinders("FQA2")[0]).toMatchObject({ name: "FQ Academy Leagues U9 - U12", year: "2027", likely: true });
    expect(squadiFinders("Kangaroos K1 Central")[0].likely).toBe(false);
    expect(squadiFinders("")[0].likely).toBe(false);
  });
});
