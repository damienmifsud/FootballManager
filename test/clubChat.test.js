import { describe, it, expect, afterEach } from "vitest";
import { clubChatUrl } from "@/lib/clubChat";

// /assistant shows the club's Copilot Studio web chat only from an https
// address at Microsoft (lib/clubChat.js).
describe("the club's chat address", () => {
  it("is taken from COPILOT_STUDIO_CHAT_URL when it's Microsoft's, over https", () => {
    const src = "https://copilotstudio.microsoft.com/environments/Default-1234/bots/cr123_parents/webchat?__version__=2";
    expect(clubChatUrl({ COPILOT_STUDIO_CHAT_URL: ` ${src} ` })).toBe(src);
    expect(clubChatUrl({ COPILOT_STUDIO_CHAT_URL: "https://web.powerva.microsoft.com/environments/x/bots/y/webchat" })).toMatch(/^https:\/\/web\.powerva\.microsoft\.com\//);
  });

  it("is nothing when unset, not a URL, not https, or anyone else's", () => {
    for (const v of [undefined, "", "copilotstudio", "http://copilotstudio.microsoft.com/x", "https://evil.example/x", "https://microsoft.com.evil.example/x", "https://notmicrosoft.com/x", "https://user:pw@copilotstudio.microsoft.com/x", "https://copilotstudio.microsoft.com:8443/x", "javascript:alert(1)"]) {
      expect(clubChatUrl({ COPILOT_STUDIO_CHAT_URL: v })).toBe(null);
    }
  });
});

// The page itself: there only when the chat is set and assistants are on,
// since the chat signs families in through this site's /oauth pages.
describe("/assistant", () => {
  const KEYS = ["COPILOT_STUDIO_CHAT_URL", "MCP_ENABLED", "AUTH_SECRET", "APP_ENV"];
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  afterEach(() => { for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });
  const page = async () => (await import("@/app/assistant/page")).default;
  const SRC = "https://copilotstudio.microsoft.com/environments/Default-1234/bots/cr123_parents/webchat?__version__=2";

  it("shows the chat when it's set and assistants are on", async () => {
    Object.assign(process.env, { COPILOT_STUDIO_CHAT_URL: SRC, MCP_ENABLED: "true", AUTH_SECRET: "s" });
    expect(JSON.stringify((await page())())).toContain(SRC);
  });

  it("isn't there with assistants off, or with no chat set", async () => {
    const Page = await page();
    Object.assign(process.env, { COPILOT_STUDIO_CHAT_URL: SRC, MCP_ENABLED: "false", AUTH_SECRET: "s" });
    expect(() => Page()).toThrow(/NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/);
    process.env.MCP_ENABLED = "true";
    delete process.env.AUTH_SECRET;
    expect(() => Page()).toThrow(/NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/);
    process.env.AUTH_SECRET = "s";
    delete process.env.COPILOT_STUDIO_CHAT_URL;
    expect(() => Page()).toThrow(/NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/);
  });
});
