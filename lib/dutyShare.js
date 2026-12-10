// Messages a coach shares to the team's WhatsApp group from the Duties screen
// (copied and WhatsApp opened with them; nothing is sent by the site). Each
// ends by sending people to the app, where replies and volunteering happen.
import { fmtDate, roundLabel, sideOf, upcomingItems } from "@/lib/dashboardData";
import { teamFeatures } from "@/lib/teamSetup";
import { DUTY_KEYS, DUTY_FEATURE, dutyMode, dutySlots, slotDuty, slotPeriodName } from "@/lib/dutyRotation";

const SAY = {
  fruit: { icon: "🍊", label: "Fruit", family: true },
  gk: { icon: "🧤", label: "In goal", family: false },
  jersey: { icon: "👕", label: "Jerseys", family: true }
};

// "Sam S." from "Sam Smith", as the site's cards show a player.
export const shortOf = (name) => {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0] || "";
};

const duties = (data) => { const feats = teamFeatures(data?.team); return DUTY_KEYS.filter((k) => feats[DUTY_FEATURE[k]]); };
const who = (data, key, id) => {
  const p = id ? (data.players || []).find((x) => x.id === id) : null;
  return p ? `${shortOf(p.name)}${SAY[slotDuty(key)].family ? "'s family" : ""}` : "";
};
const heading = (data, f) => `${[roundLabel(f), sideOf(data, f)].filter(Boolean).join(" · ") || "Game"} vs ${f.opponent || "TBC"}, ${fmtDate(f.dateISO)}${f.time ? ` ${f.time}` : ""}`;

// One duty line for a game: who has it, or that it's still needed (and that
// families can volunteer in the app when the coach asks for volunteers).
// With a keeper each half or third, in goal has a line for each period.
const dutyLines = (data, f, keys) => keys.flatMap((k) => dutySlots(data, f, k)).map((k) => dutyLine(data, f, k));
function dutyLine(data, f, key) {
  const pd = slotPeriodName(data, f, key);
  const s = { ...SAY[slotDuty(key)], ...(pd ? { label: `${SAY.gk.label}, ${pd}` } : {}) };
  const holder = who(data, key, f[key]);
  const moved = f.dutyMoved?.[key];
  const from = moved ? who(data, key, moved.from).replace(/'s family$/, "") : "";
  if (holder) return `${s.icon} ${s.label}: ${holder}${moved && from ? ` (change: ${from} can't make it)` : ""}`;
  const open = dutyMode(data.team, key) === "volunteer";
  return `${s.icon} ${s.label}: ${open ? "volunteer needed, put your hand up in the app" : "to be confirmed"}${moved && from ? ` (${from} can't make it)` : ""}`;
}

// How every shared message ends: log in, do the thing, see the rest.
// "👉 Please log in to Football MGR to reply In or Out and see all the details:" + the link.
export const loginLine = (link, what = "reply In or Out") => `👉 Please log in to Football MGR to ${what} and see all the details${link ? `:\n${link}` : "."}`;
const tail = (link, open) => `\n\n${loginLine(link, open ? "reply In or Out, volunteer" : "reply In or Out, check your duties")}`;
const anyOpen = (data, games) => games.some((f) => duties(data).flatMap((k) => dutySlots(data, f, k)).some((k) => !f[k] && dutyMode(data.team, k) === "volunteer"));

// One game's duties.
export function gameDutyText(data, f, { link = "" } = {}) {
  const keys = duties(data);
  return `⚽ ${heading(data, f)}\n${dutyLines(data, f, keys).join("\n")}${tail(link, anyOpen(data, [f]))}`;
}

// The roster for the games still to come (at most `max`, soonest first).
export function rosterText(data, games, { link = "", max = 8 } = {}) {
  const shown = games.slice(0, max);
  const keys = duties(data);
  const blocks = shown.map((f) => `${heading(data, f)}\n${dutyLines(data, f, keys).join("\n")}`);
  const more = games.length > shown.length ? `\n\nPlus ${games.length - shown.length} more in the app.` : "";
  return `⚽ ${data?.team?.name || "Team"} duties\n\n${blocks.join("\n\n")}${more}${tail(link, anyOpen(data, shown))}`;
}

// ---- The weekly "update your availability" reminder ---------------------------
// The week it is about: on a Sunday, the Monday to Sunday that follows;
// any other day, today to this Sunday. { fromISO, days, key }: key is the
// week's Monday, for remembering that it was shared.
export function reminderWeek(todayISO) {
  const d = new Date(todayISO + "T00:00:00");
  const dow = d.getDay(); // 0 Sunday
  const iso = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  const plus = (n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  if (dow === 0) return { fromISO: iso(plus(1)), days: 7, key: iso(plus(1)) };
  return { fromISO: todayISO, days: 8 - dow, key: iso(plus(1 - dow)) };
}

// The message, or null in a week with no training and no games.
export function weekReminderText(data, todayISO, { link = "" } = {}) {
  const { fromISO, days } = reminderWeek(todayISO);
  const lines = upcomingItems(data, fromISO, days)
    .filter((it) => it.kind !== "birthday" && !(it.kind === "game" && (it.ref.status === "cancelled" || it.ref.status === "played")))
    .map((it) => {
      const when = `${fmtDate(it.dateISO)}${it.time ? ` ${it.time}` : ""}`;
      if (it.kind === "game") {
        const f = it.ref;
        const where = f.homeAway === "H" ? " (Home)" : f.homeAway === "A" ? " (Away)" : "";
        return `• ${when} · ${[roundLabel(f), sideOf(data, f)].filter(Boolean).join(" · ") || "Game"} vs ${f.opponent || "TBC"}${where}${f.venue ? `, ${f.venue}` : ""}`;
      }
      const s = it.ref;
      return `• ${when} · ${String(s.title || "").trim() || "Training"}${s.location ? `, ${s.location}` : ""}`;
    });
  if (!lines.length) return null;
  return `⚽ ${data?.team?.name || "Team"}: this week\n\nPlease update your availability for this week's training and games, so the coach can plan.\n\n${lines.join("\n")}\n\n${loginLine(link)}`;
}
