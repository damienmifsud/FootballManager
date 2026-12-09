// Mobile numbers, as people type them and as WhatsApp wants them. Used in the
// browser (the sign-in card) and on the server, so nothing here needs either.
//
// Coaches type numbers every way: "0412 345 678", "+61 412 345 678",
// "61412345678", "(04) 1234-5678". normaliseMobile gives the one international
// form ("+61412345678") or null when it isn't a mobile number. A number with
// no country code is taken as Australian.
export function normaliseMobile(raw) {
  let s = String(raw ?? "").trim();
  if (!s || s.length > 40 || /[^\d\s+().\-]/.test(s)) return null;
  const plus = s.startsWith("+");
  s = s.replace(/\D/g, "");
  if (!plus && s.startsWith("0011")) return international(s.slice(4));
  if (!plus && s.startsWith("00")) return international(s.slice(2));
  if (plus) return international(s);
  if (/^04\d{8}$/.test(s)) return "+61" + s.slice(1);
  if (/^4\d{8}$/.test(s)) return "+61" + s;
  if (/^614\d{8}$/.test(s)) return "+" + s;
  return null;
}

function international(digits) {
  // "+61 (0)412 345 678": the 0 people leave in after the country code.
  if (/^6104\d{8}$/.test(digits)) digits = "61" + digits.slice(3);
  if (digits.startsWith("61")) return /^614\d{8}$/.test(digits) ? "+" + digits : null;
  return /^[1-9]\d{7,14}$/.test(digits) ? "+" + digits : null;
}

// As shown back to the person: "0412 345 678" for an Australian number,
// the international form for any other.
export function showMobile(mobile) {
  const m = String(mobile || "");
  const au = /^\+61(4\d{2})(\d{3})(\d{3})$/.exec(m);
  return au ? `0${au[1]} ${au[2]} ${au[3]}` : m;
}
