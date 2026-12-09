import { describe, it, expect } from "vitest";
import { normaliseMobile, showMobile } from "@/lib/mobile";

// Mobile numbers as coaches type them, made into the one form WhatsApp takes.
describe("normaliseMobile", () => {
  it("reads an Australian mobile every way it is written", () => {
    for (const typed of ["0412 345 678", "0412345678", "(04) 1234-5678", "+61 412 345 678", "+61412345678", "61412345678",
      "412345678", "+61 (0)412 345 678", "0061 412 345 678", "0011 61 412 345 678", " 0412.345.678 "]) {
      expect(normaliseMobile(typed), typed).toBe("+61412345678");
    }
  });

  it("keeps another country's number that is written with its country code", () => {
    expect(normaliseMobile("+64 21 123 4567")).toBe("+64211234567");
    expect(normaliseMobile("+44 7911 123456")).toBe("+447911123456");
  });

  it("takes nothing that isn't a mobile", () => {
    for (const typed of ["", null, undefined, "mum", "07 3123 4567", "+61 7 3123 4567", "0412 345 67", "0412 345 6789", "04123456789012345678901234567890123456789",
      "mum@a.com", "0412 345 678 x2", "+0412345678", "+1"]) {
      expect(normaliseMobile(typed), String(typed)).toBe(null);
    }
  });
});

describe("showMobile", () => {
  it("shows an Australian number the way people say it, and others as they are", () => {
    expect(showMobile("+61412345678")).toBe("0412 345 678");
    expect(showMobile("+64211234567")).toBe("+64211234567");
    expect(showMobile(null)).toBe("");
  });
});

import { finishAt } from "@/lib/signInSite";
describe("finishAt", () => {
  it("is AUTH_URL's address when that isn't the one asked for, else nothing", () => {
    const env = { AUTH_URL: "https://olympicfc.footballmgr.au/" };
    expect(finishAt({ host: "www.footballmgr.au", env })).toBe("https://olympicfc.footballmgr.au");
    expect(finishAt({ host: "OlympicFC.footballmgr.au", env })).toBe("");
    expect(finishAt({ host: "www.footballmgr.au", env: {} })).toBe("");
    expect(finishAt({ host: "www.footballmgr.au", env: { AUTH_URL: "javascript:alert(1)" } })).toBe("");
    expect(finishAt({ host: "localhost:3000", env: { AUTH_URL: "http://localhost:3000" } })).toBe("");
  });
});
