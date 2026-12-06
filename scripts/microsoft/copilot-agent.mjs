#!/usr/bin/env node
// Builds the Microsoft Copilot agent's app package (README, "Microsoft
// Copilot for coaches"): the templates in microsoft/copilot-agent, filled in
// for one site, zipped with everything at the top level, ready to upload in
// the Microsoft 365 admin center (Agents, All agents, Add agent).
//
//   node scripts/microsoft/copilot-agent.mjs --site https://SITE --reference-id ID
//
//   --site          the site's address, as the agent will call it
//                   (the dev site's azurewebsites.net address, or the real site)
//   --reference-id  the "OAuth client registration ID" from the Teams
//                   Developer Portal, for the club app made on /connect
//   --name          what people see; "FootballMGR", or "FootballMGR Dev" for a
//                   development site
//   --version       bump it for every new upload of the same agent (1.0.1, ...)
//   --privacy, --terms  the club's privacy and terms pages (Microsoft asks for
//                   both); the site's own address if not given
//   --out           where to write the zip
//
// The app's id is worked out from the site's address, so each site's agent
// keeps one id across versions, and the dev site's never replaces the real one.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { deflateRawSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATES = path.join(HERE, "..", "..", "microsoft", "copilot-agent");
const FILES = ["manifest.json", "declarativeAgent.json", "ai-plugin.json", "color.png", "outline.png"];

export function options(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const m = /^--([a-z-]+)(?:=(.*))?$/.exec(argv[i]);
    if (!m) throw new Error(`Not an option: ${argv[i]}`);
    o[m[1]] = m[2] ?? argv[++i];
  }
  let site;
  try { site = new URL(String(o.site || "")); } catch { throw new Error("--site must be the site's address, like https://footballmgr-dev.azurewebsites.net"); }
  if (site.protocol !== "https:" || site.port || (site.pathname !== "/" && site.pathname !== "")) throw new Error("--site must be an https address with nothing after the host");
  if (!o["reference-id"] || /\s/.test(o["reference-id"])) throw new Error("--reference-id is the Teams Developer Portal's OAuth client registration ID");
  const version = o.version || "1.0.0";
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("--version looks like 1.0.0");
  const name = (o.name || "FootballMGR").trim();
  if (!name || name.length > 30) throw new Error("--name must be 1 to 30 characters");
  const host = site.host.toLowerCase();
  const page = (v, what) => {
    const u = v ? new URL(v) : new URL(`https://${host}/`);
    if (u.protocol !== "https:") throw new Error(`--${what} must be an https address`);
    return u.toString();
  };
  return { host, referenceId: o["reference-id"], version, name, privacy: page(o.privacy, "privacy"), terms: page(o.terms, "terms"), out: o.out || `footballmgr-copilot-${host}-${version}.zip` };
}

// A version-5 style UUID from the site's address: the same site, the same id.
export function appIdFor(host) {
  const h = createHash("sha1").update(`footballmgr-copilot:${host}`).digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}

export function fill(text, o) {
  const values = { SITE_HOST: o.host, REFERENCE_ID: o.referenceId, APP_ID: appIdFor(o.host), NAME: o.name, VERSION: o.version, PRIVACY_URL: o.privacy, TERMS_URL: o.terms };
  const out = text.replace(/\{\{([A-Z_]+)\}\}/g, (all, k) => {
    if (!(k in values)) throw new Error(`Unknown placeholder ${all}`);
    return JSON.stringify(values[k]).slice(1, -1);
  });
  JSON.parse(out);
  return out;
}

// A zip, written by hand so nothing needs installing: each file deflated,
// with its CRC-32, then the central directory.
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function zip(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const packed = deflateRawSync(data);
    const crc = crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(8, 8);
    head.writeUInt16LE(0, 10); head.writeUInt16LE(0x21, 12); head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(nameBuf.length, 26); head.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12); central.writeUInt16LE(0x21, 14); central.writeUInt32LE(crc, 16); central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBuf.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(head, nameBuf, packed);
    centrals.push(central, nameBuf);
    offset += head.length + nameBuf.length + packed.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

export function build(o, dir = TEMPLATES) {
  return zip(FILES.map((name) => {
    const raw = readFileSync(path.join(dir, name));
    return { name, data: name.endsWith(".json") ? Buffer.from(fill(raw.toString("utf8"), o)) : raw };
  }));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    const o = options(process.argv.slice(2));
    const out = path.resolve(o.out);
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, build(o));
    console.log(`Wrote ${out}`);
    console.log(`  agent "${o.name}" ${o.version} for https://${o.host}/api/mcp, app id ${appIdFor(o.host)}`);
    if (!process.argv.some((a) => a.startsWith("--privacy")) || !process.argv.some((a) => a.startsWith("--terms"))) {
      console.log("  Privacy and terms point at the site's home page; give --privacy and --terms for the club's own pages.");
    }
    console.log("Upload it in the Microsoft 365 admin center: Agents, All agents, Add agent.");
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
}
