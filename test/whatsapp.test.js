import { describe, it, expect, vi } from "vitest";
import { whatsappSetting, sendCode } from "@/lib/whatsapp";

// Sign-in codes on WhatsApp, through Meta's Cloud API. Meta is a stand-in.
const ENV = { WHATSAPP_TOKEN: "tok", WHATSAPP_PHONE_NUMBER_ID: "123456789012345", WHATSAPP_TEMPLATE: "sign_in_code" };

describe("the settings", () => {
  it("are the token, the number's ID and the template, with the language and version filled in", () => {
    expect(whatsappSetting(ENV)).toEqual({ token: "tok", phoneId: "123456789012345", template: "sign_in_code", lang: "en", version: "v23.0" });
    expect(whatsappSetting({ ...ENV, WHATSAPP_TEMPLATE_LANG: "en_GB", WHATSAPP_API_VERSION: "v24.0" })).toMatchObject({ lang: "en_GB", version: "v24.0" });
    expect(whatsappSetting({ ...ENV, WHATSAPP_TEMPLATE_LANG: "../x", WHATSAPP_API_VERSION: "latest/../x" })).toMatchObject({ lang: "en", version: "v23.0" });
  });

  it("are nothing when one is missing, or the ID is the phone number itself", () => {
    for (const key of Object.keys(ENV)) expect(whatsappSetting({ ...ENV, [key]: "" }), key).toBe(null);
    expect(whatsappSetting({ ...ENV, WHATSAPP_PHONE_NUMBER_ID: "+61 412 345 678" })).toBe(null);
    expect(whatsappSetting({ ...ENV, WHATSAPP_TEMPLATE: "Sign In Code" })).toBe(null);
    expect(whatsappSetting({})).toBe(null);
  });
});

describe("sendCode", () => {
  it("sends the template to the number, with the code in its words and on its button", async () => {
    const fetcher = vi.fn(async () => ({ ok: true, status: 200 }));
    expect(await sendCode("+61412345678", "042917", { env: ENV, fetcher })).toBe("sent");
    const [url, opts] = fetcher.mock.calls[0];
    expect(url).toBe("https://graph.facebook.com/v23.0/123456789012345/messages");
    expect(opts.method).toBe("POST");
    expect(opts.headers.authorization).toBe("Bearer tok");
    expect(JSON.parse(opts.body)).toEqual({
      messaging_product: "whatsapp", to: "61412345678", type: "template",
      template: { name: "sign_in_code", language: { code: "en" }, components: [
        { type: "body", parameters: [{ type: "text", text: "042917" }] },
        { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: "042917" }] }
      ] }
    });
  });

  it("says why not with Meta's code and type, never its message", async () => {
    const fetcher = vi.fn(async () => ({ ok: false, status: 400, json: async () => ({ error: { message: "+61412345678 is not allowed", type: "OAuthException", code: 131030 } }) }));
    expect(await sendCode("+61412345678", "042917", { env: ENV, fetcher })).toBe("not sent (HTTP 400 code 131030 OAuthException)");
    const down = vi.fn(async () => { throw new TypeError("fetch failed for +61412345678"); });
    expect(await sendCode("+61412345678", "042917", { env: ENV, fetcher: down })).toBe("not sent (TypeError)");
    expect(await sendCode("+61412345678", "042917", { env: {}, fetcher })).toBe("WhatsApp isn't set up");
  });
});
