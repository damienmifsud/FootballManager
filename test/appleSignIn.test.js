import { describe, it, expect, vi, afterEach } from "vitest";
import { generateKeyPairSync, verify } from "node:crypto";
import { appleSettings, makeAppleSecret, appleSecret, appleCookies, isAppleRelay, SECRET_LASTS } from "@/lib/appleSignIn";

// Sign in with Apple takes a secret the site makes itself from a key
// (lib/appleSignIn.js), so there is nothing to renew every six months.

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const PEM = privateKey.export({ type: "pkcs8", format: "pem" });
const ENV = { AUTH_APPLE_ID: "au.footballmgr.signin", AUTH_APPLE_TEAM_ID: "TEAM123456", AUTH_APPLE_KEY_ID: "KEY1234567", AUTH_APPLE_PRIVATE_KEY: PEM };
const read = (part) => JSON.parse(Buffer.from(part, "base64url").toString());

afterEach(() => { vi.restoreAllMocks(); });

describe("the settings", () => {
  it("are all four, or nothing", () => {
    expect(appleSettings(ENV)).toEqual({ clientId: "au.footballmgr.signin", teamId: "TEAM123456", keyId: "KEY1234567", privateKey: PEM.trim() });
    for (const key of Object.keys(ENV)) expect(appleSettings({ ...ENV, [key]: " " }), key).toBe(null);
    expect(appleSettings({})).toBe(null);
  });

  it("take a key pasted on one line, with \\n where its line breaks were", () => {
    const oneLine = PEM.trim().replace(/\n/g, "\\n");
    expect(appleSettings({ ...ENV, AUTH_APPLE_PRIVATE_KEY: oneLine }).privateKey).toBe(PEM.trim());
  });
});

describe("the secret", () => {
  it("is an ES256 JWT from the team, for the Services ID, that the key's other half verifies", () => {
    const now = Date.UTC(2026, 11, 9);
    const [head, body, signature] = makeAppleSecret(appleSettings(ENV), now).split(".");
    expect(read(head)).toEqual({ alg: "ES256", kid: "KEY1234567" });
    const iat = now / 1000;
    expect(read(body)).toEqual({ iss: "TEAM123456", iat, exp: iat + SECRET_LASTS, aud: "https://appleid.apple.com", sub: "au.footballmgr.signin" });
    expect(SECRET_LASTS).toBeLessThan(180 * 24 * 60 * 60); // Apple refuses longer than six months
    expect(verify("sha256", Buffer.from(head + "." + body), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"))).toBe(true);
  });

  it("is kept for a day, then made again, and again when a setting changes", () => {
    const t0 = Date.UTC(2027, 0, 1);
    const first = appleSecret(ENV, t0);
    expect(appleSecret(ENV, t0 + 23 * 3600 * 1000)).toBe(first);
    const next = appleSecret(ENV, t0 + 25 * 3600 * 1000);
    expect(next).not.toBe(first);
    expect(read(next.split(".")[1]).iat).toBe((t0 + 25 * 3600 * 1000) / 1000);
    expect(read(appleSecret({ ...ENV, AUTH_APPLE_KEY_ID: "OTHERKEY12" }, t0 + 25 * 3600 * 1000).split(".")[0]).kid).toBe("OTHERKEY12");
  });

  it("is none when Apple isn't set up, or the key can't be read, which is logged without the key", () => {
    expect(appleSecret({})).toBe(null);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(appleSecret({ ...ENV, AUTH_APPLE_PRIVATE_KEY: "not a key" })).toBe(null);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toContain("AUTH_APPLE_PRIVATE_KEY");
    expect(log.mock.calls[0][0]).not.toContain("not a key");
  });
});

describe("where sign-in finishes", () => {
  it("is remembered across Apple's posted form over https only", () => {
    expect(appleCookies({ AUTH_URL: "https://olympicfc.footballmgr.au" })).toEqual({ callbackUrl: { options: { sameSite: "none", secure: true } } });
    expect(appleCookies({ NEXTAUTH_URL: "https://dev.example.com" })).toEqual({ callbackUrl: { options: { sameSite: "none", secure: true } } });
    expect(appleCookies({ AUTH_URL: "http://localhost:3000" })).toEqual({});
    expect(appleCookies({})).toEqual({});
  });
});

describe("Hide My Email", () => {
  it("is an address at privaterelay.appleid.com", () => {
    expect(isAppleRelay("abc123@privaterelay.appleid.com")).toBe(true);
    expect(isAppleRelay(" ABC@PrivateRelay.AppleID.com ")).toBe(true);
    expect(isAppleRelay("mum@icloud.com")).toBe(false);
    expect(isAppleRelay("")).toBe(false);
  });
});
