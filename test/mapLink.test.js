import { describe, it, expect } from "vitest";
import { mapLink, placeUrl, mapsUrl } from "@/lib/dashboardData";

describe("a training's Google Maps link", () => {
  it("keeps Google Maps links", () => {
    expect(mapLink("https://maps.app.goo.gl/AbC123")).toBe("https://maps.app.goo.gl/AbC123");
    expect(mapLink(" https://www.google.com/maps/place/O'Grady+Park ")).toMatch(/^https:\/\/www\.google\.com\/maps\/place\//);
    expect(mapLink("https://www.google.com.au/maps/@-27.5,153.0,15z")).toMatch(/^https:\/\/www\.google\.com\.au\/maps/);
    expect(mapLink("https://maps.google.com/?q=Perry+Park")).toBe("https://maps.google.com/?q=Perry+Park");
  });
  it("drops anything that isn't one", () => {
    for (const bad of ["", "O'Grady", "http://maps.app.goo.gl/x", "https://evil.example/maps", "https://google.com.evil.example/maps", "javascript:alert(1)", "https://www.google.com/search?q=x"])
      expect(mapLink(bad), bad).toBe("");
  });
  it("a place goes to its link, else a search for its name", () => {
    expect(placeUrl("O'Grady", "https://maps.app.goo.gl/AbC123")).toBe("https://maps.app.goo.gl/AbC123");
    expect(placeUrl("O'Grady", "not a link")).toBe(mapsUrl("O'Grady"));
    expect(placeUrl("", "")).toBe("");
  });
});
