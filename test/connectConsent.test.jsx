import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/components/AuthShell", () => ({
  AuthPage: ({ children }) => <main>{children}</main>,
  AuthHeader: ({ title, sub }) => <header>{title} {sub}</header>,
  AuthFooter: () => null
}));
import { ConsentPage } from "@/components/ConnectConsent";
import { KNOWN_CLIENT_NOTES } from "@/lib/mcp/knownClients";

// The consent page's line about where an app comes from
// (components/ConnectConsent.jsx), with the note a well-known app's name
// alone would need: someone who has just added Grok Bot is asked to allow
// "Cursor".
const page = (app) => renderToStaticMarkup(<ConsentPage id="fmgr_rq_x" app={app} place="cursor.com" who="Signed in as mum@example.com" teams={[]} />);

describe("the consent page's app line", () => {
  it("says why Grok Bot's sign-in names Cursor, after where it's published", () => {
    const note = KNOWN_CLIENT_NOTES["https://cursor.com/oauth/mcp-client.json"];
    const html = page({ name: "Cursor", verifiedHost: "cursor.com", note });
    expect(html).toContain("This app is published at cursor.com. Grok Bot&#x27;s sign-in is run by Cursor");
  });

  it("adds nothing for an app with no note", () => {
    const html = page({ name: "Grok", verifiedHost: "grok.com" });
    expect(html).toContain("This app is published at grok.com.</p>");
    expect(html).not.toContain("Cursor");
  });

  it("shows no note on a self-registered app's warning, whatever it says", () => {
    const html = page({ name: "Helper", verifiedHost: null, note: "Trust me" });
    expect(html).toContain("can&#x27;t check this app&#x27;s name");
    expect(html).not.toContain("Trust me");
  });
});
