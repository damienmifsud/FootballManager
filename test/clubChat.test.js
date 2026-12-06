import { describe, it, expect } from "vitest";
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
