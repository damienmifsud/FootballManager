import { describe, it, expect } from "vitest";
import { inflateRawSync } from "node:zlib";
import { options, appIdFor, fill, build } from "../scripts/microsoft/copilot-agent.mjs";

// The Microsoft Copilot agent's package (scripts/microsoft/copilot-agent.mjs):
// the templates in microsoft/copilot-agent filled in for one site and zipped.
const SITE = ["--site", "https://fm-dev.azurewebsites.net", "--reference-id", "ref-123"];

// The files in a zip, read back from its central directory.
function unzip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let at = buf.readUInt32LE(end + 16);
  const out = {};
  for (let i = 0; i < buf.readUInt16LE(end + 10); i++) {
    const size = buf.readUInt32LE(at + 20), nameLen = buf.readUInt16LE(at + 28), extra = buf.readUInt16LE(at + 30), note = buf.readUInt16LE(at + 32), local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString();
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    out[name] = inflateRawSync(buf.subarray(start, start + size));
    at += 46 + nameLen + extra + note;
  }
  return out;
}

describe("the Copilot agent package", () => {
  it("needs the site's https address and the Developer Portal's registration id", () => {
    expect(() => options(["--reference-id", "x"])).toThrow(/--site/);
    expect(() => options(["--site", "http://fm.example", "--reference-id", "x"])).toThrow(/https/);
    expect(() => options(["--site", "https://fm.example/api/mcp", "--reference-id", "x"])).toThrow(/nothing after the host/);
    expect(() => options(["--site", "https://fm.example"])).toThrow(/reference-id/);
    expect(() => options([...SITE, "--version", "1.0"])).toThrow(/1.0.0/);
    expect(options(SITE)).toMatchObject({ host: "fm-dev.azurewebsites.net", referenceId: "ref-123", version: "1.0.0", name: "FootballMGR", privacy: "https://fm-dev.azurewebsites.net/" });
  });

  it("gives each site one app id of its own, the same every time", () => {
    expect(appIdFor("fm-dev.azurewebsites.net")).toBe(appIdFor("fm-dev.azurewebsites.net"));
    expect(appIdFor("fm-dev.azurewebsites.net")).not.toBe(appIdFor("www.footballmgr.au"));
    expect(appIdFor("www.footballmgr.au")).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("zips the five files at the top, filled in for the site, with nothing left to fill", () => {
    const files = unzip(build(options([...SITE, "--name", "FootballMGR Dev", "--version", "1.2.3", "--privacy", "https://club.example/privacy", "--terms", "https://club.example/terms"])));
    expect(Object.keys(files).sort()).toEqual(["ai-plugin.json", "color.png", "declarativeAgent.json", "manifest.json", "outline.png"]);
    for (const [name, data] of Object.entries(files)) if (name.endsWith(".json")) expect(data.toString()).not.toContain("{{");
    const manifest = JSON.parse(files["manifest.json"]);
    expect(manifest).toMatchObject({ manifestVersion: "1.30", version: "1.2.3", id: appIdFor("fm-dev.azurewebsites.net"), name: { short: "FootballMGR Dev" }, validDomains: ["fm-dev.azurewebsites.net"] });
    expect(manifest.developer).toMatchObject({ websiteUrl: "https://fm-dev.azurewebsites.net", privacyUrl: "https://club.example/privacy", termsOfUseUrl: "https://club.example/terms" });
    const plugin = JSON.parse(files["ai-plugin.json"]);
    expect(plugin.runtimes).toEqual([{ type: "RemoteMCPServer", auth: { type: "OAuthPluginVault", reference_id: "ref-123" }, spec: { url: "https://fm-dev.azurewebsites.net/api/mcp" }, run_for_functions: ["*"] }]);
    const agent = JSON.parse(files["declarativeAgent.json"]);
    expect(agent.name).toBe("FootballMGR Dev");
    expect(agent.instructions.length).toBeLessThanOrEqual(8000);
    // A span of days is for every event on those days, never in place of
    // the one the person named; days go as the person said them.
    expect(agent.instructions).toContain("Use them only when the person means all of them; never drop words they said to make one fit.");
    expect(agent.instructions).toContain("Give days as the person said them");
    expect(plugin.description_for_model).toContain("Use from and to only when the person means every event on those days.");
    expect(files["color.png"].subarray(1, 4).toString()).toBe("PNG");
  });

  it("keeps quotes in a name from breaking the JSON", () => {
    const out = fill('{"n":"{{NAME}}"}', { ...options(SITE), name: 'Club "A"' });
    expect(JSON.parse(out).n).toBe('Club "A"');
  });
});
