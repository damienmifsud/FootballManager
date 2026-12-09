// Sign-in codes sent on WhatsApp, through Meta's WhatsApp Business Platform
// (the Cloud API). Three settings switch it on:
//   WHATSAPP_TOKEN            a permanent access token (a system user's) that
//                             may send messages from the number
//   WHATSAPP_PHONE_NUMBER_ID  the sending number's ID (not the number itself)
//   WHATSAPP_TEMPLATE         the name of an approved "authentication"
//                             template with a copy-code button
// and two are optional: WHATSAPP_TEMPLATE_LANG (the template's language,
// "en" unless set) and WHATSAPP_API_VERSION (Meta's Graph API version).
const DEFAULT_VERSION = "v23.0";
// A setting as pasted into a host's settings page: without the spaces, the
// quotes put round it, or the invisible characters (zero-width spaces,
// left-to-right marks, which Meta's pages wrap round a number) that come along when a value is copied off a web page.
const clean = (v) => String(v || "").replace(/[\p{Cf}\p{Cc}]/gu, "").trim().replace(/^(["'])(.*)\1$/, "$2").trim();

// { token, phoneId, template, lang, version }, or null when it isn't set up.
export function whatsappSetting(env = process.env) {
  const token = clean(env?.WHATSAPP_TOKEN);
  const phoneId = clean(env?.WHATSAPP_PHONE_NUMBER_ID);
  const template = clean(env?.WHATSAPP_TEMPLATE);
  if (!token || !/^\d{5,25}$/.test(phoneId) || !/^[a-z0-9_]{1,512}$/.test(template)) return null;
  const lang = /^[a-z]{2,3}(_[A-Z]{2})?$/.test(clean(env?.WHATSAPP_TEMPLATE_LANG)) ? clean(env.WHATSAPP_TEMPLATE_LANG) : "en";
  const version = /^v\d{1,3}\.\d$/.test(clean(env?.WHATSAPP_API_VERSION)) ? clean(env.WHATSAPP_API_VERSION) : DEFAULT_VERSION;
  return { token, phoneId, template, lang, version };
}

// Why whatsappSetting is null although someone has started setting it up:
// the names of the settings that are missing or not of the right shape (never
// their values), or "" when nothing is set at all or all is well.
export function whatsappProblem(env = process.env) {
  const names = ["WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_TEMPLATE"];
  if (whatsappSetting(env) || !Object.keys(env || {}).some((k) => k.startsWith("WHATSAPP_"))) return "";
  const wrong = [];
  if (!clean(env.WHATSAPP_TOKEN)) wrong.push("WHATSAPP_TOKEN is missing");
  const id = clean(env.WHATSAPP_PHONE_NUMBER_ID);
  if (!id) wrong.push("WHATSAPP_PHONE_NUMBER_ID is missing");
  else if (!/^\d{5,25}$/.test(id)) wrong.push("WHATSAPP_PHONE_NUMBER_ID should be digits only (the number's ID, not the phone number)");
  const t = clean(env.WHATSAPP_TEMPLATE);
  if (!t) wrong.push("WHATSAPP_TEMPLATE is missing");
  else if (!/^[a-z0-9_]{1,512}$/.test(t)) wrong.push("WHATSAPP_TEMPLATE should be the template's name: lower-case letters, digits and underscores");
  return wrong.join("; ") || names.join(", ") + " could not be read";
}

// Sends the code to the mobile ("+61412345678"). Answers "sent", or why not,
// in Meta's own words for the kind of failure (its error code and type, never
// its message, which can quote the number).
export async function sendCode(mobile, code, { env = process.env, fetcher = fetch } = {}) {
  const s = whatsappSetting(env);
  if (!s) return "WhatsApp isn't set up";
  const body = {
    messaging_product: "whatsapp",
    to: String(mobile).replace(/\D/g, ""),
    type: "template",
    template: {
      name: s.template,
      language: { code: s.lang },
      // An authentication template takes the code twice: in its words, and
      // on its copy-code button.
      components: [
        { type: "body", parameters: [{ type: "text", text: code }] },
        { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] }
      ]
    }
  };
  let res;
  try {
    res = await fetcher(`https://graph.facebook.com/${s.version}/${s.phoneId}/messages`, {
      method: "POST",
      headers: { authorization: "Bearer " + s.token, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000)
    });
  } catch (e) {
    return `not sent (${/^[A-Za-z]{1,40}$/.test(e?.name || "") ? e.name : "error"})`;
  }
  if (res.ok) return "sent";
  let err = null;
  try { err = (await res.json())?.error; } catch { /* no reason given */ }
  const code_ = Number.isInteger(err?.code) ? " code " + err.code : "";
  const type = /^[A-Za-z]{1,40}$/.test(err?.type || "") ? " " + err.type : "";
  return `not sent (HTTP ${res.status}${code_}${type})`;
}
