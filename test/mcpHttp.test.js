import { describe, it, expect } from "vitest";
import { tokenOf } from "@/lib/mcp/http";

// Where a request's token is read from (lib/mcp/http.js tokenOf).
const h = (o) => new Headers(o);

describe("tokenOf", () => {
  it("reads the standard Authorization: Bearer header, any case", () => {
    expect(tokenOf(h({ authorization: "Bearer fmgr_pat_abc" }))).toBe("fmgr_pat_abc");
    expect(tokenOf(h({ authorization: "bearer   fmgr_pat_abc " }))).toBe("fmgr_pat_abc");
  });

  it("takes \"Bearer\" said twice as once: the xAI API adds it before its authorization field, which its own example also starts with Bearer", () => {
    expect(tokenOf(h({ authorization: "Bearer Bearer fmgr_pat_abc" }))).toBe("fmgr_pat_abc");
    expect(tokenOf(h({ authorization: "Bearer bearer fmgr_pat_abc" }))).toBe("fmgr_pat_abc");
  });

  it("takes a personal token bare, or from X-API-Key or X-Auth-Token", () => {
    expect(tokenOf(h({ authorization: "fmgr_pat_abc" }))).toBe("fmgr_pat_abc");
    expect(tokenOf(h({ "x-api-key": "fmgr_pat_abc" }))).toBe("fmgr_pat_abc");
    expect(tokenOf(h({ "x-auth-token": "Bearer fmgr_pat_abc" }))).toBe("fmgr_pat_abc");
  });

  it("finds nothing in a header that isn't a token", () => {
    expect(tokenOf(h({}))).toBeNull();
    expect(tokenOf(h({ authorization: "Bearer" }))).toBeNull();
    expect(tokenOf(h({ authorization: "Bearer a b" }))).toBeNull();
    expect(tokenOf(h({ authorization: "Basic abc" }))).toBeNull();
    expect(tokenOf(h({ "x-api-key": "something-else" }))).toBeNull();
  });
});
