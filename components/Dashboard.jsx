"use client";
import React, { useState, useEffect, useMemo, useCallback, useRef, createContext, useContext } from "react";
import {
  Home, CalendarDays, Users, Apple, ShieldCheck, Plus, Pencil,
  Trash2, X, Lock, Trophy, MapPin, Clock, ChevronRight, Check,
  Settings as SettingsIcon, Star, Info,
  Calendar, ClipboardList, ChevronLeft, Dumbbell, Repeat, Play, Download,
  Send, Phone, MessageSquare, Mail, Sparkles, FileText, Cake, Shirt, GripVertical,
  Eye, LogOut, Navigation, Video, MessageCircle, Medal, Upload, ArrowLeftRight, Bot,
  Database, HelpCircle
} from "lucide-react";
// Pure data/display helpers live in lib/dashboardData.js so they can be unit
// tested; everything below (ICS export, components) uses them from here.
import {
  isoLocal, addDays, computeStats, nextFixture, isPastGame, fmtDate,
  countdown, ytId, videoKind, mapsUrl, placeUrl, mapLink, activeOn, intlPhone, recentChanges,
  initials, secToClock, clockToSec, occurrences, monthItems, upcomingItems,
  nextBirthdays, isCarnival, carnivalOf, isCarnivalGame, carnivalGameRows, carnivalMeta, pitchLabel,
  playerFullName, timeWindow, twinOf, sideOf, teamSides, sideName, inSideOrder,
  sidePlayers, usualSidePlayers, coachSide, canCoachGame, publishedGamesFor, isSide
} from "@/lib/dashboardData";
import MatchDayPlanner from "@/components/MatchDayPlanner";
import { themeCss, rememberClub } from "@/lib/clubTheme";
import { saveQueue, giveUpAfter, SAVE_TIMEOUT_MS } from "@/lib/saveQueue";
import { changedKeys, undoChanges } from "@/lib/protect";
import { apiFetch, answerTeam, headersFor } from "@/lib/pageView";
import { ensurePdfjs } from "@/lib/pdfjs";
import { parsePlayerImport, mergeImportedPlayers, mergeImportedStaff, PLAYER_FILE_ACCEPT } from "@/lib/majestri";
import { parseScheduleImport, onlyGroups, mergeSchedule, scheduleTemplate, stampImport, importBatches, removeImport } from "@/lib/scheduleImport";
import { planResults, applyResults } from "@/lib/resultsImport";
import { teamFeatures, teamParentsSee, PARENTS_SEE_LABELS, parentsSeeGroups, parentsSeeUnity, teamRules, ruleLabel, canSuggest, teamSeason, sanitizeSeason, seasonLabel, seasonMonths, sanitizeStrip, sanitizeKit, gameKit, teamKits, kitLabel, getStaff, STAFF_MAX } from "@/lib/teamSetup";
// Competitions (a team's draws beyond its season): labels, list order and
// what counts toward the season. On a line of its own so the long import
// above is not a meeting point for every change to this file.
import { competitionOf, countsForSeason, inSeason, roundLabel, hasSeveralDraws, byKickOff, competitionSquad, inSquad, playersFor, nextFixtureFor, squadSaveNote, SQUAD_NEEDS_SOMEONE, SQUAD_STILL_SAVING } from "@/lib/dashboardData";
import { fieldOf, sharedGround, roundShort } from "@/lib/dashboardData";
import { autoAssign, withDuty, dutyMode, dutySlots, slotDuty, slotPeriodName, periodUnit, keeperPer, keeperPatch, GK_SLOTS } from "@/lib/dutyRotation";
import { outstandingReplies } from "@/lib/outstanding";
import { gameDutyText, rosterText, loginLine, weekReminderText, reminderWeek } from "@/lib/dutyShare";
import { roundNameText, roundTag } from "@/lib/rounds";
import {
  FORMATION_PRESETS, fallbackFormation, defaultFormatForAgeGroup, resolveFormat, parseFormation,
  makePositions, computeAutoSubs, computeSegments, sanitizeAssignments, rosterForFixture
} from "@/lib/planner";
import { shapeCall } from "@/lib/shapes";
import { followPlans } from "@/lib/liveGame";
import { downscaleImage } from "@/lib/clientImage";
import { oppCrestFor, OUR_CREST, ourCrest, clubCrestOrOurs, ourLogoFill, cleanFill } from "@/lib/clubs";
import { KIT_COLOURS } from "@/lib/clubDirectory";
import Crest, { OppCrest } from "@/components/Crest";
import LogoPicker from "@/components/LogoPicker";
import { hatLabel, kidNames, isPlayerHat, joinNames as joinKidNames } from "@/lib/hats";
import { cannedQuestions, cannedAnswer, askFallback } from "@/lib/askCanned";
import { signOut } from "next-auth/react";
import { tabSaves } from "@/lib/tabSaves";
import SessionPlan, { SessionPlanCard, SessionPlansSheet, SESSION_PLAN_CSS } from "@/components/SessionPlan";
import LeaguePage from "@/components/LeaguePage";
import TeamWizard from "@/components/TeamWizard";
import { AdminStyle } from "@/components/AdminShell";
import UnityTrophy, { UnityCard, UNITY_CSS } from "@/components/UnityTrophy";
import { unityDays } from "@/lib/unity";

/* ============================================================
   STORAGE
   Single shared key so every parent who opens the artifact
   sees the same dashboard. Sign-in decides who can edit.
============================================================ */
const KEY = "fqdash_data_v1";
// The load answered for a team other than the page's (see the load effect).
const OTHER_TEAM = "This page was opened for another team. Reload the page.";
const POSITIONS = ["GK", "DEF", "MID", "FWD"];

const uid = () => Math.random().toString(36).slice(2, 9);

const ABSENCE_REASONS = ["Away", "Sick", "Injured", "School event", "Other"];

// Olympic FC core skill development areas (from the club's match cards).
const FOCUS_PRESETS = [
  { title: "Passing", question: "Can you pass safely to your teammate", points: "First touch away from pressure\nLook before you pass\nPlay to a teammate, not just kick it away" },
  { title: "Receiving", question: "Can you control the ball when an opponent is close", points: "Check your shoulders before the ball comes\nFirst touch into space\nStay calm on the ball" },
  { title: "Dribbling", question: "Commit defenders – beat them with purpose", points: "Positive 1st touch forward\nAttack the space in front of you\nUse change of direction or speed" },
  { title: "Finishing", question: "Be clinical – take your chance with confidence", points: "Head steady – eyes on the ball\nHit through the centre of the ball\nDecide early – finish quickly" },
  { title: "1v1 Defending", question: "Can you delay or stop the attacker when they are dribbling ball towards you", points: "Stay low & balanced\nShow them one way\nCan you time your tackle" }
];

function sampleData() {
  const names = [
    ["Jack", 1, "GK"], ["Leo", 2, "DEF"], ["Noah", 3, "DEF"], ["Hugo", 4, "DEF"],
    ["Max", 5, "DEF"], ["Spencer", 6, "MID"], ["Eli", 7, "MID"], ["Cooper", 8, "MID"],
    ["Archie", 9, "FWD"], ["Will", 10, "FWD"], ["Felix", 11, "FWD"], ["Sam", 12, "MID"]
  ];
  const players = names.map(([n, num, p]) => ({ id: uid(), name: n, number: num, position: p }));
  const g = (i, n) => [{ pid: players[i].id, n }];
  const today = new Date();
  const SEASON = today.getFullYear(); // sample data lives in the current calendar year
  const d = (offset) => {
    const x = new Date(today); x.setDate(today.getDate() + offset);
    return x.toISOString().slice(0, 10);
  };
  const fixtures = [
    { id: uid(), round: 1, dateISO: d(-28), time: "09:00", opponent: "Rovers", venue: "Home Ground", homeAway: "H", status: "played", us: 3, them: 1, fruit: players[1].id, gk: players[0].id, goals: g(8, 2).concat(g(9, 1)), assists: g(5, 1), notes: "" },
    { id: uid(), round: 2, dateISO: d(-21), time: "10:30", opponent: "United", venue: "United Park", homeAway: "A", status: "played", us: 1, them: 1, fruit: players[2].id, gk: players[0].id, goals: g(10, 1), assists: g(6, 1), notes: "" },
    { id: uid(), round: 3, dateISO: d(-14), time: "09:00", opponent: "Wanderers", venue: "Home Ground", homeAway: "H", status: "played", us: 4, them: 0, fruit: players[3].id, gk: players[0].id, goals: g(8, 1).concat(g(9, 2)).concat(g(10, 1)), assists: g(7, 2), notes: "Best game yet." },
    { id: uid(), round: 4, dateISO: d(-7), time: "11:00", opponent: "Athletic", venue: "Athletic Reserve", homeAway: "A", status: "played", us: 2, them: 3, fruit: players[4].id, gk: players[0].id, goals: g(9, 1).concat(g(8, 1)), assists: g(10, 1), notes: "" },
    { id: uid(), round: 5, dateISO: d(3), time: "09:00", opponent: "City", venue: "Home Ground", homeAway: "H", status: "upcoming", us: null, them: null, fruit: players[5].id, gk: players[0].id, goals: [], assists: [], notes: "" },
    { id: uid(), round: 6, dateISO: d(10), time: "10:30", opponent: "Strikers", venue: "Strikers Field", homeAway: "A", status: "upcoming", us: null, them: null, fruit: players[6].id, gk: players[1].id, goals: [], assists: [], notes: "" },
    { id: uid(), round: 7, dateISO: d(17), time: "09:00", opponent: "Rovers", venue: "Home Ground", homeAway: "H", status: "upcoming", us: null, them: null, fruit: players[7].id, gk: players[0].id, goals: [], assists: [], notes: "" }
  ];
  const sessions = [
    { id: uid(), title: "Training", kind: "training", recur: "weekly", weekday: 2, startISO: `${SEASON}-03-01`, untilISO: `${SEASON}-09-15`, time: "17:30", endTime: "19:00", location: "Home Ground", notes: "Bring boots, shin pads and a full water bottle." },
    { id: uid(), title: "Training", kind: "training", recur: "weekly", weekday: 4, startISO: `${SEASON}-03-01`, untilISO: `${SEASON}-09-15`, time: "17:30", endTime: "19:00", location: "Home Ground", notes: "" },
    { id: uid(), title: "Team photo day", kind: "event", recur: "once", dateISO: `${SEASON}-06-20`, time: "08:30", endTime: "09:30", location: "Clubhouse", notes: "Full kit, arrive 15 min early." }
  ];
  return {
    team: { name: "Olympic FC U8 Kangaroos White", ageGroup: "U8", division: "Kangaroos K1 Central Hub", headCoach: "Byron", assistantCoach: "Damien" },
    players, fixtures, sessions, isSample: true
  };
}

/* ============================================================
   HELPERS
============================================================ */
// computeStats, nextFixture, isPastGame, fmtDate, countdown, ytId, videoKind,
// mapsUrl, activeOn, intlPhone and recentChanges now live in lib/dashboardData.js.

const fmtWhen = (ts) => {
  if (!ts) return "";
  const d = new Date(ts);
  return d.toLocaleDateString("en-AU", { weekday: "short" }) + " " + d.toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" });
};

// Extract text from a PDF in the browser via pdf.js (loaded from CDN on demand).
// We store the extracted text (not the PDF) so the Ask feature stays small/fast.
async function pdfToText(file) {
  const pdfjsLib = await ensurePdfjs();
  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  let text = "";
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const c = await page.getTextContent();
    text += c.items.map(i => i.str).join(" ") + "\n";
  }
  return text.replace(/\s+\n/g, "\n").trim();
}

// Staff list, tolerant of the older flat team fields.

// downscaleImage moved to lib/clientImage.js (shared with the /admin wizard).
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]; // JS getDay order
const FULLDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// occurrences, monthItems, upcomingItems and nextBirthdays now live in
// lib/dashboardData.js.

/* ============================================================
   SMALL HELPERS (clock arithmetic, file download)
   Calendars are fed by the subscribed feed alone (lib/ics.js): there are
   no per-event Google / Outlook / .ics links, since a copy never updates.
============================================================ */
const pad2 = (n) => String(n).padStart(2, "0");
function addMin(time, mins) {
  const [h, m] = (time || "00:00").split(":").map(Number);
  let total = (h * 60 + m + mins) % 1440; if (total < 0) total += 1440;
  return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
}
// Hand the browser a small text file to save.
function downloadText(filename, text, type) {
  try {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename.replace(/[^\w.-]+/g, "_");
    document.body.appendChild(a); a.click();
    setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 150);
  } catch (e) { console.error(e); }
}

/* ============================================================
   STYLES — Direction C "Clean sheet": white cards on paper, one red,
   no gradients, no dark chrome (the toast is the only ink fill).
============================================================ */
// Bottom offsets (brief override 2), derived from the app's own nav: the nav
// sits --nav-inset (14) above the bottom and is 62 tall (48 item + 6×2 padding
// + 1×2 border), so its top edge is 76. The Ask bar sits 12 above that (88);
// content clears the nav by 38 (114). The Ask bar reads ASK_BAR_BOTTOM inline
// (it drops to 0 while the keyboard is up); the CSS block exposes both as tokens.
const NAV_INSET = 14, NAV_HEIGHT = 62;
const ASK_BAR_BOTTOM = NAV_INSET + NAV_HEIGHT + 12;
const NAV_CLEARANCE = NAV_INSET + NAV_HEIGHT + 38;

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Anton&family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,700;9..40,800&family=DM+Mono:wght@500&display=swap');
:root{
  /* Direction C (Sep 2026): no gradients, no dark chrome, no page glow. Mirrors
     .claude/skills/olympic-fc-team-hub-design/tokens/*.css. */
  --pitch:#C8102E; --pitch-d:#7A0A1B; --ink:#1A1012; --muted:#6B5A5D;
  --lime:#FFFFFF; --amber:#F6A623; --paper:#F4F4F3; --card:#ffffff;
  --line:#E7E3E3; --red:#E5484D; --soft:#F1EDEE; --win:#1E9E57;
  --red-tint:#FDEAEC; --red-strong:#C0393D; --amber-tint:#FFF1DA; --amber-strong:#B3760A;
  --green-tint:#E6F6EC; --green-strong:#1F8A4C;
  --blue-tint:#E6F0FF; --blue-strong:#2563A8; --pink-tint:#FCE7F3; --pink-strong:#BE185D;
  --ev-birthday:#BE185D; --chart-against:#D9D3D4; --row-mine:#FFF7F8;
  /* --pitch-tint: the brand colour's light shade. A team of another club gets
     its own --pitch, --pitch-d, --pitch-tint and --row-mine (lib/clubTheme.js). */
  --pitch-tint:#FDEAEC;
  --card-gap:14px;
  --header-bg:rgba(255,255,255,.96); --header-blur:10px;
  --nav-bg:rgba(255,255,255,.96); --nav-blur:12px; --nav-inset:14px;
  --nav-active-bg:var(--pitch-tint); --nav-active-fg:var(--pitch); --nav-idle-fg:var(--muted);
  --shadow-nav:0 10px 30px rgba(26,16,18,.14);
  --sheet-overlay:rgba(26,16,18,.38); --shadow-sheet:0 -10px 30px rgba(26,16,18,.18);
  --toast-bg:var(--ink); --shadow-toast:0 10px 30px rgba(20,6,10,.3);
  --crest-ring:0 0 0 2px var(--pitch);
  --seg-track:var(--line); --seg-thumb-shadow:0 1px 2px rgba(10,30,18,.08);
  --r-sheet:20px; --r-seg:13px; --r-seg-thumb:11px; --r-icon-sm:9px;
  --nav-clearance:${NAV_CLEARANCE}px; --ask-bar-bottom:${ASK_BAR_BOTTOM}px;
}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent;}
/* Bottom clearance: --nav-clearance (114px), derived above from the nav's own offsets. */
.fqd{font-family:'DM Sans',system-ui,sans-serif;color:var(--ink);background:var(--paper);
  min-height:100vh;max-width:560px;margin:0 auto;position:relative;padding-bottom:var(--nav-clearance);}
.fqd h1,.fqd h2,.fqd h3,.disp{font-family:'Anton',sans-serif;font-weight:400;letter-spacing:.01em;text-transform:uppercase;}
.num{font-family:'DM Mono',monospace;}
/* header — white 96% + blur, hairline below, sticky. Root variant: crest + team
   name + kicker; sub variant: back button + title + kicker. Condenses (kicker
   hidden) after 24px of window scroll. */
/* view-as bar: one fixed-height line pinned above the header, which then sticks just below it */
.vabar{position:sticky;top:0;z-index:400;height:36px;background:#E07B1F;color:#fff;font-weight:700;font-size:12.5px;padding:0 12px;
  display:flex;justify-content:center;align-items:center;gap:12px;box-shadow:0 2px 10px rgba(0,0,0,.25);}
.vabar-who{display:flex;align-items:center;gap:6px;min-width:0;}
.vabar-who span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.vabar-who svg{flex-shrink:0;}
.vabar button{flex-shrink:0;background:#fff;color:#E07B1F;border:none;border-radius:999px;padding:3px 12px;font:inherit;font-weight:800;font-size:12px;cursor:pointer;}
.fqd.va .head{top:36px;}
.head{position:sticky;top:0;z-index:20;background:var(--header-bg);color:var(--ink);
  backdrop-filter:blur(var(--header-blur));-webkit-backdrop-filter:blur(var(--header-blur));
  border-bottom:1px solid var(--line);padding:12px 16px 10px;display:flex;align-items:center;gap:10px;}
.head .hcrest{width:30px;height:31px;object-fit:contain;flex-shrink:0;}
.head .backbtn{width:36px;height:36px;border-radius:12px;border:none;background:var(--soft);color:var(--ink);
  display:flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;margin-left:-4px;padding:0;}
.head .hopp{width:30px;height:30px;border-radius:50%;object-fit:cover;flex-shrink:0;}
.head .hopp.ph{display:inline-flex;align-items:center;justify-content:center;background:var(--soft);font-size:11px;font-weight:800;color:var(--muted);}
.head .hbody{flex:1;min-width:0;}
.head .hname{font-weight:800;font-size:14px;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.head .hname.sub{font-size:15px;}
.head .hkick{font-size:11px;color:var(--muted);font-weight:600;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.hatchip{background:var(--nav-active-bg);color:var(--pitch);border:none;border-radius:999px;padding:6px 10px;
  font:inherit;font-size:10.5px;font-weight:800;min-height:32px;cursor:pointer;flex-shrink:0;white-space:nowrap;}
.wrap{padding:16px 16px 8px;}
.banner{background:#fff8e6;border:1px solid #f3dca0;color:#7a5a12;border-radius:14px;
  padding:11px 13px;font-size:12.5px;display:flex;gap:9px;align-items:flex-start;margin-bottom:14px;}
.banner button,.banner .bbtn{margin-left:auto;background:var(--amber);color:#fff;border:none;border-radius:8px;
  padding:6px 10px;font-weight:700;font-size:11px;cursor:pointer;white-space:nowrap;text-decoration:none;}
.card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:16px;
  box-shadow:0 1px 2px rgba(10,30,18,.04);margin-bottom:14px;}
.label{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--muted);font-weight:700;}
/* home (S2): next game, duties, next 7 days, season, birthdays */
.nextgame{padding:16px 16px 14px;}
.ng-head{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:14px;}
.ng-label{font-size:11px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--pitch);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.ng-cd{font-size:12px;color:var(--muted);font-weight:600;display:inline-flex;align-items:center;gap:4px;white-space:nowrap;flex-shrink:0;}
.matchup{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:8px;}
.mu-side{display:flex;flex-direction:column;align-items:center;gap:7px;text-align:center;min-width:0;}
.mu-crest{width:48px;height:48px;border-radius:50%;object-fit:cover;flex-shrink:0;}
.mu-crest.ours{box-shadow:var(--crest-ring);}
.framed{position:relative;display:inline-block;overflow:hidden;}
.framed>img{display:block;width:100%;height:100%;object-fit:cover;}
.mu-disc{width:48px;height:48px;border-radius:50%;background:var(--soft);display:inline-flex;align-items:center;justify-content:center;
  font-size:14px;font-weight:800;color:var(--muted);flex-shrink:0;}
.mu-name{font-size:12px;font-weight:600;line-height:1.25;color:var(--muted);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;}
.mu-name.ours{font-weight:800;color:var(--ink);}
.mu-centre{text-align:center;padding:0 6px;}
.mu-time{font-family:'Anton',sans-serif;font-weight:400;font-size:30px;line-height:1;color:var(--pitch);}
.mu-date{font-size:10px;color:var(--muted);font-weight:700;letter-spacing:.08em;text-transform:uppercase;margin-top:5px;white-space:nowrap;}
.ng-venue{border-top:1px solid var(--line);margin-top:14px;padding-top:11px;display:flex;align-items:center;justify-content:space-between;gap:8px;}
.ng-place{font-size:12px;color:var(--muted);display:inline-flex;align-items:center;gap:5px;min-width:0;}
.ng-place svg{flex-shrink:0;}
.ng-place span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.ng-kit{flex-shrink:0;margin-left:auto;white-space:nowrap;}
.softpill{background:var(--soft);color:var(--ink);border:none;border-radius:999px;padding:7px 12px;font:inherit;font-size:12px;font-weight:800;
  cursor:pointer;min-height:32px;flex-shrink:0;}
.replyrows{margin-top:10px;}
.replyrow{display:flex;align-items:center;gap:10px;padding:8px 0 2px;}
.avatar{width:34px;height:34px;border-radius:50%;background:var(--soft);display:inline-flex;align-items:center;justify-content:center;
  font-size:12px;font-weight:800;color:var(--muted);flex-shrink:0;}
.rr-body{flex:1;min-width:0;}
.rr-name{font-weight:800;font-size:14px;}
.rr-hint{font-size:12px;color:var(--muted);}
.rr-btn{border:none;border-radius:999px;padding:9px 14px;font:inherit;font-size:12px;font-weight:800;cursor:pointer;min-height:36px;flex-shrink:0;
  background:var(--pitch);color:#fff;}
.rr-btn.in{background:var(--green-tint);color:var(--green-strong);}
.rr-btn.out{background:var(--red-tint);color:var(--red-strong);}
.ng-counts{margin-top:12px;display:flex;align-items:center;justify-content:space-between;gap:8px;}
.ng-counts .ghostlink{padding:6px 0;min-height:36px;font-size:13px;white-space:nowrap;}
.cpills{display:flex;gap:6px;flex-wrap:wrap;}
.cpill{border-radius:999px;padding:5px 10px;font-size:12px;font-weight:800;background:var(--soft);color:var(--muted);}
.cpill.in{background:var(--green-tint);color:var(--green-strong);} .cpill.out{background:var(--red-tint);color:var(--red-strong);}
.dutycard{padding:12px 16px;display:flex;align-items:center;gap:12px;cursor:pointer;text-align:left;color:var(--ink);}
.dc-slot{display:flex;align-items:center;gap:9px;flex:1;min-width:0;}
.dc-ic{width:30px;height:30px;border-radius:9px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;}
.dc-ic.fruit{background:var(--amber-tint);color:var(--amber-strong);} .dc-ic.gk{background:var(--pitch-tint);color:var(--pitch);}
.dc-ic.jersey{background:var(--blue-tint);color:var(--blue-strong);}
.dc-txt{min-width:0;}
.dc-label{font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--muted);}
.dc-val{font-size:12.5px;font-weight:800;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.dc-val.none{color:var(--muted);}
.dc-div{width:1px;align-self:stretch;background:var(--line);flex-shrink:0;}
.week{padding:12px 16px 4px;}
.wk-head{display:flex;justify-content:space-between;align-items:center;}
.wk-head .ghostlink{padding:4px 0;min-height:32px;display:inline-flex;align-items:center;}
.wk-empty{padding:10px 0 8px;}
.wk-row{display:flex;align-items:center;gap:12px;padding:11px 0;border-bottom:1px solid var(--line);cursor:pointer;}
.wk-row:last-child{border-bottom:none;}
.wk-row.static{cursor:default;}
.wk-day{width:34px;text-align:center;flex-shrink:0;}
.wk-dow{font-size:9px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);}
.wk-num{font-family:'Anton',sans-serif;font-weight:400;font-size:20px;line-height:1;margin-top:1px;}
.wk-ic{width:32px;height:32px;border-radius:10px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;}
.wk-ic.game{background:var(--pitch-tint);color:var(--pitch);} .wk-ic.training{background:var(--amber-tint);color:var(--amber-strong);}
.wk-ic.birthday{background:var(--pink-tint);color:var(--pink-strong);} .wk-ic.event{background:var(--blue-tint);color:var(--blue-strong);}
.wk-ic.carnival{background:var(--red-tint);color:var(--red-strong);}
.wk-ic.opp{background:none;border-radius:0;}
.wk-body{flex:1;min-width:0;}
.wk-title{font-weight:800;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.wk-title.off{color:var(--muted);text-decoration:line-through;}
.wk-meta{font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.wk-pill{font-size:11px;font-weight:800;border-radius:999px;padding:4px 8px;flex-shrink:0;white-space:nowrap;background:var(--soft);color:var(--muted);}
.wk-pill.in{background:var(--green-tint);color:var(--green-strong);} .wk-pill.out{background:var(--red-tint);color:var(--red-strong);}
.season{padding:12px 16px 14px;}
.tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;}
.tile{background:var(--paper);border-radius:14px;padding:10px 6px;text-align:center;}
.tile .v{font-family:'Anton',sans-serif;font-weight:400;font-size:24px;line-height:1;}
.tile .k{font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);margin-top:4px;}
.tile.pts{background:var(--pitch-tint);} .tile.pts .v,.tile.pts .k{color:var(--pitch);}
.formrow{display:flex;gap:6px;margin-top:12px;align-items:center;}
.formrow .label{margin-right:6px;}
.pip{width:24px;height:24px;border-radius:7px;display:inline-flex;align-items:center;justify-content:center;font-weight:800;font-size:12px;color:#fff;}
.pip.W{background:var(--win);} .pip.D{background:#9AA3A6;} .pip.L{background:var(--red);}
.formrow .fa{margin-left:auto;font-size:12px;color:var(--muted);font-weight:600;white-space:nowrap;}
.footnote{font-size:11px;color:var(--muted);margin-top:10px;line-height:1.45;}
.bdays{padding:12px 16px 6px;}
.bd-row{display:flex;align-items:center;gap:12px;padding:11px 0;border-bottom:1px solid var(--line);}
.bd-row:last-child{border-bottom:none;}
/* reply sheet */
.rs-title{font-size:20px;font-weight:800;line-height:1.2;}
/* what a reply or a duty is for: crest, vs, when, where */
.gb{margin-top:12px;border:1px solid var(--line);border-radius:14px;padding:11px 12px;}
.gb.plain{border:none;border-radius:0;padding:0;margin-top:10px;}
.gb-top{display:flex;align-items:center;gap:10px;}
.gb-body{flex:1;min-width:0;}
.gb-title{font-weight:800;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.gb-meta{font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.gb-place{border-top:1px solid var(--line);margin-top:10px;padding-top:9px;display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:42px;}
.gb-sides{padding-top:2px;}
.gb-sides.first{border-top:1px solid var(--line);margin-top:10px;padding-top:4px;}
.gb-side{display:flex;align-items:center;gap:10px;padding-top:8px;}
.gb-side .t{font-family:'DM Mono',monospace;font-weight:500;font-size:13px;flex-shrink:0;}
.gb-side .f{font-size:13px;color:var(--muted);flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.rs-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:18px;}
.rs-btn{border:none;border-radius:14px;padding:18px 12px;font:inherit;font-size:17px;font-weight:800;cursor:pointer;min-height:64px;
  display:flex;align-items:center;justify-content:center;gap:8px;}
.rs-btn.in{background:var(--green-tint);color:var(--green-strong);} .rs-btn.in.sel{background:var(--win);color:#fff;}
.rs-btn.out{background:var(--red-tint);color:var(--red-strong);} .rs-btn.out.sel{background:var(--red);color:#fff;}
.rs-note{margin-top:12px;width:100%;border:1px solid var(--line);border-radius:11px;padding:12px 14px;font:inherit;font-size:14px;
  background:var(--paper);color:var(--ink);outline:none;min-height:44px;}
.rs-note:focus{border-color:var(--pitch);}
.rs-foot{font-size:12px;color:var(--muted);margin-top:10px;}
/* fixtures */
.fx{display:flex;align-items:center;gap:12px;padding:13px 4px;border-bottom:1px solid var(--line);}
.fx:last-child{border-bottom:none;}
.fx .rd{width:40px;text-align:center;}
.fx .rd .r{font-family:'Anton';font-size:18px;line-height:1;}
.fx .rd .dt{font-size:9.5px;color:var(--muted);margin-top:2px;}
.fx .mid{flex:1;min-width:0;}
.fx .opp{font-weight:700;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.fx .ven{font-size:11.5px;color:var(--muted);display:flex;align-items:center;gap:4px;margin-top:2px;}
.fx .res{text-align:right;}
.fx .score{font-family:'Anton';font-size:20px;}
.fx .score.w{color:var(--win);} .fx .score.l{color:var(--red);} .fx .score.d{color:var(--muted);}
.fx .upc{font-size:11px;font-weight:700;color:var(--amber);text-transform:uppercase;letter-spacing:.06em;}
.hatag{display:inline-block;font-size:9px;font-weight:800;padding:2px 5px;border-radius:5px;margin-left:6px;vertical-align:middle;}
.hatag.H{background:var(--pitch-tint);color:var(--pitch);} .hatag.A{background:#eef0f2;color:#5b6b61;}
.numbadge{position:absolute;bottom:-4px;right:-4px;min-width:18px;height:18px;padding:0 4px;border-radius:9px;
  background:var(--pitch);color:#fff;font-family:'Anton';font-size:11px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;}
/* squad (S5, Direction C): Players card rows and the Coaches card */
.plist,.coaches{padding:12px 16px 4px;}
.pl-head{display:flex;justify-content:space-between;align-items:center;gap:8px;}
.pl-meta{font-size:11px;color:var(--muted);font-weight:600;white-space:nowrap;}
.pl-empty{font-size:13px;color:var(--muted);padding:12px 0 10px;}
.prow{display:flex;align-items:center;gap:12px;padding:11px 0;border-bottom:1px solid var(--line);cursor:pointer;}
.prow:last-child{border-bottom:none;}
.pr-num{width:30px;text-align:center;flex-shrink:0;font-family:'Anton',sans-serif;font-weight:400;font-size:20px;line-height:1;color:var(--pitch);}
.pr-num.guest{color:var(--blue-strong);}
.pr-photo{position:relative;width:34px;height:34px;margin:0 -2px;flex-shrink:0;}
.pr-photo img{width:34px;height:34px;border-radius:50%;object-fit:cover;display:block;background:var(--soft);}
.pr-photo.guest .numbadge{background:var(--blue-strong);}
.pr-body{flex:1;min-width:0;}
.pr-name{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}
.pr-name b{font-weight:800;font-size:14px;}
.pr-name .guesttag{margin-left:0;}
.pr-dates{font-size:10.5px;color:var(--muted);}
.pr-goals{font-size:12px;color:var(--muted);}
.prow .rr-btn{padding:8px 12px;min-height:34px;}
.pr-foot{display:flex;gap:16px;padding:8px 0 6px;}
.pr-foot .ghostlink{padding:0;min-height:32px;display:inline-flex;align-items:center;}
.ri-list{margin:0 0 14px;border-top:1px solid var(--line);}
.ri-row{padding:9px 0;border-bottom:1px solid var(--line);}
.ri-main{font-size:13px;font-weight:700;color:var(--ink);overflow-wrap:anywhere;}
.ri-note{font-size:12px;font-weight:700;margin-top:2px;color:var(--muted);}
.ri-row.score .ri-note{color:var(--win);}
.ri-row.skip .ri-note{color:var(--red);}
.crow{display:flex;align-items:center;gap:12px;padding:11px 0;border-bottom:1px solid var(--line);}
.crow:last-child{border-bottom:none;}
.crow .avatar.head{background:var(--pitch);color:#fff;}
.crow img.avatar{object-fit:cover;}
.cr-body{flex:1;min-width:0;}
.cr-name{font-weight:800;font-size:14px;}
.cr-role{font-size:12px;color:var(--muted);}
.wa-sq{width:36px;height:36px;border-radius:12px;border:none;background:#25D366;color:#fff;display:inline-flex;align-items:center;
  justify-content:center;flex-shrink:0;text-decoration:none;cursor:pointer;padding:0;}
.wa-sq.mail{background:var(--soft);color:var(--ink);}
/* player (S5): hero, three tiles, reply card, family card, coach notes */
.phero{padding:22px 16px 18px;text-align:center;position:relative;}
.ph-edit{position:absolute;top:12px;right:14px;}
.ph-num{font-family:'Anton',sans-serif;font-weight:400;font-size:56px;line-height:1;color:var(--pitch);}
.ph-photo{position:relative;width:84px;height:84px;margin:0 auto;}
.ph-photo img{width:84px;height:84px;border-radius:50%;object-fit:cover;display:block;}
.ph-photo .numbadge{min-width:22px;height:22px;font-size:13px;bottom:-2px;right:-2px;}
.ph-name{font-size:20px;font-weight:800;margin-top:8px;}
.ph-row{display:flex;justify-content:center;align-items:center;gap:8px;margin-top:8px;flex-wrap:wrap;}
.ph-row .guesttag{margin-left:0;}
.ph-bday{font-size:12px;color:var(--muted);}
.ph-photo-btn{display:inline-block;margin-top:6px;}
.ptiles-wrap{margin-bottom:14px;}
.ptiles{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;}
.ptile{background:#fff;border:1px solid var(--line);border-radius:14px;padding:12px 8px;text-align:center;}
.ptile .v{font-family:'Anton',sans-serif;font-weight:400;font-size:26px;line-height:1;}
.ptile .k{font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);margin-top:5px;}
.pt-line{font-size:12px;color:var(--muted);text-align:center;margin-top:8px;}
.preply{padding:12px 16px 10px;}
.preply .replyrows{margin-top:6px;}
.family{padding:12px 16px;}
.fam-row{display:flex;align-items:center;gap:12px;padding:8px 0 0;}
.fam-row+.fam-row{margin-top:8px;padding-top:10px;border-top:1px solid var(--line);}
.fam-body{flex:1;min-width:0;}
.fam-name{font-weight:800;font-size:14px;}
.fam-phone{font-size:13px;color:var(--muted);font-family:'DM Mono',monospace;margin-top:2px;}
.fam-mail{display:block;font-size:12px;color:var(--muted);margin-top:2px;text-decoration:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.wa-btn{background:#25D366;color:#fff;border:none;border-radius:13px;padding:10px 12px;font-size:12px;font-weight:800;cursor:pointer;
  min-height:40px;display:inline-flex;align-items:center;gap:6px;text-decoration:none;flex-shrink:0;}
.fam-empty{font-size:13px;color:var(--muted);margin-top:8px;}
.privacy{font-size:12px;color:var(--muted);padding:0 4px;line-height:1.45;margin-bottom:14px;}
.notes{padding:12px 16px 14px;}
.softbadge{border-radius:999px;padding:3px 8px;font-size:10px;font-weight:800;background:var(--soft);color:var(--muted);white-space:nowrap;}
.crest{width:30px;height:30px;object-fit:cover;border-radius:50%;flex-shrink:0;vertical-align:middle;}
/* Ask (S9, Direction C): intro card, question chips, thread bubbles with a
   source line, typing bubble and the sticky input bar above the nav. */
.ask{display:flex;flex-direction:column;gap:12px;}
.ask-intro{padding:14px 16px;display:flex;gap:12px;align-items:flex-start;}
.ask-intro-body{min-width:0;}
.ask-intro-title{font-weight:800;font-size:15px;line-height:1.3;}
.ask-intro-sub{font-size:12px;color:var(--muted);margin-top:4px;line-height:1.45;}
.ask-chips{display:flex;flex-wrap:wrap;gap:8px;}
.ask-chip{background:var(--card);border:1px solid var(--line);color:var(--ink);border-radius:999px;padding:9px 13px;
  font:inherit;font-size:13px;font-weight:700;cursor:pointer;min-height:38px;text-align:left;}
.ask-me{align-self:flex-end;max-width:85%;background:var(--pitch);color:#fff;border-radius:16px 16px 4px 16px;
  padding:10px 14px;font-size:14px;line-height:1.4;white-space:pre-wrap;}
.ask-ai{align-self:flex-start;max-width:92%;background:var(--card);border:1px solid var(--line);border-radius:16px 16px 16px 4px;
  padding:12px 14px;font-size:14px;line-height:1.5;white-space:pre-wrap;}
.ask-src{font-size:11px;color:var(--muted);margin-top:8px;font-weight:600;}
.ask-typing{align-self:flex-start;background:var(--card);border:1px solid var(--line);border-radius:16px 16px 16px 4px;
  padding:10px 14px;font-size:13px;color:var(--muted);}
.ask-bar{position:sticky;bottom:var(--ask-bar-bottom);z-index:15;display:flex;gap:8px;background:var(--paper);padding:8px 0 4px;margin-top:4px;}
.ask-bar input{flex:1;min-width:0;border:1px solid var(--line);border-radius:999px;padding:12px 16px;font:inherit;font-size:14px;
  background:var(--card);color:var(--ink);outline:none;min-height:46px;}
.ask-send{width:46px;height:46px;border-radius:50%;background:var(--pitch);color:#fff;border:none;display:flex;
  align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;padding:0;}
.ask-send:disabled{opacity:.45;cursor:default;}
.ask-signin{padding:14px 16px;}
.ask-signin-title{font-size:14px;font-weight:800;}
.ask-signin-sub{font-size:12px;color:var(--muted);margin-top:4px;line-height:1.45;}
.kdoc{display:flex;align-items:center;gap:10px;padding:9px 0;border-bottom:1px solid var(--line);}
.kdoc:last-child{border-bottom:none;}
/* position tag: 9/800 .06em radius 6 (rows); .lg is the Player hero's 10/800 */
.pos-pill{display:inline-block;font-size:9px;font-weight:800;padding:2px 6px;border-radius:6px;letter-spacing:.06em;line-height:1.3;}
.pos-pill.lg{font-size:10px;padding:3px 7px;}
/* side tag: which of a two-team squad's games this is (McKay / McKain). The
   position tag's geometry on soft grey; never red (red is our crest ring). */
.sidetag{display:inline-block;font-size:9px;font-weight:800;padding:2px 6px;border-radius:6px;letter-spacing:.06em;line-height:1.3;background:var(--soft);color:var(--muted);white-space:nowrap;flex-shrink:0;vertical-align:middle;}
.wk-meta .sidetag{margin-right:6px;}
/* Home's duties card on a paired round: the side on its own line above the slots */
.dutycard.sided{flex-wrap:wrap;row-gap:8px;}
.dutycard .dc-side{width:100%;display:flex;}
/* Next game on a paired round: one tappable line per side (tag, kick-off, field) */
.ng-sides{border-top:1px solid var(--line);margin-top:14px;padding-top:4px;}
.ng-shared{font-size:12px;color:var(--muted);display:flex;align-items:center;gap:5px;padding:7px 0 3px;min-width:0;}
.ng-shared svg{flex-shrink:0;}
.ng-shared span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.ng-side{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;background:none;border:none;border-top:1px solid var(--line);padding:0;font:inherit;color:var(--ink);text-align:left;cursor:pointer;}
.ng-side:first-of-type{border-top:none;}
.ng-side .t{font-family:'DM Mono',monospace;font-weight:500;font-size:13px;flex-shrink:0;}
.ng-side .f{font-size:13px;color:var(--muted);flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.ng-side:focus-visible{outline:2px solid var(--pitch);outline-offset:2px;border-radius:8px;}
.rs-both{font-size:12px;color:var(--muted);margin-top:10px;}
.pos-GK{background:#fff1da;color:#b3760a;} .pos-DEF{background:#e6f0ff;color:#2563a8;}
.pos-MID{background:#e6f6ec;color:#1f8a4c;} .pos-FWD{background:#ffe6e6;color:#c0393d;}
/* stats (S8, Direction C): five tiles, For / Against / Diff, Goals by round, Top scorers */
.st-tiles{grid-template-columns:repeat(5,1fr);margin-bottom:14px;}
.st-tiles .tile{background:var(--card);border:1px solid var(--line);padding:10px 4px;}
.st-tiles .tile .k{font-size:9px;}
.st-tiles .tile.won .v{color:var(--win);} .st-tiles .tile.drew .v{color:#9AA3A6;} .st-tiles .tile.lost .v{color:var(--red);}
.st-tiles .tile.pts{background:var(--pitch-tint);border-color:var(--pitch-tint);}
.st-fad{padding:12px 16px 14px;}
.st-fad .row{display:flex;align-items:center;gap:14px;}
.st-fad .k{font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);}
.st-fad .v{font-family:'Anton',sans-serif;font-weight:400;font-size:22px;line-height:1;margin-top:3px;}
.st-fad .v.pos{color:var(--win);} .st-fad .v.neg{color:var(--red);} .st-fad .v.zero{color:var(--muted);}
.st-pips{margin-left:auto;display:flex;gap:5px;}
.st-rounds{padding:12px 16px 12px;}
.st-head{display:flex;justify-content:space-between;align-items:center;gap:8px;}
.st-legend{font-size:11px;color:var(--muted);font-weight:600;display:inline-flex;gap:10px;}
.st-legend span{display:inline-flex;align-items:center;gap:4px;}
.st-legend i{width:8px;height:8px;border-radius:2px;display:inline-block;}
.st-legend .for{background:var(--ink);} .st-legend .against{background:var(--chart-against);}
.st-bars{display:flex;gap:6px;margin-top:12px;align-items:flex-end;overflow-x:auto;scrollbar-width:none;}
.st-bars::-webkit-scrollbar{display:none;}
.st-col{flex:1;min-width:40px;background:none;border:none;padding:0;cursor:pointer;display:flex;flex-direction:column;
  align-items:center;gap:6px;color:var(--ink);font:inherit;}
.st-pair{display:flex;gap:3px;align-items:flex-end;height:66px;}
.st-pair span{width:12px;border-radius:3px 3px 0 0;background:var(--ink);}
.st-pair .ga{background:var(--chart-against);}
.st-score{font-size:11px;font-weight:800;}
.st-score.W{color:var(--win);} .st-score.L{color:var(--red);} .st-score.D{color:#9AA3A6;}
.st-rd{font-size:10px;font-weight:700;color:var(--muted);}
.st-empty{font-size:13px;color:var(--muted);margin-top:10px;}
.st-scorers{padding:12px 16px 4px;}
.sc-row{width:100%;background:none;border:none;border-bottom:1px solid var(--line);padding:11px 0;display:flex;align-items:center;
  gap:12px;cursor:pointer;text-align:left;color:var(--ink);font:inherit;}
.sc-row:last-child{border-bottom:none;}
.sc-track{display:block;height:6px;border-radius:3px;background:var(--soft);margin-top:6px;overflow:hidden;}
.sc-fill{display:block;height:100%;border-radius:3px;background:var(--pitch);}
.sc-txt{font-size:12px;font-weight:700;color:var(--muted);white-space:nowrap;}
.st-foot{font-size:12px;color:var(--muted);line-height:1.45;padding:0 4px;}
/* nav — five roots; slides away while a text field has focus */
.nav{position:fixed;bottom:var(--nav-inset);left:var(--nav-inset);right:var(--nav-inset);margin:0 auto;max-width:532px;
  background:var(--nav-bg);backdrop-filter:blur(var(--nav-blur));-webkit-backdrop-filter:blur(var(--nav-blur));
  border:1px solid var(--line);border-radius:20px;display:flex;padding:6px;z-index:30;box-shadow:var(--shadow-nav);
  transition:transform .26s cubic-bezier(.2,.8,.2,1);}
.nav.hide{transform:translateY(160px);}
.nav button{flex:1;min-height:48px;background:none;border:none;color:var(--nav-idle-fg);display:flex;
  flex-direction:column;align-items:center;gap:3px;padding:7px 2px;cursor:pointer;font:inherit;font-size:10px;
  font-weight:700;letter-spacing:.03em;border-radius:14px;transition:background .18s,color .18s;}
.nav button.active{color:var(--nav-active-fg);background:var(--nav-active-bg);}
.nav button span{text-transform:uppercase;}
/* toast — bottom = 14 nav offset + 62 nav height + 16 = 92px */
.toast{position:fixed;left:50%;bottom:92px;transform:translateX(-50%);z-index:60;background:var(--toast-bg);color:#fff;
  border-radius:999px;padding:10px 16px;font-size:13px;font-weight:700;text-align:center;max-width:calc(100% - 32px);
  box-shadow:var(--shadow-toast);animation:toastin .2s ease;cursor:pointer;}
@keyframes toastin{from{opacity:0;transform:translate(-50%,8px)}to{opacity:1;transform:translate(-50%,0)}}
/* sheet */
.ov{position:fixed;inset:0;background:var(--sheet-overlay);z-index:50;display:flex;align-items:flex-end;
  justify-content:center;animation:fade .2s;}
@keyframes fade{from{opacity:0}to{opacity:1}}
.sheet{background:#fff;width:100%;max-width:560px;border-radius:var(--r-sheet) var(--r-sheet) 0 0;max-height:82vh;overflow-y:auto;
  padding:10px 16px 44px;box-shadow:var(--shadow-sheet);animation:rise .26s cubic-bezier(.2,.8,.2,1);}
@keyframes rise{from{transform:translateY(40px)}to{transform:translateY(0)}}
.sheet .grab{width:36px;height:4px;border-radius:2px;background:var(--line);margin:0 auto 14px;}
/* viewing-as sheet */
.hs-title{font-size:20px;font-weight:800;line-height:1.2;}
.hs-sub{font-size:13px;color:var(--muted);margin-top:4px;}
.hs-list{margin-top:10px;}
.hs-row{width:100%;background:none;border:none;border-bottom:1px solid var(--line);padding:14px 0;display:flex;align-items:center;
  gap:12px;cursor:pointer;text-align:left;color:var(--ink);min-height:56px;font:inherit;text-decoration:none;}
.hs-row .disc,.hs-row .ico{width:36px;height:36px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;
  font-size:12px;font-weight:800;flex-shrink:0;background:var(--soft);color:var(--muted);}
.hs-row .ico{color:var(--ink);}
.hs-row .disc.on{background:var(--pitch);color:#fff;}
.hs-row .txt{flex:1;min-width:0;}
.hs-row .txt b{display:block;font-size:15px;font-weight:800;}
.hs-row .txt span{display:block;font-size:12px;color:var(--muted);margin-top:1px;}
.hs-label{margin-top:16px;}
/* Settings: Team and Club along the top, then the open tab's groups as chips, one showing at a time */
.set-tabs a{flex:1;border-radius:var(--r-seg-thumb);padding:10px;font-size:13px;font-weight:800;min-height:40px;color:var(--muted);
  text-decoration:none;display:inline-flex;align-items:center;justify-content:center;}
.set-tabs{margin-bottom:12px;}
.set-groups{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 14px;}
.set-help{display:block;padding:4px 2px 12px;text-align:left;}
/* The team's fixtures set-up is club admin's own form (components/TeamWizard.jsx), in its own styles */
.fqd .adm.adm-embed{min-height:0;background:none;margin-bottom:var(--card-gap,14px);}
.fqd .adm-embed h2.adm-label{font-family:inherit;font-weight:700;letter-spacing:.14em;}
.fqd .adm-embed h4{font-family:inherit;}
.adm-embed .adm-wizard{border-top:none;margin-top:8px;padding-top:0;}
.adm-embed .adm-step{margin-top:0;}
/* The one step's own title repeats the card's: kept for screen readers only */
.adm-embed .adm-step-h{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;}
.set-groups .chip{padding:7px 11px;min-height:36px;font:inherit;font-size:12.5px;font-weight:700;}
.hgear{width:32px;height:32px;border-radius:50%;border:none;background:var(--soft);color:var(--ink);display:inline-flex;align-items:center;
  justify-content:center;cursor:pointer;flex-shrink:0;text-decoration:none;padding:0;}
.fqd h2.set-h{margin:10px 2px -4px;scroll-margin-top:76px;font-family:inherit;font-size:11px;letter-spacing:.14em;text-transform:uppercase;
  color:var(--muted);font-weight:700;line-height:1.5;}
.set-link{display:flex;align-items:center;gap:12px;text-decoration:none;color:var(--ink);width:100%;font:inherit;text-align:left;cursor:pointer;min-height:56px;}
.set-link .ico{width:36px;height:36px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;background:var(--soft);color:var(--ink);}
.set-link .txt{flex:1;min-width:0;}
.set-link .txt b{display:block;font-size:15px;font-weight:800;}
.set-link .txt span{display:block;font-size:12px;color:var(--muted);margin-top:1px;}
.hs-out{margin-top:14px;background:none;border:none;color:var(--muted);font:inherit;font-size:13px;font-weight:700;cursor:pointer;
  display:inline-flex;align-items:center;gap:6px;padding:8px 0;min-height:40px;}
.ghostlink{background:none;border:none;color:var(--pitch);font:inherit;font-size:12px;font-weight:800;cursor:pointer;padding:8px 0 0;}
.sheet .sh-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;}
.sheet h2{font-size:22px;}
.xbtn{background:var(--soft);border:none;border-radius:10px;width:34px;height:34px;display:flex;
  align-items:center;justify-content:center;cursor:pointer;color:var(--ink);}
.field{margin-bottom:13px;}
.field label{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);display:block;margin-bottom:5px;}
.inp{width:100%;border:1px solid var(--line);border-radius:11px;padding:11px 12px;font-size:15px;
  font-family:inherit;background:#fafbfa;color:var(--ink);}
.inp:focus{outline:none;border-color:var(--pitch);}
.row2{display:grid;grid-template-columns:1fr 1fr;gap:10px;}
.row3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;}
.seg{display:flex;gap:6px;}
.seg button{flex:1;border:1px solid var(--line);background:#fafbfa;border-radius:10px;padding:9px;
  font-weight:700;font-size:13px;cursor:pointer;color:var(--muted);}
.seg button.sel{background:var(--pitch);color:#fff;border-color:var(--pitch);}
.btn{background:var(--pitch);color:#fff;border:none;border-radius:13px;padding:14px;font-weight:700;
  font-size:15px;width:100%;cursor:pointer;font-family:inherit;margin-top:6px;}
.btn.ghost{background:var(--soft);color:var(--ink);}
/* a label that opens a file picker: the input is hidden from sight, still reachable by keyboard */
.filebtn{position:relative;display:flex;align-items:center;justify-content:center;gap:8px;width:100%;background:var(--soft);color:var(--ink);
  border-radius:13px;padding:12px;font-size:14px;font-weight:800;cursor:pointer;min-height:44px;margin-bottom:10px;}
.filebtn input{position:absolute;width:1px;height:1px;opacity:0;overflow:hidden;clip:rect(0 0 0 0);}
.filebtn:focus-within{outline:2px solid var(--pitch);outline-offset:2px;}
.imp-past{margin-top:20px;}
.imp-row{display:flex;align-items:center;gap:16px;min-height:44px;border-top:1px solid var(--line);font-size:13px;line-height:1.4;}
.imp-past .label + .imp-row{border-top:none;}
.imp-row span{flex:1;min-width:0;padding:8px 0;}
.imp-row .ghostlink{padding:0;min-height:44px;flex-shrink:0;}
.imp-row .ghostlink.quiet{color:var(--muted);}
.imp-row .ghostlink:disabled{opacity:.5;cursor:default;}
.imp-staff{margin-bottom:12px;}
.imp-staff .imp-row span{color:var(--muted);}
.imp-staff .imp-row b{color:var(--ink);font-weight:800;}
.imp-staffnote{margin-top:8px;}
.btn.danger{background:#fdecec;color:var(--red);}
.iconbtn{background:var(--soft);border:none;width:32px;height:32px;border-radius:9px;display:flex;
  align-items:center;justify-content:center;cursor:pointer;color:var(--muted);}
.stepper{display:flex;align-items:center;gap:8px;}
.stepper button{width:30px;height:30px;border-radius:8px;border:1px solid var(--line);background:#fafbfa;
  font-size:18px;font-weight:700;cursor:pointer;color:var(--ink);display:flex;align-items:center;justify-content:center;}
.stepper .val{font-family:'Anton';font-size:17px;width:22px;text-align:center;}
.gscroll{max-height:230px;overflow-y:auto;border:1px solid var(--line);border-radius:12px;padding:4px 10px;}
.grow{display:flex;align-items:center;gap:10px;padding:8px 2px;border-bottom:1px solid var(--line);}
.grow:last-child{border-bottom:none;}
.grow .gnm{flex:1;font-size:14px;font-weight:600;}
.empty{text-align:center;padding:34px 16px;color:var(--muted);}
.empty .disp{font-size:20px;color:var(--ink);margin-bottom:6px;}
/* duties (S7): intro line, one card per round, a slot per duty, the duty sheet */
.duties{display:flex;flex-direction:column;gap:var(--card-gap);}
.duties>.card{margin-bottom:0;}
.du-intro{font-size:13px;color:var(--muted);line-height:1.45;padding:0 4px;}
.ducard{padding:12px 16px 4px;}
.ducard.past{opacity:.5;}
.du-head{display:flex;align-items:baseline;gap:8px;}
.du-round{font-family:'Anton',sans-serif;font-weight:400;font-size:18px;line-height:1;color:var(--pitch);}
.du-opp{font-weight:800;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;}
.du-crest{width:22px;height:22px;border-radius:50%;object-fit:cover;flex-shrink:0;align-self:center;}
.du-crest.ph{display:inline-flex;align-items:center;justify-content:center;background:var(--soft);font-size:8px;font-weight:800;color:var(--muted);}
.du-date{margin-left:auto;font-size:12px;color:var(--muted);white-space:nowrap;}
.du-slot{display:flex;align-items:center;gap:10px;padding:10px 0;border-top:1px solid var(--line);}
.du-head+.du-slot{margin-top:10px;}
.du-slot.tap{cursor:pointer;}
.du-body{flex:1;min-width:0;}
.du-val{font-size:14px;font-weight:800;}
.du-val.none{color:var(--muted);}
.du-hint{font-size:11px;color:var(--muted);}
.du-moved{font-size:11px;font-weight:700;color:var(--amber-strong);background:var(--amber-tint);border-radius:6px;padding:2px 6px;margin-top:3px;display:inline-block;}
.du-auto{padding:12px 16px;}
.du-auto .dc-label{margin-bottom:2px;}
.du-auto-note{font-size:12px;color:var(--muted);line-height:1.4;}
.rs-vol{margin-top:14px;border-top:1px solid var(--line);padding-top:10px;}
.rs-vol-h{font-size:12px;font-weight:800;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;}
.rs-vol-row{display:flex;align-items:center;gap:10px;padding:8px 0;}
.rs-vol-row .softpill{cursor:pointer;}
.du-copy{margin-left:8px;border:none;cursor:pointer;font:inherit;}
.owed{padding:12px 16px;border:1px solid var(--amber);background:var(--amber-tint);}
.owed-row{display:flex;align-items:center;gap:10px;padding:8px 0;}
.owed-row+.owed-row{border-top:1px solid var(--line);}
.owed-btn{background:var(--pitch);color:#fff;}
.wkrem{padding:12px 16px;}
.wkrem.due{border:1px solid var(--amber);background:var(--amber-tint);}
.wkrem-row{display:flex;align-items:center;flex-wrap:wrap;gap:8px;}
.wkrem-row .softpill{cursor:pointer;}
.du-share{margin:10px 0 8px;border:none;cursor:pointer;font:inherit;}
.du-mode{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:10px 0 0;}
.du-mode+.du-mode{border-top:1px solid var(--line);margin-top:10px;}
.du-mode-name{font-weight:800;font-size:14px;min-width:80px;}
.du-seg{display:flex;gap:6px;}
.du-fill{margin-left:auto;border:none;cursor:pointer;font:inherit;}
.du-claim{border:none;border-radius:999px;padding:8px 12px;font:inherit;font-size:12px;font-weight:800;cursor:pointer;min-height:34px;flex-shrink:0;
  background:var(--pitch);color:#fff;}
.ds-body{font-size:14px;color:var(--ink);margin-top:14px;line-height:1.5;}
.ds-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px;}
.ds-chip{border:1px solid var(--line);background:#fff;color:var(--ink);border-radius:999px;padding:7px 11px;font:inherit;font-size:12px;font-weight:700;
  cursor:pointer;min-height:34px;}
.ds-chip.on{background:var(--pitch);color:#fff;border-color:var(--pitch);}
.sheet .ds-btn{margin-top:16px;min-height:48px;font-size:15px;font-weight:800;}
.ds-list{margin-top:8px;}
.ds-row{width:100%;background:none;border:none;border-bottom:1px solid var(--line);padding:11px 0;display:flex;align-items:center;gap:12px;
  cursor:pointer;text-align:left;color:var(--ink);font:inherit;min-height:48px;}
.ds-row:last-child{border-bottom:none;}
.ds-disc{width:32px;height:32px;border-radius:50%;background:var(--soft);display:inline-flex;align-items:center;justify-content:center;
  font-size:11px;font-weight:800;color:var(--muted);flex-shrink:0;}
.ds-name{flex:1;min-width:0;font-weight:800;font-size:14px;}
.ds-sub{font-size:12px;color:var(--muted);white-space:nowrap;}
.note{font-size:12px;color:var(--muted);line-height:1.5;}
.note.bad{color:var(--red-strong);}
.place-link{color:inherit;text-decoration:underline;text-underline-offset:2px;}
.squadnote{margin-top:10px;}
.sq-comp{margin-top:12px;padding-top:12px;border-top:1px solid var(--line);}
.sq-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;}
.sq-name{font-size:14px;font-weight:800;}
.sq-meta{font-size:12px;color:var(--muted);white-space:nowrap;}
.sq-said{padding:6px 0 8px;}
.sq-said .chip{margin-top:6px;min-height:44px;}
.swrow+.sq-said{border-bottom:1px solid var(--line);}
.playtag{display:inline-flex;align-items:center;gap:3px;font-size:9px;font-weight:800;padding:2px 6px;
  border-radius:5px;background:#ffe6e6;color:#c0393d;margin-left:6px;vertical-align:middle;}
.vidwrap{position:relative;width:100%;aspect-ratio:16/9;border-radius:14px;overflow:hidden;background:#000;margin-bottom:12px;}
.vidwrap iframe{position:absolute;inset:0;width:100%;height:100%;border:0;}
.chips{display:flex;gap:7px;flex-wrap:wrap;margin-bottom:6px;}
.chip{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);background:#fafbfa;
  border-radius:999px;padding:7px 12px;font-size:12.5px;font-weight:600;cursor:pointer;color:var(--ink);}
.chip .t{font-family:'DM Mono';font-size:11px;color:var(--pitch);font-weight:500;}
.chip.act{background:var(--pitch);color:#fff;border-color:var(--pitch);} .chip.act .t{color:var(--lime);}
.chip.add{border-style:dashed;color:var(--muted);}
.chrow{display:flex;align-items:center;gap:8px;margin-bottom:8px;}
.chrow input.lab{flex:1;}
.chrow input.tm{width:78px;text-align:center;font-family:'DM Mono';}
.copybox{background:var(--soft);border-radius:12px;padding:12px;font-family:'DM Mono';font-size:12px;
  white-space:pre-wrap;line-height:1.7;margin-bottom:8px;color:var(--ink);}
/* calendar (S4, Direction C): month grid card, list card, day sheet, subscribe card */
.calgrid{padding:12px 12px 10px;}
.cg-head{display:flex;align-items:center;justify-content:space-between;padding:0 2px 8px;}
.cg-nav{width:36px;height:36px;border-radius:12px;border:none;background:var(--soft);color:var(--ink);
  display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0;flex-shrink:0;}
.cg-nav:disabled{opacity:.3;cursor:default;}
.cg-month{font-weight:800;font-size:15px;}
.cg-dow{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;text-align:center;font-size:10px;font-weight:700;color:var(--muted);letter-spacing:.06em;}
.cg-cells{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;margin-top:4px;}
.cal-cell{height:54px;border:none;border-radius:10px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;
  padding:0;cursor:pointer;background:transparent;color:var(--ink);font:inherit;}
.cal-cell .n{font-size:13px;line-height:1;font-weight:500;}
.cal-cell.today{background:var(--pitch-tint);color:var(--pitch);}
.cal-cell.sel{background:var(--pitch);color:#fff;}
.cal-cell.today .n,.cal-cell.sel .n{font-weight:800;}
.cal-blank{height:54px;}
.cal-crest{width:22px;height:22px;border-radius:50%;object-fit:cover;flex-shrink:0;}
.cal-crest.ph{display:inline-flex;align-items:center;justify-content:center;background:var(--soft);font-size:8px;font-weight:800;color:var(--muted);}
.cal-cell.sel .cal-crest.ph{background:rgba(255,255,255,.22);color:#fff;}
.cal-dot{width:6px;height:6px;border-radius:50%;flex-shrink:0;}
.cal-dot.training{background:var(--amber);} .cal-dot.birthday{background:var(--ev-birthday);} .cal-dot.event{background:var(--blue-strong);}
/* Carnival day: a medal on a red-tint disc where a game day shows the crest. */
.cal-carnival{width:22px;height:22px;border-radius:50%;background:var(--red-tint);color:var(--red-strong);display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;}
.cal-cell.sel .cal-carnival{background:rgba(255,255,255,.22);color:#fff;}
.cg-legend .cal-carnival{width:14px;height:14px;}
.cg-legend{display:flex;gap:14px;padding:10px 4px 0;font-size:11px;color:var(--muted);font-weight:600;flex-wrap:wrap;}
.cg-legend span{display:inline-flex;align-items:center;gap:5px;}
.cg-legend img{width:14px;height:14px;border-radius:50%;object-fit:cover;}
.callist .wk-empty{padding:16px 0 12px;font-size:14px;color:var(--muted);}
.day-title{font-size:20px;font-weight:800;line-height:1.2;}
.day-rows{margin-top:6px;}
.day-rows .wk-row{padding:12px 0;}
.day-rows .wk-ic{width:34px;height:34px;}
.day-rows .wk-empty{padding:16px 0 4px;font-size:14px;color:var(--muted);}
.subcard{padding:12px 16px 14px;}
.sub-text{font-size:13px;color:var(--muted);margin-top:4px;line-height:1.45;}
.sub-btns{display:flex;gap:8px;margin-top:12px;}
.sub-btns .softbtn{margin-top:0;flex:1;padding:11px 8px;font-size:13px;text-align:center;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;}
.sub-fine{font-size:11px;color:var(--muted);margin-top:10px;line-height:1.45;}
.sub-links{display:flex;gap:16px;flex-wrap:wrap;}
.sub-links .ghostlink{padding:8px 0 0;min-height:32px;display:inline-flex;align-items:center;gap:6px;}
.kpill{font-size:9px;font-weight:800;padding:2px 6px;border-radius:5px;text-transform:uppercase;letter-spacing:.04em;}
.kpill.game{background:var(--pitch-tint);color:var(--pitch);} .kpill.training{background:#fff1da;color:#b3760a;} .kpill.event{background:#e6f0ff;color:#2563a8;} .kpill.birthday{background:#fde7f3;color:#d6409f;}
.kpill.carnival{background:var(--red-tint);color:var(--red-strong);}
/* Carnival sheet: the day's games (time · crest · opponent · pitch). */
.cv-game{display:flex;align-items:center;gap:10px;padding:9px 0;border-bottom:1px solid var(--line);}
.cv-game:last-child{border-bottom:none;padding-bottom:2px;}
.cv-time{font-family:'DM Mono',monospace;font-size:12px;color:var(--muted);width:34px;flex-shrink:0;}
.cv-crest{width:22px;height:22px;border-radius:50%;object-fit:cover;flex-shrink:0;}
.cv-crest.ph{display:inline-flex;align-items:center;justify-content:center;background:var(--soft);font-size:8px;font-weight:800;color:var(--muted);}
.cv-opp{flex:1;min-width:0;font-weight:800;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.cv-pitch{font-size:12px;color:var(--muted);flex-shrink:0;}
.cv-game .mscore{font-size:16px;}
.cv-game[role=button]{cursor:pointer;}
.cv-empty{font-size:13px;color:var(--muted);margin-top:8px;line-height:1.45;}
/* Home carnival card (within 21 days). */
.carnivalcard{padding:16px 16px 14px;}
.cc-body{display:flex;align-items:center;gap:12px;cursor:pointer;}
.cc-ic{width:40px;height:40px;border-radius:12px;background:var(--red-tint);color:var(--red-strong);display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;}
.cc-txt{flex:1;min-width:0;}
.cc-title{font-size:15px;font-weight:800;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.cc-meta{font-size:12px;color:var(--muted);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.recur-line{display:flex;align-items:center;gap:7px;font-size:12.5px;color:var(--muted);margin-top:2px;}
.chip.lnk{text-decoration:none;}
.wabtn{display:flex;align-items:center;justify-content:center;gap:8px;background:#25D366;color:#fff;
  border:none;border-radius:18px;padding:12px 16px;font-weight:800;width:100%;font-size:15px;min-height:48px;cursor:pointer;
  text-decoration:none;margin-bottom:14px;}
.washare{display:inline-flex;align-items:center;gap:6px;background:#25D366;color:#fff;border-radius:999px;
  padding:7px 12px;font-size:12.5px;font-weight:700;text-decoration:none;}
/* weekly focus card (S3): label, title 17/800, question + points, coach line */
.focuscard{padding:12px 16px 14px;}
.fc-title{font-size:17px;font-weight:800;margin-top:6px;line-height:1.3;}
.fc-q{font-size:12px;color:var(--muted);margin-top:4px;line-height:1.4;}
.fc-pts{margin-top:8px;display:flex;flex-direction:column;gap:4px;}
.fc-pt{font-size:13px;display:flex;gap:8px;align-items:baseline;line-height:1.35;}
.fc-pt:before{content:"•";color:var(--pitch);flex-shrink:0;}
.fc-foot{font-size:12px;color:var(--muted);margin-top:8px;line-height:1.4;}
/* a tappable row of a name in a sheet */
.pickrow{display:flex;align-items:center;gap:9px;padding:9px 2px;border-bottom:1px solid var(--line);cursor:pointer;}
.pickrow:last-child{border-bottom:none;}
.pickname{flex:1;font-weight:600;font-size:14px;min-width:110px;}
.guesttag{font-size:9px;font-weight:800;padding:2px 6px;border-radius:5px;background:#e6f0ff;color:#2563a8;
  text-transform:uppercase;letter-spacing:.05em;margin-left:6px;vertical-align:middle;}
.guesttag.ended{background:#eef0f2;color:#8a8f94;}
.updtag{display:inline-block;font-size:9px;font-weight:800;padding:2px 6px;border-radius:5px;
  background:var(--red);color:#fff;text-transform:uppercase;letter-spacing:.05em;margin-left:6px;vertical-align:middle;}
.chgrow{display:flex;gap:8px;align-items:baseline;padding:4px 0;font-size:13.5px;flex-wrap:wrap;}
.chgrow .fld{font-weight:800;font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#9b5b5e;min-width:64px;}
.chg-old{text-decoration:line-through;color:var(--muted);}
.chg-new{color:var(--red);font-weight:800;}
.staffrow{display:flex;gap:12px;padding:12px 2px;border-bottom:1px solid var(--line);align-items:flex-start;}
.staffrow:last-child{border-bottom:none;}
.savatar{width:48px;height:48px;border-radius:50%;flex-shrink:0;object-fit:cover;background:var(--pitch);
  color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:16px;}
.staffrole{font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.05em;color:var(--pitch);}
/* results (S3): compact season card, Results / Fixtures cards, match rows */
.season-mini{padding:12px 16px 14px;}
.sm-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;}
.sm-head .ghostlink,.rl-head .ghostlink{padding:4px 0;min-height:32px;display:inline-flex;align-items:center;}
.sm-body{display:flex;align-items:center;gap:12px;}
.sm-pips{display:flex;gap:6px;align-items:center;}
.pip.lg{width:26px;height:26px;border-radius:8px;font-size:11px;}
.wdl{margin-left:auto;text-align:right;}
.wdl .v{font-family:'Anton',sans-serif;font-weight:400;font-size:22px;line-height:1;}
.wdl .k{font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);margin-top:3px;}
.reslist{padding:12px 16px 4px;}
.rl-head{display:flex;justify-content:space-between;align-items:center;}
.rl-empty{font-size:13px;color:var(--muted);padding:12px 0 10px;}
.res-foot{font-size:12px;margin-top:0;padding:0 4px;}
.mrow{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:13px 0;border-bottom:1px solid var(--line);cursor:pointer;}
.mrow:last-child{border-bottom:none;}
.mrow.canc{opacity:.5;}
.mr-round{width:34px;text-align:center;flex-shrink:0;}
.mr-round .r{font-family:'Anton',sans-serif;font-weight:400;font-size:18px;line-height:1;}
/* A carnival game: a medal where the round would be, and the carnival's name on a tag line under the teams. */
.mr-round .mr-medal{display:block;margin:0 auto 2px;color:var(--red-strong);}
.mrow-tag{width:100%;display:flex;padding-left:42px;margin-top:-4px;}
.mtag{display:inline-flex;align-items:center;gap:4px;font-size:9px;font-weight:800;padding:2px 6px;border-radius:6px;background:var(--soft);color:var(--muted);max-width:100%;}
.mtag span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mr-round .d{font-size:9.5px;color:var(--muted);margin-top:2px;white-space:nowrap;}
.mr-side{flex:1;min-width:0;display:flex;align-items:center;gap:8px;}
.mr-side.away{flex-direction:row-reverse;}
.mr-side.away .mr-name{text-align:right;}
.mcrest{width:30px;height:30px;border-radius:50%;object-fit:cover;flex-shrink:0;}
.mcrest.ph{display:inline-flex;align-items:center;justify-content:center;background:var(--soft);font-size:11px;font-weight:800;color:var(--muted);}
.mr-side.ours .mcrest{box-shadow:var(--crest-ring);}
.mcrest.drawn,.hopp.drawn,.mu-crest.drawn,.du-crest.drawn,.cal-crest.drawn,.cv-crest.drawn{object-fit:contain;background:#fff;}
.mcrest.drawn,.hopp.drawn{padding:2px;}
.mu-crest.drawn{padding:3px;}
.du-crest.drawn,.cal-crest.drawn,.cv-crest.drawn{padding:1px;}
.mr-name{font-size:12px;line-height:1.25;font-weight:600;color:var(--muted);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;}
.mr-side.ours .mr-name{font-weight:800;color:var(--ink);}
.mr-centre{width:56px;text-align:center;flex-shrink:0;}
.mscore{font-family:'Anton',sans-serif;font-weight:400;font-size:20px;line-height:1;white-space:nowrap;}
.mscore.win{color:var(--win);} .mscore.loss{color:var(--red);} .mscore.draw{color:#9AA3A6;}
.mtime{font-family:'DM Mono',monospace;font-size:12px;font-weight:700;color:var(--amber);white-space:nowrap;}
.mstate{font-family:'DM Mono',monospace;font-size:12px;font-weight:500;color:var(--muted);white-space:nowrap;}
.mstate.none{font-size:11px;}
/* match detail (S3): hero, goals, video link card, who's in, match day card */
.mhero{padding:16px 16px 14px;}
.mh-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;gap:8px;}
.mh-label{font-size:11px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--pitch);}
.mh-edit{background:none;border:none;color:var(--muted);font:inherit;font-size:12px;font-weight:800;cursor:pointer;padding:4px 0;
  display:inline-flex;align-items:center;gap:4px;min-height:28px;flex-shrink:0;}
.mu-big{font-family:'Anton',sans-serif;font-weight:400;font-size:34px;line-height:1;white-space:nowrap;color:var(--pitch);}
.mu-big.win{color:var(--win);} .mu-big.loss{color:var(--red);} .mu-big.draw{color:#9AA3A6;} .mu-big.none{color:var(--muted);}
.mu-sub{font-size:10px;color:var(--muted);font-weight:700;letter-spacing:.08em;margin-top:5px;white-space:nowrap;}
.mu-sub.up{text-transform:uppercase;}
.dirpill{background:var(--soft);color:var(--ink);border-radius:999px;padding:8px 12px;font-size:12px;font-weight:800;text-decoration:none;
  flex-shrink:0;display:inline-flex;align-items:center;gap:5px;min-height:32px;}
.mpills{display:flex;gap:6px;margin-top:10px;flex-wrap:wrap;}
.mpill{border-radius:999px;padding:5px 10px;font-size:12px;font-weight:800;background:var(--soft);color:var(--muted);}
.mpill.kit{background:var(--pitch-tint);color:var(--pitch);}
.kitsw{display:flex;flex-wrap:wrap;gap:8px;}
.kitsw-b{width:30px;height:30px;border-radius:50%;border:1px solid var(--line);padding:0;cursor:pointer;flex-shrink:0;}
.kitsw-b.on{box-shadow:0 0 0 2px var(--card,#fff),0 0 0 4px var(--ink);}
.goals{padding:12px 16px 4px;}
.goalrow{width:100%;background:none;border:none;border-bottom:1px solid var(--line);padding:11px 0;display:flex;align-items:center;gap:12px;
  cursor:pointer;text-align:left;color:var(--ink);font:inherit;}
.goalrow:last-child{border-bottom:none;}
.gr-disc{width:32px;height:32px;border-radius:50%;background:var(--soft);display:inline-flex;align-items:center;justify-content:center;
  font-size:11px;font-weight:800;color:var(--muted);flex-shrink:0;}
.gr-name{flex:1;font-weight:800;font-size:14px;}
.gr-n{font-size:12px;color:var(--muted);}
.card.quiet{padding:14px 16px;font-size:13px;color:var(--muted);line-height:1.45;}
.linkcard{padding:12px 16px;display:flex;align-items:center;gap:12px;text-decoration:none;color:var(--ink);cursor:pointer;width:100%;text-align:left;font:inherit;}
.lc-ic{width:36px;height:36px;border-radius:11px;background:var(--pitch-tint);color:var(--pitch);display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;}
.lc-body{flex:1;min-width:0;}
.lc-title{display:block;font-weight:800;font-size:14px;}
.lc-sub{display:block;font-size:12px;color:var(--muted);}
.whosin{padding:12px 16px 14px;}
.wi-head{display:flex;justify-content:space-between;align-items:center;gap:8px;}
.wi-count{font-size:12px;color:var(--muted);font-weight:600;white-space:nowrap;}
.softbtn{margin-top:10px;width:100%;background:var(--soft);color:var(--ink);border:none;border-radius:13px;padding:12px;font:inherit;
  font-size:14px;font-weight:800;cursor:pointer;min-height:44px;}
/* who's in (S6): Game / Training segmented, three count tiles, the list sorted
   in → out → no reply, the coach's nudge, the footnote. Cards inside the column
   drop their own bottom margin — the column's gap spaces them. */
.wi-screen{display:flex;flex-direction:column;gap:var(--card-gap);}
.wi-screen>.card{margin-bottom:0;}
.wi-seg{display:flex;background:var(--seg-track);border-radius:var(--r-seg);padding:3px;gap:3px;}
.wi-seg button{flex:1;border:none;border-radius:var(--r-seg-thumb);padding:10px;font:inherit;font-size:13px;font-weight:800;cursor:pointer;min-height:40px;
  background:transparent;color:var(--muted);}
.wi-seg button.on{background:#fff;color:var(--ink);box-shadow:var(--seg-thumb-shadow);}
.wi-tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;}
.wi-tile{background:#fff;border:1px solid var(--line);border-radius:14px;padding:12px 8px;text-align:center;color:var(--muted);}
.wi-tile .v{font-family:'Anton',sans-serif;font-weight:400;font-size:26px;line-height:1;}
.wi-tile .k{font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;margin-top:5px;}
.wi-tile.in{background:var(--green-tint);border-color:var(--green-tint);color:var(--green-strong);}
.wi-tile.out{background:var(--red-tint);border-color:var(--red-tint);color:var(--red-strong);}
.wi-list{padding:4px 16px;}
.wi-empty{font-size:13px;color:var(--muted);padding:12px 0;}
.av-row{display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--line);}
.av-row:last-child{border-bottom:none;}
.av-row.mine{background:var(--row-mine);}
.av-body{flex:1;min-width:0;}
.av-name{display:flex;align-items:center;gap:6px;font-weight:800;font-size:14px;min-width:0;}
.av-hint{font-size:12px;color:var(--muted);margin-top:1px;display:flex;align-items:center;gap:4px;flex-wrap:wrap;}
.av-reason{border:none;border-radius:999px;padding:3px 8px;font:inherit;font-size:11px;font-weight:800;background:var(--soft);color:var(--ink);cursor:pointer;}
.av-seg{display:flex;background:var(--soft);border-radius:12px;padding:3px;gap:2px;flex-shrink:0;}
.av-seg button{border:none;border-radius:10px;padding:8px 12px;font:inherit;font-size:13px;font-weight:800;cursor:pointer;min-height:36px;
  background:transparent;color:var(--muted);}
.av-seg button.in.on{background:var(--green-strong);color:#fff;}
.av-seg button.out.on{background:var(--red-strong);color:#fff;}
.av-row .rr-btn{padding:8px 12px;min-height:34px;}
.st-pill{border-radius:999px;padding:5px 10px;font-size:11px;font-weight:800;flex-shrink:0;white-space:nowrap;background:var(--soft);color:var(--muted);}
.st-pill.in{background:var(--green-tint);color:var(--green-strong);} .st-pill.out{background:var(--red-tint);color:var(--red-strong);}
.nudge{width:100%;background:#25D366;color:#fff;border:none;border-radius:13px;padding:14px;font:inherit;font-size:15px;font-weight:800;cursor:pointer;
  min-height:48px;display:flex;align-items:center;justify-content:center;gap:8px;}
.fam-direct{margin:-4px 4px 0;}
.fam-direct summary{font-size:12px;font-weight:800;color:var(--muted);cursor:pointer;padding:6px 0;list-style:none;display:flex;align-items:center;gap:4px;min-height:32px;}
.fam-direct summary::-webkit-details-marker{display:none;}
.fd-row{display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--line);}
.fd-row:last-child{border-bottom:none;}
.fd-body{flex:1;min-width:0;}
.fd-name{font-weight:800;font-size:13px;}
.fd-who{font-size:12px;color:var(--muted);}
.fd-link{background:var(--soft);color:var(--ink);border-radius:999px;padding:6px 10px;font-size:11px;font-weight:800;text-decoration:none;flex-shrink:0;min-height:28px;display:inline-flex;align-items:center;}
.fd-none{font-size:11px;color:var(--muted);}
.wi-foot{font-size:12px;color:var(--muted);padding:0 4px;line-height:1.45;}
.dc-meta{font-size:12px;color:var(--muted);margin-top:3px;line-height:1.4;}
.sw{width:38px;height:22px;border-radius:999px;background:#D9D3D4;position:relative;flex-shrink:0;transition:background .18s}
.sw::after{content:"";position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.2);transition:transform .18s cubic-bezier(.2,.8,.2,1)}
.sw.on{background:var(--pitch)} .sw.on::after{transform:translateX(16px)}
.pips{display:flex;gap:6px;flex:1} .pips i{width:26px;height:26px;border-radius:50%;background:var(--soft);display:block} .pips i.on{background:var(--pitch)}
/* small helpers for the coach settings cards and ratings */
button.sw{border:none;padding:0;cursor:pointer}
.pips i{cursor:pointer}
.swrow{display:flex;align-items:center;gap:10px;padding:9px 0;border-bottom:1px solid var(--line)} .swrow:last-child{border-bottom:none}
.rule{display:flex;align-items:center;gap:9px;padding:9px 0;border-bottom:1px solid var(--line)} .rule .n{width:22px;font-family:'Anton';font-size:15px;color:var(--muted);text-align:center} .rule .bi{font-size:9.5px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;background:var(--soft);color:var(--muted);border-radius:999px;padding:2px 7px} .rule.off{opacity:.5}
`;

/* ============================================================
   SHARED BITS FOR THE COACH FEATURES
   Nothing here touches window.storage: every write goes through its own
   narrow JSON route (team-settings, player-coach, plan).
============================================================ */
// The headers that name the team and hat the hub was opened with
// (lib/pageView.js headersFor), for every request the hub and its parts make.
// A request can go after the hub has been left: one that waits on a photo, a
// fetch or an earlier save, say, then goes once Back has opened the league
// page for another team. It still names the hub's own team, never the page
// open by then, or the hub's whole document could be saved over that team's.
// Undefined with no view (the preview, a page from before views): requests
// then go by the page view as it is, as they always have.
const PageNamed = createContext(undefined);

// POST a JSON body; resolves to the parsed response and throws (with the
// server's error message when it sent one) on a non-2xx status. `named`: the
// page headers to send (lib/pageView.js apiFetch), the hub's own (PageNamed).
async function fetchJson(url, body, { signal, named } = {}) {
  const res = await apiFetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), ...(signal ? { signal } : {}) }, named);
  let json = null;
  try { json = await res.json(); } catch {}
  if (!res.ok) {
    const err = new Error(json?.error || ("Request failed (" + res.status + ")"));
    err.status = res.status;
    err.said = typeof json?.error === "string" && json.error !== ""; // the server gave its own words
    throw err;
  }
  return json;
}
const SAVE_ERROR = "Couldn't save — try again.";
// A plan save the server refused, in words for the planner's header ("Not
// saved: …"): sending it again will not help. Null for anything else (no
// signal, the server erring, a time out): those are tried again.
const planRefusal = (status) => ({
  400: "part of this plan is no longer on the team",
  401: "sign in again",
  403: "you can't change this plan",
  404: "this game has been removed",
  409: "pick your team again"
})[status] || null;
// A refusal (403: read-only view-as, or not a coach) carries a message written
// for the user; anything else is a transient failure worth retrying.
const saveErrorText = (e) => (e?.status === 403 && e.message ? e.message : SAVE_ERROR);
// The words of a refusal written for the person (read only while viewing as
// someone, or a page for a team or hat they can't use now: reload), or "".
// A bare "forbidden" isn't written for anyone.
const toldWhy = (e) => (e?.status === 403 && typeof e.said === "string" && e.said && e.said !== "forbidden" ? e.said : "");
// A 403's words, read from the answer (only a 403's: the rest aren't shown).
const refusalOf = async (res) => {
  if (res.status !== 403) return "";
  try { const json = await res.json(); return typeof json?.error === "string" ? json.error : ""; } catch { return ""; }
};
const MAX_RULES = 20;

function Switch({ on, label, onClick, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={!!on} aria-label={label} disabled={disabled}
      className={"sw" + (on ? " on" : "")} onClick={onClick} />
  );
}

const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "";
// "Seyjan" / "Seyjan and Milo" / "Seyjan, Milo and Ada"
const joinNames = (names) => names.length <= 1 ? names.join("") : names.slice(0, -1).join(", ") + " and " + names[names.length - 1];

// Where a fixture sits on the Availability -> Plan -> Live -> Record path.
// Pure (reads only the team document) so the Match day card renders straight
// from data and tests can drive every state through the UI.
function matchDayStages(data, f, todayISO) {
  // Availability follows rosterForFixture: an RSVP or a coach override in the
  // planner (plan.overrides) settles a player, so the red dot and the "hasn't
  // replied" line drop the moment the coach marks a no-reply player in or out.
  const roster = rosterForFixture(data, f, f.plan?.overrides || {});
  const byId = Object.fromEntries((data?.players || []).map((p) => [p.id, p]));
  const counts = { in: 0, out: 0, nr: 0 };
  const noReply = [];
  roster.forEach((r) => {
    if (r.noReply) { counts.nr++; noReply.push(byId[r.id] || r); }
    else if (r.available) counts.in++;
    else counts.out++;
  });
  const availDone = roster.length > 0 && counts.nr === 0;

  const format = resolveFormat(data, f);
  const outfield = (Number(format.playersOnField) || 0) - (format.hasGK ? 1 : 0);
  let rows = parseFormation(format.formation);
  if (rows.reduce((s, n) => s + n, 0) !== outfield) rows = parseFormation(fallbackFormation(outfield));
  const positions = makePositions(rows, !!format.hasGK);
  const subTimes = f.plan?.subTimes ?? computeAutoSubs(format.gameLength, format.periods, format.subInterval);
  const segments = computeSegments(format.gameLength, format.periods, subTimes);
  const blocks = sanitizeAssignments(f.plan?.assignments, segments, positions, roster);
  const rawBlocks = Array.isArray(f.plan?.assignments) ? f.plan.assignments : null;
  const planExists = !!rawBlocks && rawBlocks.some((b) => Object.keys(b || {}).length > 0);
  const planDone = !!rawBlocks && blocks.length > 0 && blocks.every((b) => positions.every((p) => !!b[p.key]));
  const planState = planDone ? "done" : planExists ? "now" : "upcoming";

  const hasRecord = !!f.record;
  const isToday = !!f.dateISO && f.dateISO === todayISO;
  return {
    counts, noReply, isToday,
    stages: [
      {
        key: "availability", name: "Availability", state: availDone ? "done" : "now",
        sub: availDone ? `${counts.in} in · ${counts.out} out` : `${counts.in} in · ${counts.out} out · ${counts.nr} no reply`
      },
      {
        key: "plan", name: "Plan", state: planState,
        sub: planDone ? `Lineup set · ${blocks.length} ${blocks.length === 1 ? "block" : "blocks"}` : planExists ? "Gaps to fill" : "Not started"
      },
      {
        key: "live", name: "Live", state: hasRecord ? "done" : isToday ? "now" : "upcoming",
        sub: f.time ? "Kick-off " + f.time : "Kick-off time not set"
      },
      { key: "record", name: "Record", state: hasRecord ? "done" : "upcoming", sub: hasRecord ? "Saved" : "After full time" }
    ]
  };
}

/* ============================================================
   APP
============================================================ */
// Sub-screens pushed over a root tab, with their header title and kicker.
// Settings is titled inline (its kicker is the team name).
const SUB_TITLES = {
  duties: ["Duties", "Fruit and goalkeeper rota"],
  stats: ["Stats", "Season"] // kicker completed with the season label below
};
// The Duties kicker names the duties this team runs: "Fruit and goalkeeper
// rota" (the default), "Fruit, goalkeeper and jersey rota", "Fruit rota", …
const dutiesKicker = (team) => {
  const words = enabledDuties(team).map((k) => DUTY_DEFS[k].word);
  if (!words.length) return "Turned off for this team";
  const s = joinNames(words) + " rota";
  return s[0].toUpperCase() + s.slice(1);
};

// view: the team, hat and view-as this page was opened with (app/page.jsx).
// Every request names it: the hub and its parts pass its headers themselves
// (pageNamed, PageNamed), as a request can go after the hub has been left.
// DashboardHost also sets it as the page view (lib/pageView.js).
export default function App({ view } = {}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  // A load that failed: null until one does, then the words to show (empty
  // for the usual ones). Nothing is shown or saved in the document's place.
  const [loadFailed, setLoadFailed] = useState(null);
  // Chrome navigation: `tab` is the active bottom-nav root; `stack` holds the
  // sub-screens pushed on top of it as { id, payload } (duties, stats,
  // settings, match, whosin), last on top.
  const [tab, setTab] = useState("home");
  const [stack, setStack] = useState([]);
  // Coach mode: the server-resolved role decides it (no toggle).
  const [isCoach, setIsCoach] = useState(false);
  const [modal, setModal] = useState(null); // {type, payload}
  // The month the Calendar tab shows ({ year, month }) within the team's
  // season window. Lives here so the root header's kicker can read it. Until
  // the user navigates (or if the season changes under it) it is today's month
  // when that falls inside the window, else the season's first month.
  const [calMonthPick, setCalMonth] = useState(null);
  // Server-side identity/role. undefined until /api/me has answered; null
  // when the call failed; the account payload otherwise. Nothing coach-shaped
  // renders without it: with no answer the page is read only.
  const [me, setMe] = useState(undefined);
  // AI assistants (/connect): null while they're off on this site (or the
  // person is viewing as someone else, or not signed in with an account),
  // else how many changes an assistant has asked this person to approve.
  // Read again whenever the page comes back into view: the person asks in
  // their assistant's app, then comes back here.
  const [aiWaiting, setAiWaiting] = useState(null);
  const [remTick, setRemTick] = useState(0); // the weekly reminder was shared: both places read it again
  // Toast: one short line saying what just happened (a refused write, an
  // undone save). 2.2s, then gone. Every notice surfaces here.
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const showToast = useCallback((msg) => {
    clearTimeout(toastTimer.current);
    setToast(msg);
    toastTimer.current = setTimeout(() => setToast(null), 2200);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);
  const setNotice = showToast;
  // Header condenses (kicker hidden) after 24px of window scroll — the .fqd
  // column is the page, so the window is what scrolls.
  const [condensed, setCondensed] = useState(false);
  useEffect(() => {
    const onScroll = () => setCondensed((window.scrollY || 0) > 24);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  // The nav slides away while a text field anywhere in .fqd has focus. React's
  // onFocus/onBlur on the root are focusin/focusout, so they bubble from inputs.
  const [typing, setTyping] = useState(false);
  const isTextField = (el) => !!(el && el.matches && el.matches("input,textarea,select")) && !/^(checkbox|radio)$/i.test(el.type || "");
  const onFocusIn = (e) => { if (isTextField(e.target)) setTyping(true); };
  const onFocusOut = (e) => { if (isTextField(e.target)) setTyping(false); };
  // Account mode: the server-resolved role IS coach mode.
  useEffect(() => { if (me) setIsCoach(me.role === "coach"); }, [me]);
  // The group of Team settings showing (SETTINGS_GROUPS, or "all"). Kept here
  // so leaving Settings and coming back lands on the same group.
  const [settingsGroup, setSettingsGroup] = useState("team");
  // /?settings=1 (the Team tab on the club admin page) opens Settings, for a coach.
  useEffect(() => {
    if (!isCoach || typeof window === "undefined") return;
    let wanted = false;
    try { wanted = new URLSearchParams(window.location.search).get("settings") === "1"; } catch {}
    if (!wanted) return;
    try { window.history.replaceState(null, "", window.location.pathname); } catch {}
    setStack((st) => (st.some((x) => x.id === "settings") ? st : [...st, { id: "settings" }]));
  }, [isCoach]);
  // Club admin, My teams and the splash pages wear this team's club colours too
  // (app/layout.jsx reads the cookie this keeps, lib/clubTheme.js).
  const teamClub = data?.team?.club, teamName = data?.team?.name;
  useEffect(() => { if (teamClub !== undefined || teamName !== undefined) rememberClub({ club: teamClub, name: teamName }); }, [teamClub, teamName]);
  const scrollTop = () => { const el = typeof document !== "undefined" && (document.scrollingElement || document.documentElement); if (el) el.scrollTop = 0; };
  // push("duties") or push("match", { fixtureId }) — a bare id is normalised.
  const push = useCallback((id, payload) => { setStack((s) => [...s, typeof id === "string" ? { id, payload } : id]); scrollTop(); }, []);
  const back = useCallback(() => { setStack((s) => s.slice(0, -1)); scrollTop(); }, []);
  const goTab = (id) => { setTab(id); setStack([]); scrollTop(); };
  // Match detail is a pushed screen that re-reads its fixture from data on
  // every render, so RSVPs and plan saves show live.
  const openMatch = useCallback((f) => push("match", { fixtureId: f.id }), [push]);
  // Player profile (S5) works the same way: pushed, re-read from data each render.
  const openPlayer = useCallback((p) => push("player", { playerId: p.id }), [push]);
  // Latest data for optimistic writes to roll back to (persist/savePlan are
  // stable callbacks, so they read it through a ref rather than a dep).
  const dataRef = useRef(null);
  dataRef.current = data;
  // The team this page loaded: the one it was opened for, and the one the
  // server named its document for (lib/clientStorage), or null when neither
  // said.
  const teamRef = useRef(view?.team || null);
  // The headers naming this page's own team and hat, on every request it
  // makes (PageNamed, above). Taken once, as the page was opened.
  const [pageNamed] = useState(() => (view ? headersFor(view) : undefined));

  // load
  useEffect(() => {
    (async () => {
      let r;
      try {
        r = await window.storage.get(KEY, true, pageNamed);
      } catch (e) {
        // Nothing was read, so nothing is written: the team's document may
        // well be there, and a sample saved in its place would replace it.
        setLoadFailed(e?.status === 403 && e.message ? e.message : "");
        setLoading(false);
        return;
      }
      // An answer for a team other than the page's own is never taken, and
      // nothing is written in its place: the page names its team on every
      // request, so this is only ever an answer that didn't.
      if (view?.team && r?.team && r.team !== view.team) {
        setLoadFailed(OTHER_TEAM);
        setLoading(false);
        return;
      }
      try {
        if (r && r.value) { teamRef.current = r.team || teamRef.current; setData(JSON.parse(r.value)); }
        // A team with no document yet starts from the sample.
        else { const s = sampleData(); setData(s); try { await window.storage.set(KEY, JSON.stringify(s), true, pageNamed); } catch {} }
      } finally { setLoading(false); }
    })();
    // The server knows who we are, and what role they hold here.
    apiFetch("/api/me", { cache: "no-store" }, pageNamed)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setMe(j?.mode === "account" ? j : null))
      .catch(() => setMe(null));
  }, []);

  useEffect(() => {
    if (!me || me.viewingAs) { setAiWaiting(null); return; }
    let live = true;
    const look = () => {
      if (document.visibilityState === "hidden") return;
      fetch("/api/mcp-approvals", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => { if (live) setAiWaiting(Number.isInteger(j?.waiting) ? j.waiting : null); })
        .catch(() => {});
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => { live = false; document.removeEventListener("visibilitychange", look); };
  }, [me]);

  const saveFailed = (e) => {
    const msg = e && e.message ? String(e.message) : "";
    setNotice("Couldn't save — your change was undone." + (msg ? " " + msg : ""));
  };

  // Whole-document write. Optimistic, but undone (and announced) when storage
  // refuses; a super admin viewing as someone else never writes at all.
  // Resolves true once saved, false when it was refused.
  // It says which of the team's details it changes (teamChanged): the server
  // keeps every other one as stored (lib/protect.js), so a detail another
  // coach or Club admin has changed since this page loaded isn't put back by
  // this page saving a score, say.
  const persist = useCallback(async (next) => {
    if (me?.viewingAs || view?.viewingAs) { setNotice(`Read only while viewing as ${me?.viewingAs || "someone else"}.`); return false; }
    const prev = dataRef.current;
    setData(next);
    const docChanged = changedKeys(prev, next), teamChanged = changedKeys(prev?.team, next?.team);
    const body = { ...next, docChanged, teamChanged };
    try {
      const saved = await window.storage.set(KEY, JSON.stringify(body), true, pageNamed);
      // The number it was saved as, for this page's next save (lib/saveGuard.js).
      if (Number.isInteger(saved?.rev)) setData((cur) => (cur && typeof cur === "object" ? { ...cur, _rev: saved.rev } : cur));
      return true;
    } catch (e) {
      console.error(e);
      // Another page or an AI assistant saved the team since this page
      // loaded it: this save would have undone that, so it was refused. The
      // page loads the team again, and the coach makes the change again.
      if (e?.stale) {
        try {
          const r = await window.storage.get(KEY, true, pageNamed);
          if (r && r.value && !(view?.team && r.team && r.team !== view.team)) setData(JSON.parse(r.value));
          else setData((cur) => undoChanges(cur, prev, next, docChanged, teamChanged));
        } catch { setData((cur) => undoChanges(cur, prev, next, docChanged, teamChanged)); }
        setNotice(e.message);
        return false;
      }
      setData((cur) => undoChanges(cur, prev, next, docChanged, teamChanged)); saveFailed(e); return false;
    }
  }, [me, view, pageNamed]);

  // Local-only patch: the narrow routes have already written the field, so
  // only React state needs to catch up (never a whole-document storage write).
  // An answer to a save made before the hub was left and opened again goes to
  // the hub now on screen (saves.to, below).
  const patchLocal = useCallback((fn) => (saves.to || setData)((d) => (d ? fn(d) : d)), []); // eslint-disable-line react-hooks/exhaustive-deps
  // A save that waits its turn (those queued below) can go after this page
  // has been left (a client-side Back to the league page, say), when the
  // page's view is another page's or none: each names this page's own team
  // and hat (pageNamed), as every request from this page does.
  // The page's saves (below) are kept for the tab, one set per team and hat
  // (lib/tabSaves.js): a hub left and opened again joins the saves still out
  // rather than sending a second beside them. `to` is the page on screen, so
  // an answer to a save made before the hub was left reaches the hub now
  // showing (patchLocal, above).
  const [saves] = useState(() => tabSaves(pageNamed?.["X-Page-Team"] ? JSON.stringify(pageNamed) : "", () => {
    const set = { to: null, data: null, queues: new Map() };
    const patch = (fn) => set.to?.((d) => (d ? fn(d) : d));
    // The match format's saves are queued here rather than in its card, so they
    // outlive Team settings being left and opened again (formatSaveQueue).
    set.formatSaves = formatSaveQueue(patch, pageNamed);
    // The competition squads' saves too, one per competition, with what was
    // said about each one's last save (CompetitionSquadsCard).
    set.squadSaves = { writes: {}, said: {}, show: null, players: () => set.data?.current?.players || [] };
    return set;
  }, idleAsNew));
  useEffect(() => {
    saves.to = setData;
    saves.data = dataRef;
    return () => { if (saves.to === setData) { saves.to = null; saves.data = null; } };
  }, [saves]);
  const formatSaves = { current: saves.formatSaves };
  const squadSaves = { current: saves.squadSaves };
  // The other saves made on every tap (Parents can see, each player's ratings
  // and note, each game's plan) queue here too, one queue per thing saved
  // (lib/saveQueue.js), so a card or screen left and opened again joins the
  // same queue rather than starting a second save beside it.
  const queues = { current: saves.queues };
  const queueFor = useCallback((key, send, options) => {
    let q = queues.current.get(key);
    if (!q) { q = saveQueue((value, signal) => send(value, signal, pageNamed), options); queues.current.set(key, q); }
    return q;
  }, [pageNamed]);
  // The game whose planner is open, if any: while it is, the planner says
  // itself when its game's save fails and tries again, and the page keeps
  // quiet. A failure for another game waits until the planner is closed, as
  // a notice under a full-screen planner would go unseen.
  const plannerOpenRef = useRef(null);
  const heldNoticeRef = useRef("");
  useEffect(() => {
    plannerOpenRef.current = modal?.type === "plan" ? (modal.payload?.id ?? null) : null;
    if (!plannerOpenRef.current && heldNoticeRef.current) { setNotice(heldNoticeRef.current); heldNoticeRef.current = ""; }
  }, [modal]); // eslint-disable-line react-hooks/exhaustive-deps
  // A plan save with an edit in it is out or waiting for this game (the
  // planner opened again while one is out sends what it shows, behind it, and
  // hears its own answer). A save of the plan as opened does not count.
  const planSaving = useCallback((fixtureId) => { const q = queues.current.get("plan:" + fixtureId); return !!(q?.pending() && q.edited); }, []);

  // Game-plan autosave: update local state and write ONLY this fixture's plan
  // through the narrow /api/plan endpoint (never the whole team document, so a
  // mid-game save can't clobber an RSVP that landed moments earlier).
  // The plan's first-block keeper writes back to the fixture's in-goal duty
  // (gk) when the planner passes one; with a keeper each half or third, each
  // period's keeper to its own slot (lib/dutyRotation.js keeperPatch).
  // Suggest (the AI lineup fill): the server checks the coach may use it,
  // calls the model and returns the filled plan; the planner applies it.
  const suggestLineup = useCallback(async (fixtureId, plan) => {
    const res = await apiFetch("/api/suggest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fixtureId, plan })
    }, pageNamed);
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j?.error || "Couldn't reach the assistant. Auto-fill still works.");
    return j;
  }, [pageNamed]);
  // A parent with a game's live lineup open follows it: the game's plan
  // (lineup, clock, live score) is re-fetched every 15 seconds and when they
  // come back to the page, and only the plans, and who they can name, are
  // taken from it (lib/liveGame followPlans). Never for a coach: their
  // planner is what everyone else follows. Fetched directly, not through
  // window.storage, whose every read also kicks off a schedule sync.
  const followingLive = modal?.type === "plan" && !isCoach && me !== undefined;
  useEffect(() => {
    if (!followingLive) return;
    let stopped = false;
    // Requests can overlap on a weak signal: an answer older than one
    // already taken is dropped, so the screen never steps back.
    let asked = 0, taken = 0;
    const pull = async () => {
      if (document.visibilityState !== "visible") return;
      const mine = ++asked;
      try {
        const res = await apiFetch("/api/data", { cache: "no-store" }, pageNamed);
        if (!res.ok) return;
        // The answer's team comes from cookies, which another tab can change
        // (My teams, Viewing as). One for a team other than this page's is
        // not taken, or that team's players and squads would join this one.
        const team = answerTeam(res);
        if (team && teamRef.current && team !== teamRef.current) return;
        const fresh = await res.json();
        if (stopped || mine < taken) return;
        taken = mine;
        setData((d) => followPlans(d, fresh));
      } catch {}
    };
    pull();
    const id = setInterval(pull, 15000);
    document.addEventListener("visibilitychange", pull);
    return () => { stopped = true; clearInterval(id); document.removeEventListener("visibilitychange", pull); };
  }, [followingLive]);

  // Resolves true once the server has kept this plan (or a newer one sent in
  // its place); false when it has not, and trying again may help; a reason
  // (words for the planner) when the server refused it and trying again will
  // not help; null when it cannot be saved at all (a super admin viewing as
  // someone: read only). One save per game is out at a time and the newest
  // plan waits its turn, a failed one's keeper going with it (lib/saveQueue.js).
  // The page shows the newest plan at once. When the last word is a failure
  // and that game's planner is open, the planner holds the plan, says so and
  // sends it again, so the page leaves it be (a refusal aside, which is not
  // sent again). Otherwise only that game's plan, and its keeper if the save
  // carried one, go back to what the server last kept, and the page says so.
  const savePlan = useCallback(async (fixtureId, plan, gk, { opening = false } = {}) => {
    // The in-goal slots a game holds (gk, and gk2-gk4 with a keeper each period).
    const keeperFields = (f) => Object.fromEntries(GK_SLOTS.filter((k) => f && k in f).map((k) => [k, f[k]]));
    if (me?.viewingAs || view?.viewingAs) { setNotice(`Read only while viewing as ${me?.viewingAs || "someone else"}.`); return null; }
    const setGame = (fn) => patchLocal((d) => ({ ...d, fixtures: (d.fixtures || []).map((f) => (f.id === fixtureId ? fn(f) : f)) }));
    const q = queueFor("plan:" + fixtureId, async (body, signal, named) => {
      const res = await apiFetch("/api/plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal }, named);
      if (!res.ok) throw Object.assign(new Error("plan save " + res.status), { status: res.status, said: await refusalOf(res) });
      return true;
    }, { merge: (older, newer) => ({ ...newer, ...(newer.gk === undefined && older.gk !== undefined ? { gk: older.gk } : {}) }) });
    // What the server holds is read from the page once, before this game's
    // first save; after that the queue keeps it. (The page can hold a newer
    // plan the server has not kept, while the planner sends it again.)
    if (q.kept === undefined) {
      const f = (dataRef.current?.fixtures || []).find((x) => x.id === fixtureId);
      q.kept = { plan: f?.plan, keepers: keeperFields(f) };
    }
    // Whether a save out or waiting for this game carries an edit, not only the
    // plan as a planner opened it (a phone that only looks). Once a run holds an
    // edit it keeps the mark: no planner today sends an opening save while an
    // edit is out (planSaving stops it), but one must never clear the mark.
    q.edited = (q.pending() && q.edited) || !opening;
    setGame((f) => ({ ...f, plan, ...(gk !== undefined ? keeperPatch(gk) : {}) }));
    const r = await q.save({ fixtureId, plan, ...(gk !== undefined ? { gk } : {}) });
    if (r.ok) {
      q.kept = r.value.gk !== undefined ? { plan: r.value.plan, keepers: { ...q.kept?.keepers, ...keeperPatch(r.value.gk) } } : { ...q.kept, plan: r.value.plan };
      return true;
    }
    if (r.newer) return false;
    console.error("Could not save game plan:", r.error);
    const why = toldWhy(r.error);
    const reason = why || planRefusal(r.error?.status);
    if (plannerOpenRef.current === fixtureId && !reason) return false;
    setGame((f) => {
      const back = { ...f, plan: q.kept?.plan };
      if (r.value.gk === undefined) return back;
      // The keepers the save carried (one, or one each period) go back too.
      for (const k of Object.keys(keeperPatch(r.value.gk))) {
        if (k in (q.kept?.keepers || {})) back[k] = q.kept.keepers[k]; else delete back[k];
      }
      return back;
    });
    // Only the plan as opened, never edited: put back without a word.
    if (!q.edited) return reason || false;
    if (plannerOpenRef.current !== fixtureId) {
      const said = why ? `Couldn't save the game plan — it's back to the last one saved. ${why}`
        : `Couldn't save the game plan${reason ? ` (${reason})` : ""} — it's back to the last one saved.`;
      if (plannerOpenRef.current) heldNoticeRef.current = said; else setNotice(said);
    }
    return reason || false;
  }, [me, view, queueFor]);

  const stats = useMemo(() => data ? computeStats(data) : null, [data]);
  // The next game is the soonest one, except for a family whose children are
  // all outside its competition's squad: they get the next game one of their
  // children is in.
  const next = useMemo(() => data ? nextFixtureFor(data, ownPlayers(data, { isCoach, me }).map((p) => p.id)) : null, [data, isCoach, me]);

  // A pushed match / who's-in screen whose fixture has gone (deleted from the
  // editor, or by a sync) pops itself rather than rendering nothing; a player
  // screen does the same once its player is removed.
  useEffect(() => {
    const top = stack[stack.length - 1];
    if (!data || !top) return;
    if (top.id === "match" && !(data.fixtures || []).some((f) => f.id === top.payload?.fixtureId)) back();
    if (top.id === "whosin" && !whosInEvents(data, top.payload)) back();
    if (top.id === "player" && !(data.players || []).some((p) => p.id === top.payload?.playerId)) back();
  }, [data, stack, back]);

  if (loadFailed !== null) {
    return (
      <div className="fqd"><style>{CSS}</style>
        <div className="empty" style={{ paddingTop: 120 }}>
          <div className="disp">Couldn't load the team</div>
          <div className="note">{loadFailed || "Check your connection, then try again."}</div>
          <button type="button" className="btn" style={{ maxWidth: 240, marginTop: 16 }} onClick={() => window.location.reload()}>Try again</button>
        </div>
      </div>
    );
  }
  if (loading || !data) {
    return (
      <div className="fqd"><style>{CSS}</style>
        <div className="empty" style={{ paddingTop: 120 }}><div className="disp">Loading…</div></div>
      </div>
    );
  }

  // The server-resolved role decides coach mode (parents, viewers and club
  // admins are read-only; the server blocks their writes regardless).
  const account = !!me;
  // The hat being worn on this team, for the header chip.
  const currentHat = me
    ? ((me.hats || []).find((h) => h.role === me.role) || { role: me.role, playerNames: me.playerNames, staffRole: me.staffRole, admin: me.admin })
    : null;
  const hatText = me ? (me.role || !me.admin ? hatLabel(currentHat) : "Super admin") : "";
  const isAdmin = !!(me && (me.admin || me.clubAdmin || me.clubFallback));
  // Wear a hat: the choice lives in two plain cookies the server
  // validates on every request — a cookie can only narrow what the login holds.
  const wear = (slug, role) => {
    const maxAge = 60 * 60 * 24 * 180;
    document.cookie = `team_slug=${encodeURIComponent(slug)}; path=/; max-age=${maxAge}; samesite=lax`;
    document.cookie = `act_as=${encodeURIComponent(role)}; path=/; max-age=${maxAge}; samesite=lax`;
    window.location.href = "/";
  };
  const signOutEverywhere = async () => {
    const expire = (k) => { document.cookie = `${k}=; path=/; max-age=0; samesite=lax`; };
    expire("team_slug"); expire("act_as");
    // A phone that once used a team code may still hold who replied from it.
    document.cookie.split(";").map((c) => c.split("=")[0].trim()).filter((k) => k.startsWith("whoami_")).forEach(expire);
    try { await fetch("/api/logout", { method: "POST" }); } catch {}
    try { await signOut({ callbackUrl: "/login" }); } catch { window.location.href = "/login"; }
  };
  // What the header shows: a root tab (crest + team) or a pushed sub-screen (back + title).
  const top = stack.length ? stack[stack.length - 1] : null;
  const screen = top ? top.id : tab;
  const screenPayload = top ? top.payload : undefined;
  const isSub = stack.length > 0;
  // The fixture behind a pushed match screen, read live from data.
  const screenFixture = screen === "match" ? (data.fixtures || []).find((f) => f.id === screenPayload?.fixtureId) || null : null;
  // A carnival game is titled with its carnival ("Winter carnival") rather than a round.
  const screenCarnival = screenFixture ? carnivalOf(data, screenFixture) : null;
  // The game / training pair behind a pushed Who's in screen (S6), and the
  // Game / Training control's choice, kept on the stack payload so the header
  // kicker follows the shown event.
  const whosIn = screen === "whosin" ? whosInEvents(data, screenPayload) : null;
  const setWhosInShow = (show) => setStack((s) => s.length ? [...s.slice(0, -1), { ...s[s.length - 1], payload: { ...(s[s.length - 1].payload || {}), show } }] : s);
  // The player behind a pushed player screen, read live from data (S5).
  const screenPlayer = screen === "player" ? (data.players || []).find((p) => p.id === screenPayload?.playerId) || null : null;
  const roundOf = (f) => roundLabel(f);
  // The team's season window drives the Calendar range, the Stats kicker and
  // the ICS export; the shown calendar month is resolved against it.
  const season = teamSeason(data.team);
  const calMonths = seasonMonths(season);
  const calMonth = (calMonthPick && calMonths.find((m) => sameMonth(m, calMonthPick))) || defaultCalMonth(calMonths);
  const subTitle = screen === "settings" ? ["Team settings", data.team.name]
    : screen === "match" ? [screenCarnival?.title || roundOf(screenFixture) || "Match", screenFixture ? `${sideOf(data, screenFixture) ? sideOf(data, screenFixture) + " · " : ""}vs ${screenFixture.opponent} · ${fmtDate(screenFixture.dateISO)}` : ""]
    : screen === "whosin" ? ["Who's in", !whosIn ? ""
      : whosIn.show === "session" ? (isCarnival(whosIn.session.s)
        ? `Carnival · ${whosIn.session.s.title} · ${fmtDate(whosIn.session.occ)}`
        : `${whosIn.session.s.title} · ${fmtDate(whosIn.session.occ)}${whosIn.session.s.time ? " " + whosIn.session.s.time : ""}`)
      : `${roundOf(whosIn.game) ? roundOf(whosIn.game) + " " : ""}vs ${whosIn.game.opponent} · ${fmtDate(whosIn.game.dateISO)}${whosIn.game.time ? " " + whosIn.game.time : ""}`]
    : screen === "player" ? [playerFullName(screenPlayer) || "Player", screenPlayer ? [screenPlayer.number ? `#${screenPlayer.number}` : "", screenPlayer.position || ""].filter(Boolean).join(" · ") : ""]
    : screen === "duties" ? [SUB_TITLES.duties[0], dutiesKicker(data.team)]
    : screen === "stats" ? [SUB_TITLES.stats[0], `Season ${seasonLabel(season)}`]
    : (SUB_TITLES[screen] || [screen, ""]);
  // On a game's own screens (match detail, and Who's in while it shows the
  // game rather than training) the header carries the opposition's crest
  // beside the back button, the way the root header carries ours.
  const headGame = screen === "match" ? screenFixture || null
    : screen === "whosin" && whosIn && whosIn.show !== "session" ? whosIn.game : null;
  const headOpp = headGame ? headGame.opponent || "" : "";
  const chipLabel = account ? hatText : "Parent";
  // Root kicker: the shown month on Calendar, "n players · m coaches" on Squad,
  // division · age group elsewhere.
  const squadKicker = () => {
    const n = squadPlayers(data, isCoach).length, m = getStaff(data.team).filter((s) => s.name).length;
    return `${n} ${n === 1 ? "player" : "players"} · ${m} ${m === 1 ? "coach" : "coaches"}`;
  };
  const rootKicker = tab === "calendar" ? monthYearLabel(calMonth) : tab === "squad" ? squadKicker() : [data.team.division, data.team.ageGroup].map((v) => String(v || "").trim()).filter(Boolean).join(" · ");
  // Everything the Viewing-as sheet needs from here.
  const hatSheet = {
    isAdmin, wear, signOut: signOutEverywhere, aiWaiting,
    openSettings: () => { setModal(null); push("settings"); }
  };

  const exitViewAs = async () => {
    try { await fetch("/api/access", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "clearViewAs" }) }); } catch {}
    window.location.href = "/";
  };

  return (
    <PageNamed.Provider value={pageNamed}>
    <div className={"fqd" + (me?.viewingAs ? " va" : "")} onFocus={onFocusIn} onBlur={onFocusOut}>
      <style>{CSS}</style>
      <style>{SESSION_PLAN_CSS}</style>
      <style>{UNITY_CSS}</style>
      {/* The team's club colours (lib/clubTheme.js): Olympic red, or its club's. */}
      <style>{themeCss(data.team)}</style>

      {/* Sits above the header rather than over it, so the team, the role chip
          and its sheet stay usable while a super admin views as someone. */}
      {me?.viewingAs && (
        <div className="vabar">
          <span className="vabar-who"><Eye size={14} aria-hidden="true" /><span>Viewing as {me.viewingAs} — read only</span></span>
          <button onClick={exitViewAs}>Exit</button>
        </div>
      )}

      <header className="head">
        {isSub ? (
          <>
            <button className="backbtn" aria-label="Back" onClick={back}><ChevronLeft size={18} /></button>
            {headOpp && <OppCrest name={headOpp} logo={headGame?.opponentLogo} crest={headGame?.opponentCrest} className="hopp" discClass="hopp ph" />}
          </>
        ) : (
          // The team's own crest: its logo, else its club's (lib/clubs.js
          // ourCrest). A logo that won't load gives way to the club's crest,
          // and a team with neither shows its initials.
          ourCrest(data.team)
            ? <img className="hcrest" src={ourCrest(data.team)} alt=""
                onError={(e) => { const el = e.currentTarget, spare = clubCrestOrOurs(data.team); if (spare && el.getAttribute("src") !== spare) el.src = spare; else el.style.display = "none"; }} />
            : <span className="hopp ph" aria-hidden="true">{initials(data.team.name)}</span>
        )}
        <div className="hbody">
          <div className={"hname" + (isSub ? " sub" : "")}>{isSub ? subTitle[0] : data.team.name}</div>
          {!condensed && <div className="hkick">{isSub ? subTitle[1] : rootKicker}</div>}
        </div>
        {screen !== "settings" && (isCoach
          ? <button className="hgear" aria-label="Settings" onClick={() => push("settings")}><SettingsIcon size={16} aria-hidden="true" /></button>
          : isAdmin ? <a className="hgear" aria-label="Settings" href="/admin"><SettingsIcon size={16} aria-hidden="true" /></a> : null)}
        <button className="hatchip" aria-label="Viewing as" onClick={() => setModal({ type: "hats" })}>{chipLabel}</button>
      </header>

      <div className="wrap">
        {data.isSample && (
          <div className="banner">
            <Info size={15} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>This is example data so you can see the layout. Open <b>Viewing as</b> (top right) and choose Coach mode to edit your real squad, fixtures and duties.</span>
          </div>
        )}

        {aiWaiting > 0 && (
          <div className="banner" role="status">
            <Bot size={15} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>Your AI assistant asked to make {aiWaiting === 1 ? "a change" : `${aiWaiting} changes`}. Nothing happens unless you approve.</span>
            <a className="bbtn" href="/connect#approve">Review</a>
          </div>
        )}

        {isCoach && screen === "home" && (() => {
          // Duties handed on after an Out reply, in games still to come: the
          // coach is told here until they set that duty themselves.
          const flagged = (data.fixtures || []).filter((f) => !fixtureState(f).past && f.status !== "cancelled")
            .flatMap((f) => gameDuties(data, f).filter((k) => f.dutyMoved?.[k]).map((k) => ({ f, k, m: f.dutyMoved[k] })));
          if (!flagged.length) return null;
          const empty = flagged.filter((x) => !x.m.to).length;
          return (
            <div className="banner" role="status">
              <Info size={15} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{flagged.length === 1
                ? `${movedNote(data, flagged[0].k, flagged[0].m)} (${dutyLabel(data, flagged[0].f, flagged[0].k).toLowerCase()}, ${fmtDate(flagged[0].f.dateISO)}).`
                : `${flagged.length} duties moved after Out replies${empty ? `, ${empty} with nobody on ${empty === 1 ? "it" : "them"} yet` : ""}.`}</span>
              <button className="bbtn" onClick={() => push("duties")}>Review</button>
            </div>
          );
        })()}

        {!isCoach && screen === "home" && <OutstandingCard {...{ data, me, isCoach, setModal }} />}
        {isCoach && screen === "home" && <WeekReminder key={"top" + remTick} data={data} showToast={showToast} place="top" onShared={() => setRemTick((t) => t + 1)} />}
        {screen === "home" && <HomeTab {...{ data, stats, next, setModal, me, isCoach, openMatch, onOpen: push, onTab: goTab }} />}
        {isCoach && screen === "home" && <WeekReminder key={"foot" + remTick} data={data} showToast={showToast} place="foot" onShared={() => setRemTick((t) => t + 1)} />}
        {screen === "calendar" && <CalendarTab {...{ data, isCoach, me, setModal, openMatch, openPlayer, season, months: calMonths, month: calMonth, setMonth: setCalMonth }} />}
        {screen === "results" && <ResultsTab {...{ data, stats, isCoach, setModal, openMatch, onOpen: push }} />}
        {screen === "match" && screenFixture && <MatchScreen {...{ data, f: screenFixture, persist, patchLocal, isCoach, me, setModal, onOpen: push, showToast, openPlayer }} />}
        {screen === "whosin" && whosIn && <WhosInScreen {...{ data, events: whosIn, setShow: setWhosInShow, isCoach, me, setModal, patchLocal, showToast }} />}
        {screen === "squad" && <SquadTab {...{ data, stats, next, isCoach, me, setModal, openPlayer }} />}
        {screen === "player" && screenPlayer && <PlayerScreen {...{ data, p: screenPlayer, next, persist, patchLocal, isCoach, me, setModal, queueFor }} />}
        {screen === "ask" && <AskTab {...{ data, isCoach, account }} />}
        {screen === "duties" && <DutiesTab {...{ data, isCoach, me, setModal, patchLocal, showToast }} />}
        {screen === "stats" && <StatsTab {...{ data, stats, openMatch, openPlayer }} />}
        {screen === "settings" && <SettingsTab {...{ data, isCoach, persist, patchLocal, setIsCoach, setModal, account, formatSaves: formatSaves.current, squadSaves: squadSaves.current, queueFor, onOpen: push, isAdmin, teamSlug: me?.teamSlug || "", siteAdmin: !!me?.admin, clubSetsLook: !!me?.clubSetsLook, view, viewOnly: !!(me?.viewingAs || view?.viewingAs), group: settingsGroup, setGroup: setSettingsGroup }} />}
      </div>

      <nav className={"nav" + (typing ? " hide" : "")} aria-label="Main">
        {[["home", Home, "Home"], ["calendar", Calendar, "Calendar"], ["results", Trophy, "Results"],
        ["squad", Users, "Squad"], ["ask", Sparkles, "Ask"]].map(([id, Ic, lbl]) => (
          <button key={id} className={tab === id ? "active" : ""} onClick={() => goTab(id)}>
            <Ic size={18} /><span>{lbl}</span>
          </button>
        ))}
      </nav>

      {toast && <div className="toast" role="status" onClick={() => setToast(null)}>{toast}</div>}

      {modal && modal.type === "plan" ? (
        <MatchDayPlanner
          data={data}
          fixture={(data.fixtures || []).find((x) => x.id === modal.payload?.id) || modal.payload}
          isCoach={isCoach && canCoachGame(data, (data.fixtures || []).find((x) => x.id === modal.payload?.id) || modal.payload, me?.email)}
          onSavePlan={savePlan}
          planSaving={planSaving}
          onOpenPlayer={(id) => { setModal(null); openPlayer({ id }); }}
          canSuggest={isCoach && !!me?.email && !me?.viewingAs && canSuggest(data.team, me.email)}
          onSuggest={suggestLineup}
          close={() => setModal(null)}
        />
      ) : modal && modal.type === "sessionPlan" ? (
        // The plan for one training, full screen. Back goes to the training.
        (() => {
          const sp = modal.payload || {};
          const training = (data.sessions || []).find((x) => x.id === sp.sessionId);
          const toTraining = () => setModal(training ? { type: "session", payload: training, occ: sp.occ } : null);
          return isCoach && teamFeatures(data.team).sessionPlans
            ? <SessionPlan data={data} sessionId={sp.sessionId} occ={sp.occ} named={pageNamed} close={toTraining}
                change={(edit) => setModal({ type: "sessionPlans", payload: typeof edit === "string" ? { ...sp, edit } : sp })}
                unity={teamFeatures(data.team).unityTrophy ? () => setModal({ type: "unity", payload: { sessionId: sp.sessionId, occ: sp.occ, from: "plan" } }) : undefined} />
            : null;
        })()
      ) : modal && modal.type === "unity" ? (
        // The Unity Cup for one training, full screen. Back goes to the training,
        // or to the session plan whose game day it was opened from.
        (() => {
          const up = modal.payload || {};
          const training = (data.sessions || []).find((x) => x.id === up.sessionId);
          return training && (isCoach ? teamFeatures(data.team).unityTrophy : parentsSeeUnity(data.team))
            ? <UnityTrophy readOnly={!isCoach} parentsSee={parentsSeeUnity(data.team)} data={data} sessionId={up.sessionId} occ={up.occ} named={pageNamed} patchLocal={patchLocal} showToast={showToast}
                close={() => setModal(up.from === "plan" ? { type: "sessionPlan", payload: { sessionId: up.sessionId, occ: up.occ } } : { type: "session", payload: training, occ: up.occ })} />
            : null;
        })()
      ) : modal ? (
        <Modal {...{ modal, setModal, data, persist, patchLocal, isCoach, setIsCoach, me, hatSheet, showToast, openMatch, openPlayer, onOpen: push }} />
      ) : null}
    </div>
    </PageNamed.Provider>
  );
}

/* ---------------- HOME (S2, Direction C) ---------------- */
// "Sam Smith" -> "Sam S." (row names, birthdays); firstName() lives above with the app helpers.
const shortName = (name) => {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : (parts[0] || "");
};
const monthLong = (d) => d.toLocaleDateString("en-AU", { month: "long" });
// "June 2026" for the Calendar header kicker and grid head ({ year, month }).
const monthYearLabel = ({ year, month }) => `${monthLong(new Date(year, month, 1))} ${year}`;
const sameMonth = (a, b) => !!a && !!b && a.year === b.year && a.month === b.month;
// Today's month when the season window covers it, else the window's first month.
const defaultCalMonth = (months) => {
  const t = new Date();
  const now = { year: t.getFullYear(), month: t.getMonth() };
  return months.find((m) => sameMonth(m, now)) || months[0] || now;
};
// "SAT 13 JUNE" (uppercased by CSS) for the match-up centre.
const matchDate = (iso) => { if (!iso) return "Date TBC"; const d = new Date(iso + "T00:00:00"); return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${monthLong(d)}`; };
// "Thu, 18 June" for birthday rows.
const bdayDate = (iso) => { const d = new Date(iso + "T00:00:00"); return `${WEEKDAYS[d.getDay()]}, ${d.getDate()} ${monthLong(d)}`; };
const weekdayLong = (iso) => iso ? new Date(iso + "T00:00:00").toLocaleDateString("en-AU", { weekday: "long" }) : "";
// In / out / no reply over the players active on that date.
const replyCounts = (players, av, iso) => players.filter(p => activeOn(p, iso)).reduce((c, p) => {
  const st = av?.[p.id]?.status; if (st === "in") c.in++; else if (st === "out") c.out++; else c.nr++; return c;
}, { in: 0, out: 0, nr: 0 });

// The one narrow RSVP write every reply control uses (the reply sheets on
// Home, Match detail and the session sheet; the coach's inline In / Out on
// Who's in): optimistic patch of the event's availability (patchLocal — never
// the whole document), one /api/rsvp POST, reverted with a toast when the
// route refuses. kind "game" writes fixture.availability; kind "session"
// writes session.availability[occ] (D5). `quiet` skips the success toast (a
// reason change on a reply that already exists). `self` says the reply is the
// signed-in player's own, for the wording of the toast.
async function sendReply({ kind = "game", fixture, session, occ, playerId, status, reason, by, first, self = false, players = [], patchLocal, showToast, quiet = false, named }) {
  const isSession = kind === "session";
  const prev = (isSession ? session.availability?.[occ] : fixture.availability) || {};
  const nextAv = { ...prev };
  const cleanReason = status === "out" ? (reason || "Away") : undefined;
  if (status == null) delete nextAv[playerId];
  else nextAv[playerId] = { status, ...(cleanReason ? { reason: cleanReason } : {}), by, at: Date.now() };
  // A paired round (two-team squad) takes one reply for both games: the
  // route mirrors the entry onto the twin, so the local patch does too. Only
  // this player's entry moves on the twin; a refused write puts back what
  // each game had.
  const twinPrev = {};
  const withEntry = (x, entry) => { const a = { ...(x.availability || {}) }; if (entry) a[playerId] = entry; else delete a[playerId]; return { ...x, availability: a }; };
  const setAv = (av, revert = false) => patchLocal(d => {
    if (isSession) return { ...d, sessions: (d.sessions || []).map(x => x.id === session.id ? { ...x, availability: { ...(x.availability || {}), [occ]: av } } : x) };
    const twinId = twinOf(d, (d.fixtures || []).find(x => x.id === fixture.id))?.id;
    return { ...d, fixtures: (d.fixtures || []).map(x => {
      if (x.id === fixture.id) return { ...x, availability: av };
      if (x.id !== twinId) return x;
      if (revert) return withEntry(x, twinPrev[x.id]);
      twinPrev[x.id] = x.availability?.[playerId];
      return withEntry(x, av[playerId]);
    }) };
  });
  setAv(nextAv);
  const what = isSession ? ((session.kind || "training") === "training" ? "training" : isCarnival(session) ? "the carnival" : session.title) : (weekdayLong(fixture.dateISO) || "the game");
  // A player replying for themselves is told "You're in", not their own name.
  if (!quiet) {
    showToast(self
      ? (status === "in" ? `You're in for ${what}` : status === "out" ? `You're out for ${what}` : "Your reply is cleared")
      : (status === "in" ? `${first}'s in for ${what}` : status === "out" ? `${first}'s out for ${what}` : `${first}'s reply cleared`));
  }
  try {
    const body = isSession
      ? { kind: "session", id: session.id, occ, playerId, status, reason: cleanReason }
      : { kind: "game", id: fixture.id, playerId, status, reason: cleanReason };
    const res = await apiFetch("/api/rsvp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }, named);
    if (!res.ok) throw Object.assign(new Error("rsvp " + res.status), { status: res.status, said: await refusalOf(res) });
    // An Out reply hands on that player's duties for the game (/api/rsvp).
    const j = await res.json().catch(() => ({}));
    const moves = Array.isArray(j?.handedOn) ? j.handedOn : [];
    if (moves.length) {
      patchLocal((d) => ({ ...d, fixtures: (d.fixtures || []).map((x) => {
        const mine = moves.filter((m) => m.fixtureId === x.id);
        if (!mine.length) return x;
        const out = { ...x, dutyMoved: { ...(x.dutyMoved || {}) } };
        for (const m of mine) { out[m.duty] = m.to; out.dutyMoved[m.duty] = { from: m.from, to: m.to, at: Date.now() }; }
        return out;
      }) }));
      showToast(`${self ? "You're" : `${first}'s`} out · ${handedOnToast(moves, players)}`);
    }
  } catch (e) {
    console.error("Could not save availability:", e);
    setAv(prev, true);
    showToast(toldWhy(e) || (self ? "Couldn't save your reply. Try again." : `Couldn't save ${first}'s reply — try again.`));
  }
}

// Who's in pairs a game with a training occurrence so one screen can show
// both reply sets (README §8). For a game: the training closest before it
// within 7 days, else the next training within 7 days of today. For a
// training occurrence: the next game on or after it within 7 days, else the
// next upcoming fixture. Only training-kind sessions pair; activities don't.
const dayDiff = (a, b) => Math.round((new Date(a + "T00:00:00") - new Date(b + "T00:00:00")) / 86400000);
const trainingOccs = (data, years) => {
  const out = [];
  const season = teamSeason(data.team);
  (data.sessions || []).filter(s => (s.kind || "training") === "training").forEach(s => {
    const seen = new Set();
    [...years].forEach(y => occurrences(s, y, season).forEach(occ => { if (!seen.has(occ)) { seen.add(occ); out.push({ s, occ }); } }));
  });
  return out;
};
function pairedTraining(data, f) {
  if (!f.dateISO) return null;
  const todayISO = isoLocal(new Date());
  const occs = trainingOccs(data, new Set([+f.dateISO.slice(0, 4), +todayISO.slice(0, 4)]));
  let best = null;
  occs.forEach(o => { const d = dayDiff(f.dateISO, o.occ); if (d > 0 && d <= 7 && (!best || o.occ > best.occ)) best = o; });
  if (!best) occs.forEach(o => { const d = dayDiff(o.occ, todayISO); if (d >= 0 && d <= 7 && (!best || o.occ < best.occ)) best = o; });
  return best;
}
function pairedGame(data, occ) {
  let best = null;
  (data.fixtures || []).filter(f => f.dateISO && f.status !== "cancelled").forEach(f => {
    const d = dayDiff(f.dateISO, occ);
    if (d >= 0 && d <= 7 && (!best || f.dateISO < best.dateISO)) best = f;
  });
  if (best) return best;
  const nf = nextFixture(data);
  return nf && nf.dateISO ? nf : null;
}
// The events behind a pushed Who's in screen, read live from data: the
// anchor the payload names ({ kind: "game", fixtureId } or { kind: "session",
// sessionId, occ }; a bare { fixtureId } is a game), its pair, and which of
// the two is shown (`payload.show`, set by the Game / Training control).
// null once the anchor is gone, so the screen pops.
function whosInEvents(data, payload) {
  const p = payload || {};
  if (p.kind === "session") {
    const s = (data.sessions || []).find(x => x.id === p.sessionId);
    if (!s || !p.occ || !occurrences(s, +p.occ.slice(0, 4), teamSeason(data.team)).includes(p.occ)) return null;
    // A carnival is a day of games in itself: no Game / Training pairing.
    const game = isCarnival(s) ? null : pairedGame(data, p.occ);
    return { game, session: { s, occ: p.occ }, show: p.show === "game" && game ? "game" : "session" };
  }
  const game = (data.fixtures || []).find(f => f.id === p.fixtureId);
  if (!game) return null;
  const session = pairedTraining(data, game);
  return { game, session, show: p.show === "session" && session ? "session" : "game" };
}
// "Sat 13 Jun" inside reminder text.
const nudgeDate = (iso) => { if (!iso) return "date TBC"; const d = new Date(iso + "T00:00:00"); return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${d.toLocaleDateString("en-AU", { month: "short" })}`; };
// "Sam, Alex and Milo" (a shared first name falls back to "Sam S.").
const listNames = (players) => {
  const firsts = players.map(p => firstName(p.name));
  const names = players.map((p, i) => firsts.indexOf(firsts[i]) !== firsts.lastIndexOf(firsts[i]) ? shortName(p.name) : firsts[i]);
  return names.length <= 1 ? (names[0] || "") : names.slice(0, -1).join(", ") + " and " + names[names.length - 1];
};
// What counts as an email address for a login typed into a form.
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
// A player's family contacts: the guardians array, or the older single-parent fields.
const guardiansOf = (p) => (p.guardians && p.guardians.length)
  ? p.guardians.filter(g => g && (g.name || g.mobile || g.email))
  : (p.parentName || p.parentContact) ? [{ name: p.parentName || "", mobile: p.parentContact || "", email: (p.parentEmails || [])[0] || "" }] : [];

// The records that are the signed-in person themselves: someone who signed in
// with a player's own email (the family hat). Empty for a
// parent and for a coach hat.
const selfIdsOf = (me) => (me && me.role === "parent" && Array.isArray(me.selfIds) ? me.selfIds : []);
// "you", "Leo" or "you and Leo": who a family login replies for.
const youAnd = (selfCount, names) => [selfCount ? "yourself" : "", joinKidNames(names)].filter(Boolean).join(" and ");

// Whose replies this viewer owns: the account's children, and their own record
// when they signed in as a player. Coaches reply for anyone from Who's in. A record that is the
// signed-in person themselves comes back as a copy marked `isSelf`, so the
// reply controls can say "you" in place of their name.
const ownPlayers = (data, { isCoach, me }) => {
  const ids = !isCoach && me?.role === "parent" ? (me.playerIds || []) : [];
  const self = isCoach ? [] : selfIdsOf(me);
  return ids.map(id => data.players.find(p => p.id === id)).filter(Boolean).map(p => (self.includes(p.id) ? { ...p, isSelf: true } : p));
};

// A game in a competition with a picked squad is only for those players.
// The line a family sees naming each of their children who is not in it (so a
// missing reply row has a reason); null when all of them are.
const notInSquadNote = (data, f, own) => {
  const out = f ? own.filter(p => !inSquad(data, f, p.id)) : [];
  if (!out.length) return null;
  // A player signed in as themselves is "You"; their child goes by name.
  const you = out.some(p => p.isSelf);
  const names = [...(you ? ["You"] : []), ...out.filter(p => !p.isSelf).map(p => firstName(p.name))];
  return `${joinNames(names)} ${names.length === 1 && !you ? "isn't" : "aren't"} in the ${competitionOf(f)?.name || "competition"} squad.`;
};

// Status pill(s) for a game/training row: the parent's own children's replies,
// or the team-wide tally for coaches and viewers (D5: training replies live at
// session.availability[occurrence][playerId], the same shape as a fixture's).
const pillsFor = (players, own, av, iso) => {
  if (own.length === 0) { const c = replyCounts(players, av, iso); return [{ cls: "nr", label: `${c.in} in · ${c.nr} to reply` }]; }
  return own.map(p => {
    const st = av?.[p.id]?.status, first = firstName(p.name);
    if (p.isSelf) {
      return st === "in" ? { cls: "in", label: "You're in" } : st === "out" ? { cls: "out", label: "You're out" }
        : { cls: "nr", label: own.length > 1 ? "You: no reply" : "No reply" };
    }
    return st === "in" ? { cls: "in", label: `${first}'s in` } : st === "out" ? { cls: "out", label: `${first}'s out` }
      : { cls: "nr", label: own.length > 1 ? `${first}: no reply` : "No reply" };
  });
};

// One event row, shared by Home's Next 7 days, the Calendar list card and the
// day sheet: 34px day column (DOW + Anton number), 32px icon square by kind
// (a game shows the opposition's crest there instead), title + meta, the
// reply pill(s), chevron. `it` is a monthItems/upcomingItems
// entry; `onOpen` is the tap handler or null for a static row. `noDay` drops the
// day column (the day sheet's title already names the day).
function EventRow({ data, it, isCoach, own, onOpen, noDay = false }) {
  const d = new Date(it.dateISO + "T00:00:00");
  const isGame = it.kind === "game", isBday = it.kind === "birthday", isEvent = it.kind === "event", isCarn = it.kind === "carnival";
  const kind = isGame ? "game" : isBday ? "birthday" : isEvent ? "event" : isCarn ? "carnival" : "training";
  const Ic = isBday ? Cake : isEvent ? Star : isCarn ? Medal : ClipboardList; // a game shows a crest instead
  const cancelled = isGame && it.ref.status === "cancelled";
  const place = isGame ? it.ref.venue : isBday ? "" : it.ref.location;
  const age = isBday && it.ref.dob && parseInt(it.ref.dob.slice(0, 4), 10) > 1990 ? d.getFullYear() - parseInt(it.ref.dob.slice(0, 4), 10) : null;
  const title = isBday ? (age ? `${shortName(it.ref.name)} turns ${age}` : `${shortName(it.ref.name)}'s birthday`) : it.title;
  // A carnival row reads "3 games · Perry Park · 08:00–14:00" (the games, not one time).
  const meta = isBday ? "Birthday" : isCarn ? carnivalMeta(it.ref, data) : `${it.time || "Time TBC"}${place ? " · " + place : ""}`;
  const av = isGame ? it.ref.availability : it.ref.availability?.[it.occ];
  // A game is for its competition's squad (everyone, unless the coach picked one).
  const pool = isGame ? playersFor(data, it.ref) : data.players;
  const ownHere = isGame ? own.filter(p => inSquad(data, it.ref, p.id)) : own;
  const pills = isBday ? [] : cancelled ? [{ cls: "out", label: "Cancelled" }] : pillsFor(pool, ownHere, av, it.dateISO);
  const sideTag = isGame ? sideOf(data, it.ref) : "";
  const open = onOpen || null;
  return (
    <div className={"wk-row" + (open ? "" : " static")} role={open ? "button" : undefined} tabIndex={open ? 0 : undefined}
      onClick={open || undefined} onKeyDown={open ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } } : undefined}>
      {!noDay && <div className="wk-day"><div className="wk-dow">{WEEKDAYS[d.getDay()]}</div><div className="wk-num">{d.getDate()}</div></div>}
      {isGame
        ? <span className="wk-ic game opp"><OppCrest name={it.ref.opponent} logo={it.ref.opponentLogo} crest={it.ref.opponentCrest} /></span>
        : <span className={"wk-ic " + kind}><Ic size={noDay ? 16 : 15} /></span>}
      <div className="wk-body">
        <div className={"wk-title" + (cancelled ? " off" : "")}>{title}</div>
        <div className="wk-meta">{sideTag && <span className="sidetag">{sideTag}</span>}{meta}</div>
      </div>
      {pills.map((pl, i) => <span key={i} className={"wk-pill " + pl.cls}>{pl.label}</span>)}
      <ChevronRight size={15} color="#9AA3A6" style={{ flexShrink: 0, visibility: open ? "visible" : "hidden" }} />
    </div>
  );
}

// Where it is, with the way there: a pin, the place, and Directions when
// there is a place to find.
// `map` is a Google Maps link the coach saved for the place; without one the
// place is searched for by name. The name is a link too, for a tap; it is out
// of the tab order, as Directions goes to the same place.
function PlaceLine({ text, link, map }) {
  const href = link || map ? placeUrl(link, map) : "";
  return (
    <div className="gb-place">
      <span className="ng-place"><MapPin size={12} />{href ? <a tabIndex={-1} className="place-link" href={href} target="_blank" rel="noopener noreferrer">{text}</a> : <span>{text}</span>}</span>
      {href && <a className="dirpill" href={href} target="_blank" rel="noopener noreferrer"><Navigation size={13} />Directions</a>}
    </div>
  );
}

// What a reply or a duty is for, said in full wherever one is asked: the
// opposition's crest and name, when the game is, and where, so nobody answers
// without knowing where they are going. `both`: a reply on a paired round
// covers both games, so each side gets its own line (kick-off and field)
// instead of one time and place. `when` false leaves the date and time out,
// for a card whose label already gives them. `plain` drops the box, for use
// inside a card.
function GameBrief({ data, f, both = false, when = true, plain = false }) {
  const twin = both ? twinOf(data, f) : null;
  const order = teamSides(data);
  const sides = twin ? [f, twin].sort((a, b) => order.indexOf(a.side) - order.indexOf(b.side)) : [];
  const shared = twin ? sharedGround(f.venue, twin.venue) : "";
  // Home or away, when the two games of a paired round agree on it.
  const where = twin && twin.homeAway !== f.homeAway ? "" : f.homeAway === "H" ? "Home" : f.homeAway === "A" ? "Away" : "";
  const meta = [!both && sideOf(data, f), when && fmtDate(f.dateISO), when && !twin && f.time, where].filter(Boolean).join(" · ");
  return (
    <div className={"gb" + (plain ? " plain" : "")}>
      <div className="gb-top">
        <OppCrest name={f.opponent} logo={f.opponentLogo} crest={f.opponentCrest} />
        <div className="gb-body">
          <div className="gb-title">vs {f.opponent}</div>
          {meta && <div className="gb-meta">{meta}</div>}
        </div>
      </div>
      {twin ? (<>
        {shared && <PlaceLine text={shared} link={shared} />}
        <div className={"gb-sides" + (shared ? "" : " first")}>
          {sides.map((g) => (
            <div className="gb-side" key={g.id}>
              <span className="sidetag">{g.side}</span>
              <span className="t">{g.time || "TBC"}</span>
              <span className="f">{(shared ? fieldOf(g.venue) : g.venue) || "Venue to be confirmed"}</span>
            </div>
          ))}
        </div>
      </>) : <PlaceLine text={f.venue || "Venue to be confirmed"} link={f.venue} />}
    </div>
  );
}

// The same for training, an activity or a carnival day: what it is, when, and
// where when the place is known.
function SessionBrief({ s, occ }) {
  const carnival = isCarnival(s);
  const kind = carnival ? "carnival" : s.kind === "event" ? "event" : "training";
  const Ic = carnival ? Medal : s.kind === "event" ? Star : ClipboardList;
  return (
    <div className="gb">
      <div className="gb-top">
        <span className={"wk-ic " + kind}><Ic size={15} /></span>
        <div className="gb-body">
          <div className="gb-title">{s.title || "Training"}</div>
          <div className="gb-meta">{[fmtDate(occ), timeWindow(s)].filter(Boolean).join(" · ")}</div>
        </div>
      </div>
      {s.location && <PlaceLine text={s.location} link={s.location} map={s.mapUrl} />}
    </div>
  );
}

// One own-child reply row (S2): initials, short name, hint, Reply / In / Out pill.
// `name` overrides the name line (the Player screen asks "Is Sam playing?").
// A player signed in as themselves (p.isSelf) reads "You".
function ReplyRow({ p, status, onTap, name }) {
  return (
    <div className="replyrow">
      <span className="avatar">{initials(p.name)}</span>
      <div className="rr-body">
        <div className="rr-name">{name || (p.isSelf ? "You" : shortName(p.name))}</div>
        <div className="rr-hint">{status ? "Tap to change" : p.isSelf ? "Tap to reply" : `Reply for ${firstName(p.name)}`}</div>
      </div>
      <button className={"rr-btn" + (status ? " " + status : "")} onClick={onTap}>
        {status === "in" ? "In" : status === "out" ? "Out" : "Reply"}
      </button>
    </div>
  );
}

// ---- Duties (S7) -----------------------------------------------------------
// Duty data stays on the fixture: fixture.fruit / .gk / .jersey hold a player
// id ("" or absent = nobody). Fruit and jerseys are FAMILY duties ("Sam S.'s
// family"); in goal is a PLAYER duty ("Sam S."). Every write goes through the
// narrow /api/duty route (never the whole document), optimistic, undone with a
// toast when the server refuses.
const DUTY_DEFS = {
  fruit: { feat: "fruitDuty", label: "Fruit duty", Icon: Apple, family: true, word: "fruit", job: "a family brings half-time fruit", on: "on fruit", cleared: "Fruit duty cleared", yes: "Yes, I'll bring fruit" },
  gk: { feat: "gkDuty", label: "In goal", Icon: ShieldCheck, family: false, word: "goalkeeper", job: "one player takes a turn in goal", on: "in goal", cleared: "In goal cleared", yes: "Yes, they'll go in goal" },
  jersey: { feat: "jerseyDuty", label: "Jerseys", Icon: Shirt, family: true, word: "jersey", job: "a family washes the jerseys", on: "on jerseys", cleared: "Jerseys cleared", yes: "Yes, I'll wash the jerseys" }
};
const DUTY_ORDER = ["fruit", "gk", "jersey"];
// A family may put its hand up for a duty: fruit and jerseys always, in goal
// only when the coach asks for volunteers for it (team.dutyModes).
const familyCanTake = (team, key) => dutyDef(key).family || dutyMode(team, key) === "volunteer";
// A duty key may be a later period's in-goal slot ("gk2", lib/dutyRotation.js):
// its words are the in-goal duty's, and its label names the period.
const dutyDef = (key) => DUTY_DEFS[slotDuty(key)];
// The duty slots of a game, in order: one per duty, and for in goal with a
// keeper each half or third, one per period.
const gameDuties = (data, f) => enabledDuties(data.team).flatMap((k) => dutySlots(data, f, k));
// "In goal" / "In goal · 2nd half".
const dutyLabel = (data, f, key) => { const pd = f ? slotPeriodName(data, f, key) : ""; return dutyDef(key).label + (pd ? ` · ${pd}` : ""); };
const enabledDuties = (team) => { const feats = teamFeatures(team); return DUTY_ORDER.filter((k) => feats[DUTY_DEFS[k].feat]); };
// "Sam S.'s family" (fruit, jerseys) / "Sam S." (in goal) / null when nobody.
const dutyWho = (data, key, id) => {
  const p = id ? (data.players || []).find((x) => x.id === id) : null;
  if (!p) return null;
  const s = shortName(p.name);
  return dutyDef(key).family ? `${s}'s family` : s;
};
const roundText = (f) => roundLabel(f) || "this game";
// Optimistic duty write through /api/duty. D4 on the client too: a newly set
// keeper also fills the plan's block-1 GK slot when the plan has one, exactly
// as the server does, so the planner opens on the same keeper.
async function saveDuty({ fixture, duty, playerId, self = false, data, patchLocal, showToast, named }) {
  const prevVal = fixture[duty] ?? "";
  const prevPlan = fixture.plan;
  const apply = (val, plan) => patchLocal((d) => ({
    ...d,
    fixtures: (d.fixtures || []).map((x) => {
      if (x.id !== fixture.id) return x;
      const out = { ...x, [duty]: val };
      if (plan !== undefined) out.plan = plan;
      // A new choice settles a duty handed on after an Out reply (/api/duty).
      if (out.dutyMoved?.[duty]) { const { [duty]: _done, ...rest } = out.dutyMoved; out.dutyMoved = rest; }
      return out;
    })
  }));
  const withIt = withDuty(fixture, duty, playerId, keeperPer(data.team) === "period");
  const planNext = withIt.plan !== fixture.plan ? withIt.plan : undefined;
  apply(playerId, planNext);
  const who = dutyWho(data, duty, playerId);
  // `self`: a player signed in as themselves took it in their own name.
  const pd = slotPeriodName(data, fixture, duty);
  const when = `${pd ? `the ${pd} of ` : ""}${roundText(fixture)}`;
  showToast(playerId && self ? `You're ${dutyDef(duty).on} for ${when}`
    : playerId && who ? `${who} ${dutyDef(duty).on} for ${when}` : `${dutyDef(duty).cleared} for ${when}`);
  try {
    await fetchJson("/api/duty", { fixtureId: fixture.id, duty, playerId }, { named });
  } catch (e) {
    console.error("Could not save duty:", e);
    apply(prevVal, planNext !== undefined ? prevPlan : undefined);
    showToast(e?.status === 403 && e.message ? e.message : "Couldn't save — your change was undone.");
  }
}

// The flag on a duty handed on after its holder replied Out:
// "Moved from Sam S.'s family (replied Out)" / "Sam S. replied Out: pick someone".
function movedNote(data, key, m) {
  const from = dutyWho(data, key, m?.from) || "The player who had it";
  return m?.to ? `Moved from ${from}, who replied Out` : m?.ask ? `${from} replied Out: open for a volunteer` : `${from} replied Out: pick someone`;
}

// The toast after an Out reply handed on duties (/api/rsvp handedOn):
// "Fruit duty moved to Alex B.'s family" / "Nobody else can take in goal: the coach will pick".
function handedOnToast(moves, players) {
  const data = { players: players || [] };
  return moves.map((m) => {
    const def = dutyDef(m.duty);
    if (!def) return "";
    const who = dutyWho(data, m.duty, m.to);
    return who ? `${def.label} moved to ${who}` : m.ask ? `${def.label} is open for another volunteer` : `${def.label} is empty now: the coach will pick someone`;
  }).filter(Boolean).join(" · ");
}

// Where a shared message sends people: this team's page.
const appLink = () => (typeof window === "undefined" ? "" : window.location.origin + window.location.pathname);
// Nothing is sent by the site (D7): the message is copied and WhatsApp opened
// with it, for the coach to pick the team's group.
function shareToWhatsApp(text, showToast) {
  try { const c = navigator.clipboard; if (c?.writeText) Promise.resolve(c.writeText(text)).catch(() => {}); } catch {}
  window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener");
  showToast("Message copied — paste it in the group");
}

// Copies a message for pasting anywhere (the group on a computer, a text).
function copyMessage(text, showToast) {
  try { const c = navigator.clipboard; if (c?.writeText) Promise.resolve(c.writeText(text)).catch(() => {}); } catch {}
  showToast("Message copied");
}

// The weekly "update your availability" reminder (coach only): the week's
// training and games with the link to log in, for the coach or manager to
// share to the team's WhatsApp group. On a Sunday and Monday it leads Home
// ("ready to share") until it has been shared from this device; the rest of
// the week it sits quietly at the foot of Home. Nothing in a week with no
// training and no games.
function WeekReminder({ data, showToast, place, onShared }) {
  const todayISO = isoLocal(new Date());
  const week = reminderWeek(todayISO);
  const storeKey = `fm-week-reminder:${data.team?.name || ""}:${week.key}`;
  const [shared, setShared] = useState(() => { try { return !!window.localStorage.getItem(storeKey); } catch { return false; } });
  const text = weekReminderText(data, todayISO, { link: appLink() });
  if (!text) return null;
  const day = new Date(todayISO + "T00:00:00").getDay();
  const due = (day === 0 || day === 1) && !shared;
  if ((place === "top") !== due) return null;
  const done = () => { try { window.localStorage.setItem(storeKey, "1"); } catch {} setShared(true); onShared?.(); };
  return (
    <div className={"card wkrem" + (due ? " due" : "")}>
      <div className="dc-label">{due ? "This week's reminder is ready to share" : "This week's reminder"}</div>
      <div className="du-auto-note">Asks everyone to update their availability for this week's training and games, with the link to log in.{shared ? " Shared from this device this week." : ""}</div>
      <div className="wkrem-row">
        <button className="washare du-share" onClick={() => { shareToWhatsApp(text, showToast); done(); }}><Send size={13} />Share to WhatsApp</button>
        <button className="softpill" onClick={() => { copyMessage(text, showToast); done(); }}>Copy message</button>
      </div>
    </div>
  );
}

// The first thing a family sees on Home: the replies it still owes for the
// week ahead, each with a Reply button (the In / Out sheet). Gone once every
// one is answered, by them or by the coach for them. Reminders being off
// changes nothing here.
function OutstandingCard({ data, me, isCoach, setModal }) {
  const own = ownPlayers(data, { isCoach, me });
  if (!own.length) return null;
  const rows = outstandingReplies(data, own, isoLocal(new Date()), 7);
  if (!rows.length) return null;
  const n = rows.length;
  return (
    <div className="card owed" role="region" aria-label="Replies needed">
      <div className="dc-label">{n === 1 ? "1 reply needed this week" : `${n} replies needed this week`}</div>
      {rows.map((r) => {
        const who = r.player.isSelf ? "You" : firstName(r.player.name);
        const what = r.kind === "game" ? `${roundShort(r.fixture) ? `${roundShort(r.fixture)} ` : ""}${r.title}` : r.title;
        const { player, dateISO, time, title, ...target } = r;
        return (
          <div className="owed-row" key={`${r.player.id}${r.kind === "game" ? r.fixture.id : r.session.id + r.occ}`}>
            <div className="rr-body">
              <div className="rr-name">{who} · {what}</div>
              <div className="rr-hint">{fmtDate(r.dateISO)}{r.time ? ` · ${r.time}` : ""}</div>
            </div>
            <button className="rr-btn owed-btn" aria-label={`Reply for ${who}, ${what}`} onClick={() => setModal({ type: "reply", payload: { ...target, playerId: r.player.id } })}>Reply</button>
          </div>
        );
      })}
    </div>
  );
}

// Duties card (S2): one slot per duty feature that's on, who has it ("Sam S.'s
// family" for the family duties, "Sam S." in goal) or "Not assigned yet"; tap
// → Duties. Shared by Home and Match detail.
// `tagged` (Home, where a paired round shows one card per side) names the side.
function DutyCard({ data, f, onOpen, tagged = false }) {
  const sideTag = tagged && f ? sideOf(data, f) : "";
  // With a keeper each half or third, the one In goal slot names them in order.
  const whoAll = (key) => {
    const slots = dutySlots(data, f, key);
    if (slots.length === 1) return dutyWho(data, key, f[key]);
    return slots.some((k) => dutyWho(data, k, f[k])) ? slots.map((k) => dutyWho(data, k, f[k]) || "–").join(", ") : null;
  };
  const duties = f ? enabledDuties(data.team).map((key) => ({ cls: key, Icon: DUTY_DEFS[key].Icon, label: DUTY_DEFS[key].label, who: whoAll(key) })) : [];
  if (!duties.length) return null;
  return (
    <div className={"card dutycard" + (sideTag ? " sided" : "")} role="button" tabIndex={0} aria-label={sideTag ? `Duties, ${sideTag}` : "Duties"}
      onClick={() => onOpen("duties")} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen("duties"); } }}>
      {sideTag && <div className="dc-side"><span className="sidetag">{sideTag}</span></div>}
      {duties.map(({ cls, Icon, label, who }, i) => (
        <React.Fragment key={label}>
          {i > 0 && <div className="dc-div" />}
          <div className="dc-slot">
            <span className={"dc-ic " + cls}><Icon size={16} /></span>
            <div className="dc-txt">
              <div className="dc-label">{label}</div>
              <div className={"dc-val" + (who ? "" : " none")}>{who || "Not assigned yet"}</div>
            </div>
          </div>
        </React.Fragment>
      ))}
      <ChevronRight size={15} color="#9AA3A6" style={{ flexShrink: 0 }} />
    </div>
  );
}

// Home carnival card (S2): medal icon square, "Carnival · Sat 13 Jun", the
// title and "3 games · Perry Park · 08:00–14:00", then the same reply block as
// the Next game card (own children → the session reply sheet; everyone else
// the counts and "Who's coming ›"). The body opens the carnival sheet.
function CarnivalCard({ data, c, own, setModal }) {
  const counts = replyCounts(data.players, c.availability?.[c.dateISO], c.dateISO);
  const kids = own.filter(p => activeOn(p, c.dateISO));
  const self = { type: "session", payload: c, occ: c.dateISO };
  const openSheet = () => setModal(self);
  const openReply = (p) => setModal({ type: "reply", payload: { kind: "session", session: c, occ: c.dateISO, playerId: p.id, returnTo: self } });
  return (
    <div className="card carnivalcard">
      <div className="cc-body" role="button" tabIndex={0} aria-label={`Carnival: ${c.title}`} onClick={openSheet}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openSheet(); } }}>
        <span className="cc-ic"><Medal size={19} /></span>
        <div className="cc-txt">
          <div className="ng-label">Carnival · {nudgeDate(c.dateISO)}</div>
          <div className="cc-title">{c.title}</div>
          <div className="cc-meta">{carnivalMeta(c, data)}</div>
        </div>
        <ChevronRight size={15} color="#9AA3A6" style={{ flexShrink: 0 }} />
      </div>
      {kids.length > 0 ? (
        <div className="replyrows">
          {kids.map(p => <ReplyRow key={p.id} p={p} status={c.availability?.[c.dateISO]?.[p.id]?.status || null} onTap={() => openReply(p)} />)}
        </div>
      ) : (
        <div className="ng-counts">
          <div className="cpills">
            <span className="cpill in">{counts.in} in</span>
            <span className="cpill out">{counts.out} out</span>
            <span className="cpill">{counts.nr} no reply</span>
          </div>
          <button className="ghostlink" onClick={openSheet}>Who's coming ›</button>
        </div>
      )}
    </div>
  );
}

function HomeTab({ data, stats, next, setModal, onOpen, onTab, me, isCoach, openMatch }) {
  const todayISO = isoLocal(new Date());
  const own = ownPlayers(data, { isCoach, me });
  const week = upcomingItems(data, todayISO, 7);
  const bdays = nextBirthdays(data, todayISO, 2);
  // The next game is for its competition's squad: counts are over those
  // players, and a family is only asked about a child who is in it.
  const nextCounts = next ? replyCounts(playersFor(data, next), next.availability, next.dateISO) : null;
  const ownNext = next ? own.filter(p => inSquad(data, next, p.id)) : [];
  const nextNote = notInSquadNote(data, next, own);
  const openReply = (p) => setModal({ type: "reply", payload: { fixture: next, playerId: p.id } });
  // A paired round (two-team squad): both games, in team.sides order. The
  // card keeps one match-up and one reply block (a reply covers both games)
  // and names each side on its own line: tag, kick-off, field.
  const nextTwin = next ? twinOf(data, next) : null;
  const nextKit = next ? gameKit(data.team, next) : null;
  const sideOrder = teamSides(data);
  const nextSides = nextTwin ? [next, nextTwin].sort((a, b) => sideOrder.indexOf(a.side) - sideOrder.indexOf(b.side)) : [];
  // "Perry Park – Field 4C": when both games share the ground it is named once
  // and each line carries its field.
  const sharedNext = nextTwin ? sharedGround(next.venue, nextTwin.venue) : "";
  // The soonest upcoming carnival within 21 days gets its own card under the
  // Duties card (parents block the day out and reply early). `next` is the
  // next league game: nextFixture skips carnival games, so the carnival never
  // takes the Next game card.
  const carnivalLimit = isoLocal(addDays(todayISO, 21));
  const carnival = (data.sessions || [])
    .filter(c => isCarnival(c) && c.dateISO && c.dateISO >= todayISO && c.dateISO <= carnivalLimit)
    .sort((a, b) => (a.dateISO + (a.time || "")).localeCompare(b.dateISO + (b.time || "")))[0] || null;
  // Row tap: game → Match detail, training/activity → session sheet, birthday → static here.
  const openFor = (it) => it.kind === "birthday" ? null : it.kind === "game" ? () => openMatch(it.ref) : () => setModal({ type: "session", payload: it.ref, occ: it.occ });

  return (
    <>
      {next ? (
        <div className="card nextgame">
          <div className="ng-head">
            <span className="ng-label">Next game{roundLabel(next) ? ` · ${roundLabel(next)}` : ""} · {next.homeAway === "H" ? "Home" : "Away"}</span>
            {next.dateISO && <span className="ng-cd"><Clock size={12} />{countdown(next.dateISO, next.time)}</span>}
          </div>
          <div className="matchup">
            <div className="mu-side">
              <Crest src={ourCrest(data.team)} fallback={clubCrestOrOurs(data.team)} ours fill={ourLogoFill(data.team)} name={data.team.name} className="mu-crest" discClass="mu-disc" />
              <span className="mu-name ours">{data.team.name}</span>
            </div>
            <div className="mu-centre">
              <div className="mu-time">{next.time || "TBC"}</div>
              <div className="mu-date">{matchDate(next.dateISO)}</div>
            </div>
            <div className="mu-side">
              <OppCrest name={next.opponent} logo={next.opponentLogo} crest={next.opponentCrest} className="mu-crest" discClass="mu-disc" />
              <span className="mu-name">{next.opponent}</span>
            </div>
          </div>
          {nextTwin ? (
            <div className="ng-sides">
              {sharedNext && <div className="ng-shared"><MapPin size={12} /><span>{sharedNext}</span></div>}
              {nextSides.map(g => (
                <button key={g.id} className="ng-side" onClick={() => openMatch(g)} aria-label={`${g.side}: ${g.time || "time to be confirmed"}, ${g.venue || "venue to be confirmed"}`}>
                  <span className="sidetag">{g.side}</span>
                  <span className="t">{g.time || "TBC"}</span>
                  <span className="f">{(sharedNext ? fieldOf(g.venue) : g.venue) || "Venue to be confirmed"}</span>
                  <ChevronRight size={15} color="#9AA3A6" style={{ flexShrink: 0 }} />
                </button>
              ))}
            </div>
          ) : (
          <div className="ng-venue">
            <span className="ng-place"><MapPin size={12} /><span>{next.venue || "Venue to be confirmed"}</span></span>
            {nextKit && <span className="mpill kit ng-kit">{kitLabel(nextKit)}</span>}
            <button className="softpill" onClick={() => openMatch(next)}>Details</button>
          </div>
          )}
          {ownNext.length > 0 ? (
            <div className="replyrows">
              {ownNext.map(p => <ReplyRow key={p.id} p={p} status={next.availability?.[p.id]?.status || null} onTap={() => openReply(p)} />)}
            </div>
          ) : (
            <div className="ng-counts">
              <div className="cpills">
                <span className="cpill in">{nextCounts.in} in</span>
                <span className="cpill out">{nextCounts.out} out</span>
                <span className="cpill">{nextCounts.nr} no reply</span>
              </div>
              {isCoach && <button className="ghostlink" onClick={() => openMatch(next)}>Who's in ›</button>}
            </div>
          )}
          {nextNote && <div className="note squadnote">{nextNote}</div>}
        </div>
      ) : (
        <div className="card"><div className="empty"><div className="disp">No upcoming match</div><div className="note">Add fixtures under Results.</div><button className="ghostlink" style={{ marginTop: 10 }} onClick={() => onOpen("duties")}>Duties ›</button></div></div>
      )}

      {next && (nextTwin ? nextSides : [next]).map(g => <DutyCard key={g.id} data={data} f={g} onOpen={onOpen} tagged />)}

      {carnival && <CarnivalCard data={data} c={carnival} own={own} setModal={setModal} />}

      {data.team.whatsapp && (
        <a className="wabtn" href={data.team.whatsapp} target="_blank" rel="noopener noreferrer">
          <MessageSquare size={16} />Team WhatsApp group
        </a>
      )}

      <div className="card week">
        <div className="wk-head">
          <span className="label">Next 7 days</span>
          <button className="ghostlink" onClick={() => onTab("calendar")}>Calendar ›</button>
        </div>
        {week.length === 0 && <div className="note wk-empty">Nothing in the next 7 days. Enjoy the rest.</div>}
        {week.map(it => <EventRow key={it.key} data={data} it={it} isCoach={isCoach} own={own} onOpen={openFor(it)} />)}
      </div>

      <div className="card season">
        <div className="wk-head" style={{ marginBottom: 10 }}>
          <span className="label">Season so far</span>
          <button className="ghostlink" onClick={() => onOpen("stats")}>All stats ›</button>
        </div>
        <div className="tiles">
          {[[stats.played, "Played"], [stats.w, "Won"], [stats.dr, "Drawn"], [stats.pts, "Pts"]].map(([v, k]) => (
            <div className={"tile" + (k === "Pts" ? " pts" : "")} key={k}><div className="v">{v}</div><div className="k">{k}</div></div>
          ))}
        </div>
        <div className="formrow">
          {stats.form.length > 0 && <span className="label">Form</span>}
          {stats.form.map((r, i) => <span key={i} className={"pip " + r}>{r}</span>)}
          <span className="fa">{stats.gf} for · {stats.ga} against</span>
        </div>
      </div>

      {bdays.length > 0 && (
        <div className="card bdays">
          <div className="label">Birthdays coming up</div>
          {bdays.map(({ p, iso, age }) => (
            <div className="bd-row" key={p.id}>
              <span className="wk-ic birthday"><Cake size={16} /></span>
              <div className="wk-body">
                <div className="wk-title">{age != null ? `${shortName(p.name)} turns ${age}` : `${shortName(p.name)}'s birthday`}</div>
                <div className="wk-meta">{bdayDate(iso)}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// Reply sheet (D1: 1a sheets for parents). Big In / Out, an optional note
// (sent as the Out reason), closes once the reply is sent. Tapping the value
// already chosen clears it. payload: { kind: "game", fixture, playerId } or
// { kind: "session", session, occ, playerId } (D5); a bare { fixture,
// playerId } is a game. `returnTo` is the modal to reopen on close (the
// session sheet hands off to this one and wants itself back).
function ReplySheet({ data, payload, isCoach, me, patchLocal, showToast, close }) {
  const named = useContext(PageNamed);
  const isSession = payload.kind === "session";
  const fixture = isSession ? null : ((data.fixtures || []).find(x => x.id === payload.fixture?.id) || payload.fixture);
  const session = isSession ? ((data.sessions || []).find(x => x.id === payload.session?.id) || payload.session) : null;
  const occ = payload.occ;
  const player = data.players.find(p => p.id === payload.playerId);
  const first = firstName(player?.name) || "your player";
  const av = isSession ? session?.availability?.[occ] : fixture?.availability;
  const cur = av?.[payload.playerId]?.status || null;
  const [note, setNote] = useState("");
  const staff = getStaff(data.team);
  const head = staff.find(s => /head coach/i.test(s.role || "")) || staff[0];
  const coachFirst = head?.name ? firstName(head.name) : null;
  const by = isCoach ? "Coach" : (player?.name || "Parent");
  // A player signed in with their own email is replying for themselves.
  const self = !isCoach && selfIdsOf(me).includes(payload.playerId);
  const choose = (val) => {
    const status = cur === val ? null : val;
    sendReply({ kind: isSession ? "session" : "game", fixture, session, occ, playerId: payload.playerId, status, reason: note.trim(), by, first, self, players: data.players, patchLocal, showToast, named });
    close();
  };
  // Volunteering for a duty says In too, without closing the sheet.
  const sayIn = () => sendReply({ kind: "game", fixture, playerId: payload.playerId, status: "in", by, first, self, players: data.players, patchLocal, showToast, quiet: true, named });
  return (
    <>
      <div className="rs-title">{self ? "Your reply" : `Reply for ${first}`}</div>
      {isSession ? <SessionBrief s={session} occ={occ} /> : <GameBrief data={data} f={fixture} both />}
      <div className="rs-grid">
        <button className={"rs-btn in" + (cur === "in" ? " sel" : "")} onClick={() => choose("in")}><Check size={18} />In</button>
        <button className={"rs-btn out" + (cur === "out" ? " sel" : "")} onClick={() => choose("out")}><X size={18} />Out</button>
      </div>
      {!isSession && twinOf(data, fixture) && <div className="rs-both">Your reply covers both games this round.</div>}
      <input className="rs-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note for coach (optional)" aria-label="Note for coach" />
      {!isSession && fixture && player && <VolunteerDuties {...{ data, fixture, player, cur, self, isCoach, patchLocal, showToast, named, sayIn }} />}
      <div className="rs-foot">{coachFirst ? `Coach ${coachFirst} sees` : "The coach sees"} replies straight away. You can change it any time before {isSession ? "it starts" : "kick-off"}.</div>
    </>
  );
}

// Duties the coach asks volunteers for (team.dutyModes), on the In / Out
// sheet for a game: "Volunteer" while nobody has one, who has it once someone
// has (nobody else can then), and "Hand back" for this player's own. A round
// of two games (a two-team squad) shows each game's duties. An Out reply hides
// the offer; volunteering from no reply also says In.
function VolunteerDuties({ data, fixture, player, cur, self, isCoach, patchLocal, showToast, named, sayIn }) {
  const keys = enabledDuties(data.team).filter((k) => dutyMode(data.team, k) === "volunteer");
  if (!keys.length || fixtureState(fixture).past) return null;
  const twin = twinOf(data, fixture);
  const games = [fixture, twin].filter(Boolean).filter((g) => activeOn(player, g.dateISO) && inSquad(data, g, player.id));
  if (!games.length) return null;
  const first = firstName(player.name);
  const ours = (key) => (dutyDef(key).family ? (self ? "you" : `${first}'s family`) : (self ? "you" : first));
  const take = (g, key, playerId) => {
    saveDuty({ fixture: g, duty: key, playerId, self: self && !!playerId, data, patchLocal, showToast, named });
    if (playerId && cur !== "in") sayIn();
  };
  return (
    <div className="rs-vol">
      <div className="rs-vol-h">Volunteers needed</div>
      {games.flatMap((g) => keys.flatMap((k) => dutySlots(data, g, k)).map((key) => {
        const def = dutyDef(key);
        const holder = g[key] || "";
        const side = twin ? ` · ${sideOf(data, g) || g.time || ""}` : "";
        let line, btn = null;
        if (holder === player.id) {
          line = `${ours(key) === "you" ? "You're" : `${ours(key)[0].toUpperCase() + ours(key).slice(1)} is`} ${def.on}. Thanks!`;
          btn = <button className="softpill" onClick={() => take(g, key, "")}>Hand back</button>;
        } else if (holder) {
          line = `${dutyWho(data, key, holder) || "Someone"} has volunteered.`;
        } else if (cur === "out") {
          line = "Nobody yet. Reply In to volunteer.";
        } else {
          line = "Nobody yet.";
          btn = <button className="du-claim" onClick={() => take(g, key, player.id)}>{def.family ? "We'll do it" : self ? "I'll go in goal" : `${first} will`}</button>;
        }
        return (
          <div key={g.id + key} className="rs-vol-row">
            <span className={"dc-ic " + slotDuty(key)}><def.Icon size={15} /></span>
            <div className="du-body"><div className="dc-label">{dutyLabel(data, g, key)}{side}</div><div className="du-hint">{line}</div></div>
            {btn}
          </div>
        );
      }))}
    </div>
  );
}

/* ---------------- CALENDAR (S4, Direction C) ---------------- */
// Add to your calendar: one-tap subscription to the website's feed (Google /
// Apple / Outlook soft buttons, copy link). There is no whole-season .ics
// download: a copy never updates, and people expect it to. The feed URL comes
// from /api/feedinfo; without it (e.g. the chat artifact) there is no card.
function AddToCalendarCard() {
  const named = useContext(PageNamed);
  const [feed, setFeed] = useState(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    apiFetch("/api/feedinfo", { cache: "no-store" }, named)
      .then(r => (r.ok ? r.json() : null))
      .then(j => { if (j?.feedUrl) setFeed(j.feedUrl); })
      .catch(() => {});
  }, []);
  const webcal = feed ? feed.replace(/^https?:/, "webcal:") : null;
  const copy = () => { navigator.clipboard?.writeText(feed); setCopied(true); setTimeout(() => setCopied(false), 2000); };
  if (!feed) return null;
  return (
    <div className="card subcard">
      <div className="label">Add to your calendar</div>
      <div className="sub-text">Subscribe once and it stays in sync when a game moves.</div>
      <div className="sub-btns">
        <a className="softbtn" target="_blank" rel="noopener noreferrer" href={"https://calendar.google.com/calendar/render?cid=" + encodeURIComponent(webcal)}>Google</a>
        <a className="softbtn" href={webcal}>Apple</a>
        <a className="softbtn" target="_blank" rel="noopener noreferrer"
          href={"https://outlook.office.com/calendar/0/addfromweb?url=" + encodeURIComponent(feed) + "&name=" + encodeURIComponent("Team Calendar")}>Outlook</a>
      </div>
      <div className="sub-fine">Calendars refresh on their own schedule. Treat the link as team-private.</div>
      <div className="sub-links">
        <button className="ghostlink" onClick={copy}>{copied ? "Copied" : "Copy link"}</button>
      </div>
    </div>
  );
}

// What a day shows in the grid: the carnival badge on a carnival day (many
// games in one day, so no single crest — carnival games never reach
// monthItems, and a league game the same day still loses to the badge), else
// the opponent's crest on a game day, else one dot (birthday beats event
// beats training).
const dayMarker = (evs) => {
  const carnival = evs.find(e => e.kind === "carnival");
  if (carnival) return { carnival };
  const game = evs.find(e => e.kind === "game");
  if (game) return { game };
  const dot = evs.some(e => e.kind === "birthday") ? "birthday" : evs.some(e => e.kind === "event") ? "event" : evs.length ? "training" : null;
  return { dot };
};
// Row tap on the Calendar tab and in the day sheet.
const calOpenFor = (it, { openMatch, openPlayer, setModal }) => it.kind === "game"
  ? () => openMatch(it.ref)
  : it.kind === "birthday"
    ? () => openPlayer(it.ref)
    : () => setModal({ type: "session", payload: it.ref, occ: it.occ });
const monthISO = ({ year, month }, d) => `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

function CalendarTab({ data, isCoach, me, setModal, openMatch, openPlayer, season, months, month, setMonth }) {
  const today = new Date();
  const todayISO = isoLocal(today);
  const inSeason = todayISO >= season.startISO && todayISO <= season.endISO;
  const [selISO, setSelISO] = useState(inSeason ? todayISO : monthISO(month, 1));
  const own = ownPlayers(data, { isCoach, me });
  const { year } = month;
  const idx = months.findIndex((m) => sameMonth(m, month));

  const items = useMemo(() => monthItems(data, month.year, month.month), [data, month.year, month.month]);
  const byDay = useMemo(() => {
    const m = {}; items.forEach(it => { (m[it.dateISO] = m[it.dateISO] || []).push(it); }); return m;
  }, [items]);

  // Month grid, Monday-first: leading blanks, then one button per day.
  const first = new Date(year, month.month, 1);
  const lead = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month.month + 1, 0).getDate();
  const monthName = monthLong(first);
  const isThisMonth = today.getFullYear() === year && today.getMonth() === month.month;
  const listItems = isThisMonth ? items.filter(it => it.dateISO >= todayISO) : items;
  const hasEvent = items.some(it => it.kind === "event");
  const hasCarnival = items.some(it => it.kind === "carnival");

  const tapDay = (iso) => {
    setSelISO(iso);
    if ((byDay[iso] || []).length) setModal({ type: "day", payload: { iso } });
  };

  return (
    <>
      <div className="card calgrid">
        <div className="cg-head">
          <button className="cg-nav" aria-label="Previous month" disabled={idx <= 0} onClick={() => { if (idx > 0) setMonth(months[idx - 1]); }}><ChevronLeft size={16} strokeWidth={2.2} /></button>
          <span className="cg-month">{monthYearLabel(month)}</span>
          <button className="cg-nav" aria-label="Next month" disabled={idx < 0 || idx >= months.length - 1} onClick={() => { if (idx >= 0 && idx < months.length - 1) setMonth(months[idx + 1]); }}><ChevronRight size={16} strokeWidth={2.2} /></button>
        </div>
        <div className="cg-dow">{["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={i}>{d}</span>)}</div>
        <div className="cg-cells">
          {Array.from({ length: lead }, (_, i) => <span className="cal-blank" key={"b" + i} />)}
          {Array.from({ length: daysInMonth }, (_, i) => {
            const d = i + 1, iso = monthISO(month, d), evs = byDay[iso] || [];
            const { carnival, game, dot } = dayMarker(evs);
            const cls = "cal-cell" + (iso === selISO ? " sel" : iso === todayISO ? " today" : "");
            return (
              <button key={iso} className={cls} onClick={() => tapDay(iso)} aria-label={`${d} ${monthName}`}>
                <span className="n">{d}</span>
                {carnival && <span className="cal-carnival" aria-label="Carnival"><Medal size={13} /></span>}
                {!carnival && game && <OppCrest name={game.ref.opponent} logo={game.ref.opponentLogo} crest={game.ref.opponentCrest} className="cal-crest" discClass="cal-crest ph" />}
                {!carnival && !game && dot && <span className={"cal-dot " + dot} />}
              </button>
            );
          })}
        </div>
        <div className="cg-legend">
          <span><img src={OUR_CREST} alt="" />Game</span>
          <span><span className="cal-dot training" />Training</span>
          <span><span className="cal-dot birthday" />Birthday</span>
          {hasEvent && <span><span className="cal-dot event" />Event</span>}
          {hasCarnival && <span><span className="cal-carnival"><Medal size={9} /></span>Carnival</span>}
        </div>
      </div>

      <div className="card week callist">
        <div className="wk-head">
          <span className="label">{isThisMonth ? `Coming up in ${monthName}` : monthName}</span>
          {isCoach && <button className="ghostlink" onClick={() => setModal({ type: "sessionEdit", payload: null })}>Add training / activity</button>}
        </div>
        {listItems.length === 0 && <div className="wk-empty">Nothing scheduled in {monthName}.</div>}
        {listItems.map(it => <EventRow key={it.key} data={data} it={it} isCoach={isCoach} own={own} onOpen={calOpenFor(it, { openMatch, openPlayer, setModal })} />)}
        {isCoach && (
          <div className="pr-foot">
            <button className="ghostlink" onClick={() => setModal({ type: "scheduleImport", payload: { mode: "training" } })}>Import training</button>
          </div>
        )}
      </div>

      <AddToCalendarCard />
    </>
  );
}

// Day sheet (modal type "day"): "Thursday 18 June", then that day's rows.
// Tapping a row closes the sheet and opens the item as the list card does.
function DaySheet({ data, iso, isCoach, me, setModal, openMatch, openPlayer, close }) {
  const d = new Date(iso + "T00:00:00");
  const own = ownPlayers(data, { isCoach, me });
  const items = monthItems(data, d.getFullYear(), d.getMonth()).filter(it => it.dateISO === iso);
  const openThen = (it) => { const fn = calOpenFor(it, { openMatch, openPlayer, setModal }); return () => { close(); fn(); }; };
  return (
    <>
      <div className="day-title">{FULLDAYS[d.getDay()]} {d.getDate()} {monthLong(d)}</div>
      <div className="day-rows">
        {items.length === 0 && <div className="wk-empty">Nothing on this day. Enjoy the rest.</div>}
        {items.map(it => <EventRow key={it.key} data={data} it={it} isCoach={isCoach} own={own} onOpen={openThen(it)} noDay />)}
      </div>
    </>
  );
}

/* ---------------- RESULTS (S3, Direction C) ---------------- */
// Club crests come from components/Crest.jsx: the registry image (never a
// Squadi hotlink) or an initials disc when we have no artwork.

// Played / cancelled / upcoming, from the fixture alone.
const fixtureState = (f) => {
  const cancelled = f.status === "cancelled";
  const scored = f.us != null && f.them != null;
  const past = scored || f.status === "played" || isPastGame(f);
  const result = scored ? (f.us > f.them ? "win" : f.us < f.them ? "loss" : "draw") : null;
  return { cancelled, scored, past, upcoming: !cancelled && !past, result };
};
// "13 Jun" for the round column.
const shortDate = (iso) => { if (!iso) return "TBC"; const d = new Date(iso + "T00:00:00"); return `${d.getDate()} ${d.toLocaleDateString("en-AU", { month: "short" })}`; };

// MatchRow: round + date · home crest + name · score / kick-off · away crest + name.
// The home team is always on the left, so an away game flips us to the right;
// our side gets the crest ring and 800-weight ink text.
function MatchRow({ data, f, onTap }) {
  const home = f.homeAway === "H";
  const us = data.team.name, usLogo = ourCrest(data.team), opp = oppCrestFor(f.opponent, f.opponentLogo, f.opponentCrest);
  const { cancelled, scored, result } = fixtureState(f);
  // A carnival game: the carnival's name on a tag line, and a medal in the
  // round column when the game has no round (most don't).
  const carnival = carnivalOf(data, f);
  // A game in another competition (not the season): that competition's name
  // on the same tag line. The round column keeps its own round number.
  const comp = carnival ? null : competitionOf(f);
  // On a two-team squad's paired round: which of the two sides this game is.
  const sideTag = sideOf(data, f);
  const hs = home ? f.us : f.them, as = home ? f.them : f.us;
  // A finals round with no number is shown by its name's letters ("SF").
  const named = f.round ? "" : roundNameText(f.roundName) && roundTag(f.roundName) ? roundNameText(f.roundName) : "";
  const side = (ours, away) => (
    <div className={"mr-side" + (ours ? " ours" : "") + (away ? " away" : "")}>
      <Crest src={ours ? usLogo : opp.src} drawn={!ours && opp.drawn} name={ours ? us : f.opponent} ours={ours} fallback={clubCrestOrOurs(data.team)} fill={ours ? ourLogoFill(data.team) : 1} />
      <span className="mr-name">{ours ? us : f.opponent}</span>
    </div>
  );
  const centre = cancelled ? <span className="mstate">Canc</span>
    : scored ? <span className={"mscore " + result}>{hs}–{as}</span>
    : isPastGame(f) ? <span className="mstate none">No score</span>
    : <span className="mtime">{f.time || "TBC"}</span>;
  return (
    <div className={"mrow" + (cancelled ? " canc" : "")} role="button" tabIndex={0}
      onClick={onTap} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onTap(); } }}>
      <div className="mr-round"><div className="r">{f.round || (named ? <abbr title={named}>{roundTag(named)}</abbr> : carnival ? <Medal size={14} className="mr-medal" aria-label="Carnival game" /> : "–")}</div><div className="d">{shortDate(f.dateISO)}</div></div>
      {side(home, false)}
      <div className="mr-centre">{centre}</div>
      {side(!home, true)}
      {carnival && <div className="mrow-tag"><span className="mtag"><Medal size={10} /><span>{carnival.title}</span></span></div>}
      {comp && <div className="mrow-tag"><span className="mtag"><Trophy size={10} /><span>{comp.name}</span></span></div>}
      {sideTag && <div className="mrow-tag"><span className="sidetag">{sideTag}</span></div>}
    </div>
  );
}

function ResultsTab({ data, stats, isCoach, setModal, openMatch, onOpen }) {
  // By round, then date; a game without a round (a carnival game) slots in by date.
  // With more than one draw (the season and another competition) round numbers
  // no longer order the list, so it runs by date and kick-off.
  const byRound = (a, b) => (a.round && b.round && a.round !== b.round) ? a.round - b.round
    : String(a.dateISO || "").localeCompare(String(b.dateISO || "")) || (a.round || 0) - (b.round || 0);
  const sorted = [...data.fixtures].sort(inSideOrder(data, hasSeveralDraws(data.fixtures) ? byKickOff : byRound));
  const results = sorted.filter(f => fixtureState(f).past);
  const upcoming = sorted.filter(f => !fixtureState(f).past);
  const hasCarnivalGame = data.fixtures.some(f => isCarnivalGame(data, f));
  const hasCompetitionGame = data.fixtures.some(f => competitionOf(f) && !isCarnivalGame(data, f));
  return (
    <>
      <div className="card season-mini">
        <div className="sm-head">
          <span className="label">Season so far</span>
          <button className="ghostlink" onClick={() => onOpen("stats")}>All stats ›</button>
        </div>
        <div className="sm-body">
          <div className="sm-pips">{stats.form.map((r, i) => <span key={i} className={"pip lg " + r}>{r}</span>)}</div>
          <div className="wdl"><div className="v">{stats.w}–{stats.dr}–{stats.l}</div><div className="k">W · D · L</div></div>
        </div>
      </div>

      <div className="card reslist">
        <div className="rl-head"><span className="label">Results</span></div>
        {results.length === 0 && <div className="rl-empty">No results yet.</div>}
        {results.map(f => <MatchRow key={f.id} data={data} f={f} onTap={() => openMatch(f)} />)}
      </div>

      <div className="card reslist">
        <div className="rl-head">
          <span className="label">Fixtures</span>
          {isCoach && <button className="ghostlink" onClick={() => setModal({ type: "fixture", payload: null })}>Add fixture</button>}
        </div>
        {upcoming.length === 0 && <div className="rl-empty">No fixtures yet.</div>}
        {upcoming.map(f => <MatchRow key={f.id} data={data} f={f} onTap={() => openMatch(f)} />)}
        {isCoach && (
          <div className="pr-foot">
            <button className="ghostlink" onClick={() => setModal({ type: "scheduleImport", payload: { mode: "games" } })}>Import games</button>
            <button className="ghostlink" onClick={() => setModal({ type: "resultsImport" })}>Import results</button>
          </div>
        )}
      </div>

      {hasCarnivalGame && (
        <div className="footnote res-foot">Carnival games are tagged with their carnival and don't count toward the season record.</div>
      )}
      {hasCompetitionGame && (
        <div className="footnote res-foot">Games in another competition are tagged with its name and don't count toward the season record.</div>
      )}
    </>
  );
}

/* ---------------- SQUAD (S5, Direction C) ---------------- */
// The Players card list: everyone for the coach (ended guests included, so
// they can still be edited), only players active today for everyone else;
// guests last, then by shirt number. The Squad header kicker counts the same list.
const squadPlayers = (data, isCoach, todayISO = isoLocal(new Date())) => [...(data.players || [])]
  .filter(p => isCoach || activeOn(p, todayISO))
  .sort((a, b) => (!!a.guest === !!b.guest ? (a.number || 0) - (b.number || 0) : a.guest ? 1 : -1));
// "No goals yet" / "1 goal" / "3 goals · 2 assists".
const goalsText = (g, a) => (g ? `${g} ${g === 1 ? "goal" : "goals"}` : "No goals yet") + (a > 0 ? ` · ${a} ${a === 1 ? "assist" : "assists"}` : "");

// Coaches card: one row per staff member with a name; the head coach (first
// entry) gets the red avatar. WhatsApp is the only place the green is used;
// an email-only contact gets a soft mail button instead.
function CoachesCard({ team }) {
  const staff = getStaff(team).filter(s => s.name);
  if (!staff.length) return null;
  return (
    <div className="card coaches">
      <div className="label">Coaches</div>
      {staff.map((s, i) => {
        const head = i === 0 || /head coach/i.test(s.role || "");
        return (
          <div className="crow" key={i}>
            {s.photo
              ? <img className="avatar" src={s.photo} alt="" />
              : <span className={"avatar" + (head ? " head" : "")}>{String(s.name).trim().charAt(0).toUpperCase()}</span>}
            <div className="cr-body">
              <div className="cr-name">{s.name}</div>
              {s.role && <div className="cr-role">{s.role}</div>}
            </div>
            {s.mobile
              ? <a className="wa-sq" href={`https://wa.me/${intlPhone(s.mobile)}`} target="_blank" rel="noopener noreferrer" aria-label={`Message ${s.name} on WhatsApp`}><MessageCircle size={17} /></a>
              : s.email
                ? <a className="wa-sq mail" href={"mailto:" + s.email} aria-label={`Email ${s.name}`}><Mail size={16} /></a>
                : null}
          </div>
        );
      })}
    </div>
  );
}

// Squad tab: Players card (number, or the headshot with a number badge, name + position tag, goals text, the reply
// control for the next game, chevron → Player screen) and the Coaches card.
// Reply control: coach on every row, a parent on their own children only,
// nobody when there's no upcoming game. Add / import live in the coach footer;
// edit and remove moved to the Player screen and its editor.
function SquadTab({ data, stats, next, isCoach, me, setModal, openPlayer }) {
  const sm = {};
  stats.scorers.forEach(s => { sm[s.id] = s; });
  const todayISO = isoLocal(new Date());
  const players = squadPlayers(data, isCoach, todayISO);
  const ownIds = ownPlayers(data, { isCoach, me }).map(p => p.id);
  const canReply = (p) => !!next && (isCoach || ownIds.includes(p.id)) && inSquad(data, next, p.id);
  const openReply = (p) => setModal({ type: "reply", payload: { fixture: next, playerId: p.id } });
  const replyDay = next?.dateISO ? weekdayLong(next.dateISO) : "";
  const rowKey = (p) => (e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openPlayer(p); } };
  return (
    <>
      <div className="card plist">
        <div className="pl-head">
          <span className="label">Players</span>
          {isCoach && replyDay && <span className="pl-meta">{replyDay} replies</span>}
        </div>
        {players.length === 0 && <div className="pl-empty">No players yet.</div>}
        {players.map(p => {
          const s = sm[p.id] || { goals: 0, assists: 0 };
          const ended = p.guest && p.untilISO && todayISO > p.untilISO;
          const st = canReply(p) ? (next.availability?.[p.id]?.status || null) : undefined;
          return (
            <div className="prow" key={p.id} role="button" tabIndex={0} onClick={() => openPlayer(p)} onKeyDown={rowKey(p)}>
              {p.photo
                ? <div className={"pr-photo" + (p.guest ? " guest" : "")}><img src={p.photo} alt="" />{p.number ? <span className="numbadge">{p.number}</span> : null}</div>
                : <div className={"pr-num" + (p.guest ? " guest" : "")}>{p.number || ""}</div>}
              <div className="pr-body">
                <div className="pr-name">
                  <b>{playerFullName(p)}</b>
                  {p.position && <span className={"pos-pill pos-" + p.position}>{p.position}</span>}
                  {p.guest && <span className={"guesttag" + (ended ? " ended" : "")}>{ended ? "Guest · ended" : "Guest"}</span>}
                </div>
                {isCoach && p.guest && (p.fromISO || p.untilISO) && (
                  <div className="pr-dates">{p.fromISO ? fmtDate(p.fromISO) : "…"} → {p.untilISO ? fmtDate(p.untilISO) : "…"}</div>
                )}
                <div className="pr-goals">{goalsText(s.goals, s.assists)}</div>
              </div>
              {st !== undefined && (
                <button className={"rr-btn" + (st ? " " + st : "")} onClick={(e) => { e.stopPropagation(); openReply(p); }}>
                  {st === "in" ? "In" : st === "out" ? "Out" : "Reply"}
                </button>
              )}
              <ChevronRight size={15} color="#9AA3A6" style={{ flexShrink: 0 }} />
            </div>
          );
        })}
        {isCoach && (
          <div className="pr-foot">
            <button className="ghostlink" onClick={() => setModal({ type: "player", payload: null })}>Add player</button>
            <button className="ghostlink" onClick={() => setModal({ type: "playersImport" })}>Import player list</button>
          </div>
        )}
      </div>
      <CoachesCard team={data.team} />
    </>
  );
}

/* ---------------- DUTIES (S7, Direction C) ---------------- */
// "Two jobs each week: a family brings half-time fruit, and one player takes a
// turn in goal." — built from the duties this team runs.
const COUNT_WORDS = ["", "One job", "Two jobs", "Three jobs"];
const dutiesIntro = (keys) => {
  const jobs = keys.map((k) => DUTY_DEFS[k].job);
  const list = jobs.length === 1 ? jobs[0] : `${jobs.slice(0, -1).join(", ")}, and ${jobs[jobs.length - 1]}`;
  return `${COUNT_WORDS[jobs.length]} each week: ${list}.`;
};

// One card per round, a slot per duty. Parents claim fruit / jerseys for their
// own family (never the keeper); coaches assign or clear anything; past rounds
// fade and lose their controls. The server enforces the same rules (/api/duty).
// Team settings: how each duty the team uses is filled (team.dutyModes,
// /api/team-settings). The rota itself, who has which game, is the Duties
// screen's, opened from Home.
function DutyModesCard({ team, patchLocal }) {
  const named = useContext(PageNamed);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const setMode = async (key, mode) => {
    const before = team?.dutyModes;
    const apply = (modes) => patchLocal((d) => ({ ...d, team: { ...(d.team || {}), dutyModes: modes } }));
    apply({ ...(before || {}), [key]: mode });
    setBusy(key); setErr("");
    try {
      const j = await fetchJson("/api/team-settings", { dutyModes: { [key]: mode } }, { named });
      if (j?.team?.dutyModes) apply(j.team.dutyModes);
    } catch (e) {
      apply(before);
      setErr(saveErrorText(e));
    } finally { setBusy(""); }
  };
  return (
    <div className="card du-auto">
      <div className="label" style={{ marginBottom: 8 }}>Duties</div>
      <div className="note" style={{ marginBottom: 6 }}>Auto-assign goes down the squad in shirt-number order, skipping anyone who replied Out. Volunteers: families offer when they reply to a game.</div>
      {enabledDuties(team).map((key) => {
        const mode = dutyMode(team, key);
        return (
          <div key={key} className="du-mode">
            <span className="du-mode-name">{DUTY_DEFS[key].label}</span>
            <div className="du-seg" role="radiogroup" aria-label={`${DUTY_DEFS[key].label}: how it's filled`}>
              {[["auto", "Auto-assign"], ["volunteer", "Volunteers"]].map(([m, word]) => (
                <button key={m} role="radio" aria-checked={mode === m} className={"ds-chip" + (mode === m ? " on" : "")}
                  disabled={busy === key} onClick={() => mode !== m && setMode(key, m)}>{word}</button>
              ))}
            </div>
          </div>
        );
      })}
      {enabledDuties(team).includes("gk") && (() => {
        // One keeper a game, or one each half or third (team.dutyModes.keeper).
        const unit = periodUnit((team?.matchFormat || defaultFormatForAgeGroup(team?.ageGroup)).periods);
        const per = keeperPer(team);
        return (<>
          <div className="du-mode">
            <span className="du-mode-name">Keeper plays</span>
            <div className="du-seg" role="radiogroup" aria-label="How long a keeper plays">
              {[["game", "The whole game"], ["period", `Each ${unit}`]].map(([m, word]) => (
                <button key={m} role="radio" aria-checked={per === m} className={"ds-chip" + (per === m ? " on" : "")}
                  disabled={busy === "keeper"} onClick={() => per !== m && setMode("keeper", m)}>{word}</button>
              ))}
            </div>
          </div>
          {per === "period" && <div className="note" style={{ marginTop: 6 }}>Each game has an In goal turn for every {unit}, and the planner starts each {unit} with its keeper. Nobody is given two turns in one game.</div>}
        </>);
      })()}
      {err && <div className="note" style={{ color: "var(--red)", marginTop: 8 }}>{err}</div>}
    </div>
  );
}

function DutiesTab({ data, isCoach, me, setModal, patchLocal, showToast }) {
  const named = useContext(PageNamed);
  const [busy, setBusy] = useState("");
  const keys = enabledDuties(data.team);
  if (!keys.length) {
    return (
      <div className="card"><div className="empty"><div className="disp">Duties are turned off</div><div className="note">Fruit, jersey and goalkeeper duty can be switched on for this team from the club admin page.</div></div></div>
    );
  }
  // By round for a single draw; by date and kick-off once there is another competition's draw too.
  const fixtures = data.fixtures.filter((f) => f.dateISO && f.status !== "cancelled")
    .sort(inSideOrder(data, hasSeveralDraws(data.fixtures) ? byKickOff : (a, b) => (a.round || 0) - (b.round || 0)));
  const own = ownPlayers(data, { isCoach, me });
  const openSheet = (f, duty) => setModal({ type: "duty", payload: { fixtureId: f.id, duty } });
  // Auto-assign (coach): one duty at a time, over the games still to come on
  // this screen; the server works out the rotation (lib/dutyRotation.js).
  const upcoming = fixtures.filter((f) => !fixtureState(f).past);
  const autoFill = async (key) => {
    const def = DUTY_DEFS[key];
    if (!autoAssign(data, key, upcoming.map((f) => f.id)).length) { showToast(`${def.label}: every game to come already has someone`); return; }
    setBusy(key);
    try {
      const j = await fetchJson("/api/duty", { duty: key, auto: true, fixtureIds: upcoming.map((f) => f.id) }, { named });
      const got = Array.isArray(j?.assigned) ? j.assigned : [];
      const games = new Set(got.map((a) => a.fixtureId)).size;
      if (got.length) {
        const perPeriod = keeperPer(data.team) === "period";
        patchLocal((d) => ({ ...d, fixtures: (d.fixtures || []).map((x) => got.filter((a) => a.fixtureId === x.id).reduce((g, a) => {
          const slot = a.slot || key;
          const out = withDuty(g, slot, a.playerId, perPeriod);
          if (out.dutyMoved?.[slot]) { const { [slot]: _done, ...rest } = out.dutyMoved; out.dutyMoved = rest; }
          return out;
        }, x)) }));
      }
      showToast(got.length ? `${def.label} assigned for ${games} game${games === 1 ? "" : "s"}, in squad order` : `${def.label}: every game to come already has someone`);
    } catch (e) {
      console.error("Could not auto-assign:", e);
      showToast(e?.status === 403 && e.message ? e.message : "Couldn't auto-assign. Try again.");
    } finally {
      setBusy("");
    }
  };

  // Auto-assign or volunteers, per duty (team.dutyModes, /api/team-settings).
  const setMode = async (key, mode) => {
    const before = data.team?.dutyModes;
    const apply = (modes) => patchLocal((d) => ({ ...d, team: { ...(d.team || {}), dutyModes: modes } }));
    apply({ ...(before || {}), [key]: mode });
    setBusy("mode" + key);
    try {
      const j = await fetchJson("/api/team-settings", { dutyModes: { [key]: mode } }, { named });
      if (j?.team?.dutyModes) apply(j.team.dutyModes);
      showToast(mode === "volunteer" ? `${DUTY_DEFS[key].label}: families volunteer when they reply` : `${DUTY_DEFS[key].label}: auto-assigned by the coach`);
    } catch (e) {
      console.error("Could not save how duties are filled:", e);
      apply(before);
      showToast("Couldn't save that. Try again.");
    } finally {
      setBusy("");
    }
  };

  // One keeper a game, or one each half or third (team.dutyModes.keeper).
  const periodWord = periodUnit((data.team?.matchFormat || defaultFormatForAgeGroup(data.team?.ageGroup)).periods);
  const setKeeper = async (per) => {
    const before = data.team?.dutyModes;
    const apply = (modes) => patchLocal((d) => ({ ...d, team: { ...(d.team || {}), dutyModes: modes } }));
    apply({ ...(before || {}), keeper: per });
    setBusy("keeper");
    try {
      const j = await fetchJson("/api/team-settings", { dutyModes: { keeper: per } }, { named });
      if (j?.team?.dutyModes) apply(j.team.dutyModes);
      showToast(per === "period" ? `In goal: a different keeper each ${periodWord}` : "In goal: one keeper for the whole game");
    } catch (e) {
      console.error("Could not save how long a keeper plays:", e);
      apply(before);
      showToast("Couldn't save that. Try again.");
    } finally {
      setBusy("");
    }
  };

  const slot = (f, key, past) => {
    const def = dutyDef(key);
    const cur = f[key] || "";
    const who = dutyWho(data, key, cur);
    const kids = own.filter((p) => activeOn(p, f.dateISO) && inSquad(data, f, p.id));
    const mine = !!cur && kids.some((p) => p.id === cur);
    let act = null, control = null, hint = null;
    const asking = !past && !cur && dutyMode(data.team, key) === "volunteer";
    if (!past && isCoach) {
      act = () => openSheet(f, key);
      control = <span className="softpill">{cur ? "Change" : "Assign"}</span>;
      hint = asking ? "Waiting for a volunteer · tap to assign" : "Tap to assign";
    } else if (!past && familyCanTake(data.team, key) && kids.length) {
      if (!cur) {
        act = kids.length === 1
          ? () => saveDuty({ fixture: f, duty: key, playerId: kids[0].id, self: !!kids[0].isSelf, data, patchLocal, showToast, named })
          : () => openSheet(f, key);
        control = <button className="du-claim" onClick={(e) => { e.stopPropagation(); act(); }}>I'll do it</button>;
        hint = asking ? "Open for a volunteer" : "Tap to volunteer";
      } else if (mine) {
        act = () => openSheet(f, key);
        control = <span className="softpill">Yours</span>;
      }
    }
    return (
      <div key={key} className={"du-slot" + (act ? " tap" : "")} role={act ? "button" : undefined} tabIndex={act ? 0 : undefined}
        onClick={act || undefined} onKeyDown={act ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); act(); } } : undefined}>
        <span className={"dc-ic " + slotDuty(key)}><def.Icon size={15} /></span>
        <div className="du-body">
          <div className="dc-label">{dutyLabel(data, f, key)}</div>
          <div className={"du-val" + (who ? "" : " none")}>{who || "Not assigned yet"}</div>
          {!past && f.dutyMoved?.[key] && <div className="du-moved">{movedNote(data, key, f.dutyMoved[key])}</div>}
          {hint && <div className="du-hint">{hint}</div>}
        </div>
        {control}
      </div>
    );
  };

  return (
    <div className="duties">
      <div className="du-intro">{dutiesIntro(keys)}</div>
      {isCoach && (
        <div className="card du-auto">
          <div className="dc-label">How each duty is filled</div>
          <div className="du-auto-note">Auto-assign fills the empty slots in the games still to come, down the squad in shirt-number order, skipping anyone who replied Out. Volunteers: families offer when they reply In or Out for a game, and once someone has, the others see who.</div>
          {keys.map((key) => {
            const mode = dutyMode(data.team, key);
            return (
              <div key={key} className="du-mode">
                <span className="du-mode-name">{DUTY_DEFS[key].label}</span>
                <div className="du-seg" role="radiogroup" aria-label={`${DUTY_DEFS[key].label}: how it's filled`}>
                  {[["auto", "Auto-assign"], ["volunteer", "Volunteers"]].map(([m, word]) => (
                    <button key={m} role="radio" aria-checked={mode === m} className={"ds-chip" + (mode === m ? " on" : "")}
                      disabled={busy === "mode" + key} onClick={() => mode !== m && setMode(key, m)}>{word}</button>
                  ))}
                </div>
                {mode === "auto" && upcoming.length > 0 && (
                  <button className="softpill du-fill" disabled={busy === key} onClick={() => autoFill(key)} aria-label={`Auto-assign ${DUTY_DEFS[key].label}`}>
                    {busy === key ? "Assigning…" : "Assign now"}
                  </button>
                )}
              </div>
            );
          })}
          {keys.includes("gk") && (
            <div className="du-mode">
              <span className="du-mode-name">Keeper plays</span>
              <div className="du-seg" role="radiogroup" aria-label="How long a keeper plays">
                {[["game", "The whole game"], ["period", `Each ${periodWord}`]].map(([m, word]) => (
                  <button key={m} role="radio" aria-checked={keeperPer(data.team) === m} className={"ds-chip" + (keeperPer(data.team) === m ? " on" : "")}
                    disabled={busy === "keeper"} onClick={() => keeperPer(data.team) !== m && setKeeper(m)}>{word}</button>
                ))}
              </div>
            </div>
          )}
          {keys.includes("gk") && keeperPer(data.team) === "period" && (
            <div className="du-auto-note">Each game has an In goal turn for every {periodWord}, filled the same way, and the planner starts each {periodWord} with its keeper. Nobody is given two turns in one game.</div>
          )}
          {upcoming.length > 0 && (<>
            <button className="washare du-share" onClick={() => shareToWhatsApp(rosterText(data, [...upcoming].sort(byKickOff), { link: appLink() }), showToast)}>
              <Send size={13} />Share the roster to WhatsApp
            </button>
            <button className="softpill du-copy" onClick={() => copyMessage(rosterText(data, [...upcoming].sort(byKickOff), { link: appLink() }), showToast)}>Copy message</button>
          </>)}
        </div>
      )}
      {fixtures.length === 0 && <div className="card quiet">No games on the calendar yet.</div>}
      {fixtures.map((f) => {
        const past = fixtureState(f).past;
        return (
          <div key={f.id} className={"card ducard" + (past ? " past" : "")}>
            <div className="du-head">
              <span className="du-round">{roundShort(f) || "—"}</span>
              <OppCrest name={f.opponent} logo={f.opponentLogo} crest={f.opponentCrest} className="du-crest" discClass="du-crest ph" />
              <span className="du-opp">vs {f.opponent}{competitionOf(f) ? ` · ${competitionOf(f).name}` : ""}</span>
              {sideOf(data, f) && <span className="sidetag">{sideOf(data, f)}</span>}
              <span className="du-date">{fmtDate(f.dateISO)}</span>
            </div>
            {keys.flatMap((k) => dutySlots(data, f, k)).map((key) => slot(f, key, past))}
            {isCoach && !past && (
              <button className="washare du-share" aria-label={`Share ${roundShort(f) || "this game"}'s duties to WhatsApp`} onClick={() => shareToWhatsApp(gameDutyText(data, f, { link: appLink() }), showToast)}>
                <Send size={13} />Share to WhatsApp
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Duty sheet (1a). Parent: claim fruit / jerseys for their family (pick the
// child when they have several), or release their own claim. A player signed
// in as themselves does the same in their own name. Coach: pick a
// family (fruit, jerseys) or a player (in goal); Clear when assigned (D6).
function DutySheet({ data, payload, isCoach, me, patchLocal, showToast, close }) {
  const named = useContext(PageNamed);
  const f = (data.fixtures || []).find((x) => x.id === payload?.fixtureId);
  const key = payload?.duty;
  const def = key ? dutyDef(key) : null;
  const own = ownPlayers(data, { isCoach, me });
  const kids = f ? own.filter((p) => activeOn(p, f.dateISO) && inSquad(data, f, p.id)) : [];
  const [pick, setPick] = useState(kids[0]?.id || "");
  if (!f || !def) return null;
  const cur = f[key] || "";
  const who = dutyWho(data, key, cur);
  const mine = !!cur && kids.some((p) => p.id === cur);
  const players = playersFor(data, f).filter((p) => activeOn(p, f.dateISO)).sort((a, b) => (a.number || 0) - (b.number || 0));
  const staff = getStaff(data.team);
  const head = staff.find((s) => /head coach/i.test(s.role || "")) || staff[0];
  const coachFirst = head?.name ? firstName(head.name) : null;
  const write = (playerId) => { saveDuty({ fixture: f, duty: key, playerId, self: !isCoach && !!kids.find((p) => p.id === playerId)?.isSelf, data, patchLocal, showToast, named }); close(); };
  const title = `${dutyLabel(data, f, key)} · ${roundLabel(f) || "this game"}`;
  const brief = <GameBrief data={data} f={f} />;
  const sorted = coachFirst ? `We'll let Coach ${coachFirst} know it's sorted.` : "We'll let the coach know it's sorted.";

  if (isCoach) {
    return (<>
      <div className="rs-title">{title}</div>
      {brief}
      <div className="ds-list">
        {players.map((p) => {
          const guardian = p.guardians?.[0]?.name || p.parentName || "";
          return (
            <button key={p.id} className="ds-row" onClick={() => write(p.id)}>
              <span className="ds-disc">{initials(p.name)}</span>
              <span className="ds-name">{def.family ? `${p.name}'s family` : p.name}</span>
              <span className="ds-sub">{def.family ? (guardian ? firstName(guardian) : "No contact") : [p.number ? `#${p.number}` : "", p.position || ""].filter(Boolean).join(" · ")}</span>
              {p.id === cur && <Check size={18} color="var(--pitch)" strokeWidth={2.5} aria-label="Assigned" />}
            </button>
          );
        })}
        {players.length === 0 && <div className="wi-empty">No players on the squad yet.</div>}
      </div>
      {cur && <button className="btn danger ds-btn" onClick={() => write("")}>Clear</button>}
    </>);
  }

  // Parent view: fruit and jerseys, and in goal when asked of volunteers.
  if (!familyCanTake(data.team, key) || !kids.length) return null;
  if (mine) {
    // A player signed in as themselves holds the duty in their own name.
    const selfOn = !!kids.find((p) => p.id === cur)?.isSelf;
    return (<>
      <div className="rs-title">{title}</div>
      {brief}
      <div className="ds-body">{def.family ? `${selfOn ? "You're" : "Your family is"} on ${def.word === "jersey" ? "jerseys" : def.word} this round. Thanks!` : `${selfOn ? "You're" : `${firstName(kids.find((p) => p.id === cur)?.name)} is`} in goal this round. Thanks!`}</div>
      <button className="btn danger ds-btn" onClick={() => write("")}>Can't do it after all</button>
    </>);
  }
  if (cur) {
    return (<>
      <div className="rs-title">{title}</div>
      {brief}
      <div className="ds-body">{who} already has this one. Thanks for offering!</div>
    </>);
  }
  const n = players.length;
  const body = key === "fruit"
    ? `Half-time fruit for ${n} ${n === 1 ? "kid" : "kids"} — oranges or watermelon go down well. ${sorted}`
    : slotDuty(key) === "gk" ? `A turn in goal for ${slotPeriodName(data, f, key) ? `the ${slotPeriodName(data, f, key)} of ` : ""}this game. ${sorted}`
    : `Take the jerseys home after the game and bring them back washed for the next one. ${sorted}`;
  return (<>
    <div className="rs-title">{title}</div>
    {brief}
    <div className="ds-body">{body}</div>
    {kids.length > 1 && (
      <div className="ds-chips" role="radiogroup" aria-label="Whose family">
        {kids.map((p) => (
          <button key={p.id} role="radio" aria-checked={pick === p.id} className={"ds-chip" + (pick === p.id ? " on" : "")} onClick={() => setPick(p.id)}>
            {p.isSelf ? "You" : def.family ? `${shortName(p.name)}'s family` : shortName(p.name)}
          </button>
        ))}
      </div>
    )}
    <button className="btn ds-btn" onClick={() => write(pick || kids[0].id)}>{def.yes}</button>
  </>);
}

/* ---------------- STATS ---------------- */
// Stats (S8, Direction C): five tiles, For / Against / Diff with the last-5
// form pips, Goals by round as plain CSS bars (9 px per goal, capped at the
// 66 px column; tap opens the match) and Top scorers with a progress bar
// relative to the top scorer (tap opens the player). Read-only.
const resultOf = (f) => f.us > f.them ? "W" : f.us < f.them ? "L" : "D";
const barPx = (g) => Math.min(66, Math.max(4, g * 9));
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function StatsTab({ data, stats, openMatch, openPlayer }) {
  // Played fixtures in date order — the same set computeStats counts (so no
  // carnival games, and none outside the season's dates).
  const rounds = useMemo(() => data.fixtures
    .filter(f => f.status === "played" && f.us != null && f.them != null && countsForSeason(data, f) && inSeason(data, f))
    .sort((a, b) => a.dateISO.localeCompare(b.dateISO)), [data]);
  const diff = stats.gf - stats.ga;
  const scorers = stats.scorers.filter(p => p.goals > 0);
  const top = scorers[0]?.goals || 1;
  return (
    <>
      <div className="tiles st-tiles">
        {[[stats.played, "Played", ""], [stats.w, "Won", " won"], [stats.dr, "Drew", " drew"], [stats.l, "Lost", " lost"], [stats.pts, "Pts", " pts"]].map(([v, k, cls]) => (
          <div className={"tile" + cls} key={k}><div className="v">{v}</div><div className="k">{k}</div></div>
        ))}
      </div>

      <div className="card st-fad">
        <div className="row">
          <div><div className="k">For</div><div className="v">{stats.gf}</div></div>
          <div><div className="k">Against</div><div className="v">{stats.ga}</div></div>
          <div><div className="k">Diff</div><div className={"v " + (diff > 0 ? "pos" : diff < 0 ? "neg" : "zero")}>{(diff > 0 ? "+" : "") + diff}</div></div>
          {stats.form.length > 0 && (
            <div className="st-pips">{stats.form.map((r, i) => <span key={i} className={"pip " + r}>{r}</span>)}</div>
          )}
        </div>
      </div>

      <div className="card st-rounds">
        <div className="st-head">
          <span className="label">Goals by round</span>
          <span className="st-legend"><span><i className="for" />For</span><span><i className="against" />Against</span></span>
        </div>
        {rounds.length === 0 ? <div className="st-empty">No completed matches yet.</div> : (
          <div className="st-bars">
            {rounds.map(f => (
              <button key={f.id} className="st-col" onClick={() => openMatch(f)} aria-label={`${roundLabel(f) || "Game"}, ${f.us}–${f.them}`}>
                <div className="st-pair">
                  <span className="gf" style={{ height: barPx(f.us) }} />
                  <span className="ga" style={{ height: barPx(f.them) }} />
                </div>
                <span className={"st-score " + resultOf(f)}>{f.us}–{f.them}</span>
                <span className="st-rd">{roundShort(f) || "–"}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="card st-scorers">
        <div className="label">Top scorers</div>
        {scorers.length === 0 && <div className="pl-empty">No goals recorded yet.</div>}
        {scorers.map(p => (
          <button key={p.id} className="sc-row" onClick={() => openPlayer(p)}>
            <span className="pr-num">{p.number || ""}</span>
            <span className="pr-body">
              <span className="pr-name">
                <b>{p.name}</b>
                {p.position && <span className={"pos-pill pos-" + p.position}>{p.position}</span>}
              </span>
              <span className="sc-track"><span className="sc-fill" style={{ width: `${Math.round(p.goals / top * 100)}%` }} /></span>
            </span>
            <span className="sc-txt">{plural(p.goals, "goal")}{p.assists > 0 ? ` · ${plural(p.assists, "assist")}` : ""}</span>
          </button>
        ))}
      </div>

      <div className="st-foot">Tap a round to open the match.</div>
    </>
  );
}

/* ---------------- SETTINGS ---------------- */
function KnowledgeEditor({ data, persist, isCoach }) {
  const named = useContext(PageNamed);
  const docs = data.knowledge || [];
  const [busy, setBusy] = useState("");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pName, setPName] = useState(""); const [pText, setPText] = useState("");

  const [urlOpen, setUrlOpen] = useState(false);
  const [url, setUrl] = useState("");

  const addUrl = async () => {
    if (!url.trim()) return;
    setBusy("Fetching page…");
    try {
      const res = await apiFetch("/api/fetchdoc", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: url.trim() }) }, named);
      const j = await res.json();
      if (!res.ok) { setBusy(j.error || "Couldn't fetch that page."); return; }
      saveDocs([...docs, { id: uid(), name: j.name, text: j.text, chars: j.text.length, sourceUrl: url.trim(), addedAt: Date.now() }]);
      setUrl(""); setUrlOpen(false); setBusy("");
    } catch { setBusy("Couldn't fetch that page (this only works on the live website)."); }
  };

  const saveDocs = (next) => persist({ ...data, knowledge: next, isSample: false });
  const onPdf = async (file) => {
    if (!file) return;
    setBusy("Reading " + file.name + "…");
    try {
      const text = await pdfToText(file);
      if (!text || text.length < 20) { setBusy("Couldn't read text from that PDF (it may be a scan/image)."); return; }
      saveDocs([...docs, { id: uid(), name: file.name.replace(/\.pdf$/i, ""), text, chars: text.length, addedAt: Date.now() }]);
      setBusy("");
    } catch (e) { setBusy("Couldn't read that PDF: " + e.message); }
  };
  const addPaste = () => {
    if (!pName.trim() || !pText.trim()) return;
    saveDocs([...docs, { id: uid(), name: pName.trim(), text: pText.trim(), chars: pText.trim().length, addedAt: Date.now() }]);
    setPName(""); setPText(""); setPasteOpen(false);
  };
  const del = (id) => saveDocs(docs.filter(d => d.id !== id));

  if (!isCoach) {
    return <div className="note">{docs.length ? `${docs.length} document${docs.length > 1 ? "s" : ""} loaded for the Ask feature.` : "No documents loaded yet."}</div>;
  }

  return (<>
    <div className="note" style={{ marginBottom: 10 }}>Upload Football QLD or club PDFs (rules, by-laws, policies, a tournament's rules). The text is extracted and used to answer questions in the Ask tab. Keep it to a few key documents.</div>
    {docs.map(d => (
      <div className="kdoc" key={d.id}>
        <FileText size={16} color="var(--pitch)" />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 14 }}>{d.name}</div>
          <div className="note" style={{ fontSize: 11 }}>{Math.round((d.chars || 0) / 1000)}k characters</div>
        </div>
        <button className="chip" onClick={() => del(d.id)}><Trash2 size={13} /></button>
      </div>
    ))}
    {busy && <div className="note" style={{ margin: "8px 0", color: "var(--pitch)" }}>{busy}</div>}
    <div className="chips" style={{ marginTop: 12 }}>
      <label className="chip" style={{ cursor: "pointer" }}>
        <Plus size={13} />Upload PDF
        <input type="file" accept="application/pdf" style={{ display: "none" }} onChange={e => onPdf(e.target.files?.[0])} />
      </label>
      <button className="chip" onClick={() => setPasteOpen(!pasteOpen)}><Plus size={13} />Paste text</button>
      <button className="chip" onClick={() => setUrlOpen(!urlOpen)}><Plus size={13} />Add from web page</button>
    </div>
    {urlOpen && (
      <div style={{ marginTop: 10, display: "flex", gap: 8 }}>
        <input className="inp" placeholder="https://olympicfc.com.au/?p=12792" value={url} onChange={e => setUrl(e.target.value)} style={{ flex: 1 }} />
        <button className="btn" style={{ width: "auto", padding: "0 16px" }} onClick={addUrl} disabled={!url.trim()}>Fetch</button>
      </div>
    )}
    {pasteOpen && (
      <div style={{ marginTop: 10 }}>
        <input className="inp" placeholder="Document name" value={pName} onChange={e => setPName(e.target.value)} style={{ marginBottom: 8 }} />
        <textarea className="inp" rows={4} placeholder="Paste the text…" value={pText} onChange={e => setPText(e.target.value)} />
        <button className="btn" style={{ marginTop: 8 }} onClick={addPaste} disabled={!pName.trim() || !pText.trim()}>Add document</button>
      </div>
    )}
  </>);
}

function AskTab({ data, isCoach, account }) {
  const named = useContext(PageNamed);
  // The server already knows who is asking; with no answer from it, nobody is.
  const allowed = !!account;
  const [q, setQ] = useState("");
  const [msgs, setMsgs] = useState([]);   // { role: "you" | "bot", text, src? }
  const [busy, setBusy] = useState(false);
  // Focus is tracked here only for the bar's own offset; the nav hides through
  // App's typing mechanism.
  const [focused, setFocused] = useState(false);
  const docs = data.knowledge || [];
  const chips = cannedQuestions(data);
  const endRef = useRef(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  // Newest bubble into view (jsdom has no scrollIntoView).
  useEffect(() => {
    const el = endRef.current;
    if (el && typeof el.scrollIntoView === "function") el.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [msgs, busy]);

  const ask = async (text) => {
    const question = (text ?? q).trim();
    if (!question || busy) return;
    setQ("");
    const history = msgs.slice(-6);
    const next = [...msgs, { role: "you", text: question }];
    setMsgs(next);
    setBusy(true);
    const push = (answer, src) => { if (!alive.current) return; setMsgs([...next, { role: "bot", text: answer, src }]); setBusy(false); };
    const canned = cannedAnswer(data, question);
    if (canned) {
      // Answered here from the team's own schedule, and kept with who asked,
      // as /api/ask keeps every question it answers. Never in the way.
      Promise.resolve().then(() => apiFetch("/api/ask-log", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question }) }, named)).catch(() => {});
      setTimeout(() => push(canned.text, canned.src), 650);
      return;
    }
    const fallback = askFallback(data.team);
    try {
      const res = await apiFetch("/api/ask", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, history })
      }, named);
      let j = null;
      try { j = await res.json(); } catch { j = null; }
      const answer = String(j?.answer || "").trim();
      if (answer) push(answer, "Team assistant");
      else if (!res.ok && j?.error) push(String(j.error), "Team assistant");
      else push(fallback, "Team assistant");
    } catch {
      push(fallback, "Team assistant");
    }
  };

  const docsLine = isCoach
    ? (docs.length ? `${docs.length} document${docs.length === 1 ? "" : "s"} loaded.` : "No documents loaded yet. Add club and Football Queensland PDFs in Team settings.")
    : null;

  return (
    <div className="ask">
      <div className="card ask-intro">
        <span className="lc-ic"><Sparkles size={18} /></span>
        <div className="ask-intro-body">
          <div className="ask-intro-title">Ask about fixtures, training, duties or the team's documents.</div>
          <div className="ask-intro-sub">It answers from our documents and schedule. It won't make up rules.<br />The club can see the questions asked here and who asked them.{docsLine && <><br />{docsLine}</>}</div>
        </div>
      </div>

      {!allowed ? (
        <div className="card ask-signin">
          <div className="ask-signin-title">Sign in to ask.</div>
          <div className="ask-signin-sub">Open Viewing as and choose who you are, then come back here.</div>
        </div>
      ) : (<>
        {msgs.length === 0 && (
          <div className="ask-chips">
            {chips.map((c) => <button type="button" className="ask-chip" key={c} onClick={() => ask(c)}>{c}</button>)}
          </div>
        )}

        {msgs.map((m, i) => m.role === "you"
          ? <div className="ask-me" key={i}>{m.text}</div>
          : <div className="ask-ai" key={i}>{m.text}<div className="ask-src">From: {m.src || "Team assistant"}</div></div>
        )}
        {busy && <div className="ask-typing">Checking the team's documents…</div>}
        <div ref={endRef} />

        <div className="ask-bar" style={{ bottom: focused ? 0 : ASK_BAR_BOTTOM }}>
          <input value={q} placeholder="Ask about the team…" aria-label="Ask about the team"
            onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); ask(); } }}
            onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />
          <button type="button" className="ask-send" aria-label="Send" onClick={() => ask()} disabled={busy || !q.trim()}>
            <Send size={18} />
          </button>
        </div>
      </>)}
    </div>
  );
}

function StaffEditor({ t, setT, isCoach }) {
  const staff = t.staff || getStaff(t).map(s => ({ ...s }));
  const update = (next) => setT({ ...t, staff: next });
  const setS = (i, patch) => update(staff.map((s, j) => j === i ? { ...s, ...patch } : s));
  const add = () => update([...staff, { role: "", name: "", mobile: "", email: "", photo: "" }]);
  const del = (i) => update(staff.filter((_, j) => j !== i));
  const onPhoto = async (i, file) => { if (!file) return; try { setS(i, { photo: await downscaleImage(file) }); } catch {} };
  // A squad that plays as two teams: each coach can have one of their own.
  const sides = Array.isArray(t.sides) ? t.sides.filter(Boolean) : [];

  if (!isCoach) {
    return (<>
      {staff.filter(s => s.name).map((s, i) => (
        <div className="staffrow" key={i}>
          {s.photo ? <img className="savatar" src={s.photo} alt={s.name} /> : <div className="savatar">{initials(s.name)}</div>}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="staffrole">{s.role}</div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>{s.name}</div>
            <div className="chips" style={{ marginTop: 6 }}>
              {s.mobile && <a className="washare" href={`https://wa.me/${intlPhone(s.mobile)}`} target="_blank" rel="noopener noreferrer"><Send size={13} />WhatsApp</a>}
              {s.mobile && <a className="chip lnk" href={"tel:" + s.mobile.replace(/\s+/g, "")}><Phone size={13} />Call</a>}
              {s.email && <a className="chip lnk" href={"mailto:" + s.email}><Mail size={13} />Email</a>}
            </div>
          </div>
        </div>
      ))}
    </>);
  }

  return (<>
    {staff.map((s, i) => (
      <div key={i} style={{ borderTop: i ? "1px solid var(--line)" : "none", paddingTop: i ? 12 : 0, marginBottom: 12 }}>
        <div style={{ display: "flex", gap: 10, marginBottom: 8, alignItems: "center" }}>
          {s.photo ? <img className="savatar" src={s.photo} alt="" /> : <div className="savatar">{initials(s.name || "?")}</div>}
          <label className="chip" style={{ cursor: "pointer" }}>
            <Plus size={13} />Photo
            <input type="file" accept="image/*" style={{ display: "none" }} onChange={e => onPhoto(i, e.target.files?.[0])} />
          </label>
          {s.photo && <button className="chip" onClick={() => setS(i, { photo: "" })}>Remove</button>}
          <button className="chip" style={{ marginLeft: "auto" }} onClick={() => del(i)}><Trash2 size={13} /></button>
        </div>
        <div className="row2">
          <div className="field"><label>Role</label><input className="inp" value={s.role} onChange={e => setS(i, { role: e.target.value })} placeholder="Head coach" /></div>
          <div className="field"><label>Name</label><input className="inp" value={s.name} onChange={e => setS(i, { name: e.target.value })} /></div>
        </div>
        <div className="row2">
          <div className="field"><label>Mobile</label><input className="inp" value={s.mobile || ""} onChange={e => setS(i, { mobile: e.target.value })} placeholder="0400 000 000" /></div>
          <div className="field"><label>Email</label><input className="inp" value={s.email || ""} onChange={e => setS(i, { email: e.target.value })} /></div>
        </div>
        {sides.length === 2 && (
          <div className="field"><label>Game day team</label>
            <div className="seg" role="group" aria-label={`Game day team for ${s.name || "this staff member"}`}>
              {["", ...sides].map(sd => <button key={sd || "both"} type="button" className={(sides.includes(s.side) ? s.side : "") === sd ? "sel" : ""} aria-pressed={(sides.includes(s.side) ? s.side : "") === sd}
                onClick={() => { const { side, ...rest } = s; update(staff.map((x, j) => j === i ? (sd ? { ...rest, side: sd } : rest) : x)); }}>{sd || "Both"}</button>)}
            </div>
          </div>
        )}
      </div>
    ))}
    {sides.length === 2 && <div className="note" style={{ marginBottom: 10 }}>A coach with a game day team picks and plans that team's games and can see the other's. Both: either team's. It goes by the email they sign in with.</div>}
    {staff.length < STAFF_MAX && <button className="chip" onClick={add}><Plus size={13} />Add staff member</button>}
  </>);
}

// team.* fields owned by the narrow /api/team-settings route. They never sit in
// the Team-details draft, so "Save team details" can't rewrite them with a
// stale copy and a card's patch can't be mistaken for an edit to the draft.
const NARROW_TEAM_KEYS = ["dutyModes", "parentsSee", "matchFormat", "rules", "strip", "logo", "logoFill", "logoSite"];
const teamDetails = (team) => {
  const d = { ...(team || {}) };
  NARROW_TEAM_KEYS.forEach((k) => delete d[k]);
  return d;
};

// Team settings in groups, in the order of the chips at the top of the page
// (and of the page itself under "All"). `coach`: nothing in it for anyone else.
const SETTINGS_GROUPS = [
  { id: "team", title: "Team" },
  { id: "matchday", title: "Match day", coach: true },
  { id: "parents", title: "Parents" },
  { id: "data", title: "Fixtures", coach: true }
];

function SettingsTab({ data, isCoach, persist, patchLocal, setIsCoach, setModal, account, formatSaves, squadSaves, queueFor, onOpen, isAdmin = false, siteAdmin = false, clubSetsLook = false, view = null, viewOnly = false, teamSlug = "", group: picked = "all", setGroup = () => {} }) {
  // Draft of the Team-details fields only (name, age group, division, staff,
  // WhatsApp, PIN). data.team also changes when a settings card writes
  // parentsSee/matchFormat/rules through its narrow route, so the draft only
  // resyncs the detail keys whose value actually changed — an unsaved edit in
  // the Team name box survives flipping a switch or tapping a format chip.
  const [t, setT] = useState(() => teamDetails(data.team));
  const prevTeamRef = useRef(data.team);
  useEffect(() => {
    const prev = prevTeamRef.current;
    prevTeamRef.current = data.team;
    if (prev === data.team) return;
    const was = teamDetails(prev), now = teamDetails(data.team);
    const changed = Object.keys({ ...was, ...now }).filter((k) => was[k] !== now[k]);
    if (!changed.length) return;
    setT((cur) => {
      const next = { ...cur };
      changed.forEach((k) => { if (k in now) next[k] = now[k]; else delete next[k]; });
      return next;
    });
  }, [data.team]);
  // Merge the draft over the live team so the narrow-route fields keep their
  // current values rather than whatever this screen last saw.
  const save = () => persist({ ...data, team: { ...data.team, ...t }, isSample: false });
  // One group shows at a time, chosen from the chips under the tabs ("All"
  // shows every group down the page, each under its heading). A group that is
  // not this person's (a coach's, for anyone else) falls back to the first.
  const groups = SETTINGS_GROUPS.filter((g) => isCoach || !g.coach);
  const showing = picked === "all" || groups.some((g) => g.id === picked) ? picked : groups[0].id;
  const on = (id) => showing === "all" || showing === id;
  const [help, setHelp] = useState(false);
  const group = (id) => {
    const g = showing === "all" && groups.find((x) => x.id === id);
    return g ? <h2 className="label set-h">{g.title}</h2> : null;
  };
  const chevron = <ChevronRight size={18} color="#9AA3A6" aria-hidden="true" style={{ flexShrink: 0 }} />;
  return (
    <>
      {isAdmin && (
        <nav className="wi-seg set-tabs" aria-label="Settings">
          <button type="button" className="on" aria-current="page">Team</button>
          <a href="/admin">Club</a>
        </nav>
      )}
      <div className="set-groups" role="group" aria-label="Team settings sections">
        {[...groups, { id: "all", title: "All" }].map((g) => (
          <button key={g.id} type="button" className={"chip" + (showing === g.id ? " act" : "")} aria-pressed={showing === g.id} onClick={() => setGroup(g.id)}>{g.title}</button>
        ))}
      </div>
      {!isCoach && <div className="banner"><Lock size={15} /><span>Only a coach can edit team details and manage data.</span></div>}

      {on("team") && <>
      {group("team")}
      <div className="card">
        <div className="label" style={{ marginBottom: 12 }}>Team details</div>
        <div className="field"><label>Team name</label><input className="inp" disabled={!isCoach} value={t.name} onChange={e => setT({ ...t, name: e.target.value })} /></div>
        <div className="row2">
          <div className="field"><label>Age group</label><input className="inp" disabled={!isCoach} value={t.ageGroup} onChange={e => setT({ ...t, ageGroup: e.target.value })} /></div>
          <div className="field"><label>Division</label><input className="inp" disabled={!isCoach} value={t.division} onChange={e => setT({ ...t, division: e.target.value })} /></div>
        </div>
      </div>

      <div className="card">
        <div className="label" style={{ marginBottom: 12 }}>Team staff</div>
        <StaffEditor t={t} setT={setT} isCoach={isCoach} />
      </div>

      <div className="card">
        {isCoach ? <>
          <div className="label" style={{ marginBottom: 12 }}>Sharing & access</div>
          <div className="field"><label>WhatsApp group invite link</label><input className="inp" value={t.whatsapp || ""} onChange={e => setT({ ...t, whatsapp: e.target.value })} placeholder="https://chat.whatsapp.com/…" /></div>
          <button className="btn" onClick={save}>Save team details</button>
        </> : <div className="note">Parent contact details for each player are kept in the Squad list, visible to coaches only.</div>}
      </div>

      {isCoach && <SeasonCard team={data.team} patchLocal={patchLocal} />}
      </>}

      {isCoach && on("team") && <>
        {!clubSetsLook && <ClubLogoCard team={data.team} patchLocal={patchLocal} sites={!!account} />}
        <KitCard team={data.team} patchLocal={patchLocal} clubSets={clubSetsLook} isAdmin={isAdmin} />
      </>}

      {isCoach && on("matchday") && <>
        {group("matchday")}
        <MatchFormatCards team={data.team} saves={formatSaves} />
        <LineupRulesCard team={data.team} patchLocal={patchLocal} queueFor={queueFor} />
        <CompetitionSquadsCard data={data} patchLocal={patchLocal} saves={squadSaves} />
        {enabledDuties(data.team).length > 0 && <DutyModesCard team={data.team} patchLocal={patchLocal} />}
      </>}

      {on("parents") && <>
        {group("parents")}
        {isCoach && <ParentsSeeCard team={data.team} patchLocal={patchLocal} queueFor={queueFor} />}
        <div className="card">
          <div className="label" style={{ marginBottom: 12 }}>Team knowledge (for Ask)</div>
          <KnowledgeEditor data={data} persist={persist} isCoach={isCoach} />
        </div>
      </>}

      {isCoach && on("data") && <>
        {group("data")}
        {/* Where the games come from: the team's own part of club admin's team
            form, saved through /api/teams (a coach's own team, its fixtures only).
            Not while viewing as someone: it would be the viewer's own access. */}
        {teamSlug && !viewOnly && (
          <div className="adm adm-embed">
            <AdminStyle />
            <TeamWizard scope={siteAdmin ? "super" : "coach"} only={teamSlug} onlySteps={["fixtures"]} heading="League and fixtures"
              footer={<LeaguePage embedded {...(view ? { view } : {})} />} />
          </div>
        )}
        {(!teamSlug || viewOnly) && (
          <a className="card set-link" href="/league">
            <span className="ico"><Trophy size={16} aria-hidden="true" /></span>
            <span className="txt"><b>League page</b><span>This team's draw and ladder</span></span>
            {chevron}
          </a>
        )}
        <div className="card">
          <div className="label" style={{ marginBottom: 8 }}>Import & data</div>
          <button className="btn ghost" style={{ marginBottom: 8 }} onClick={() => setModal({ type: "scheduleImport", payload: { mode: "training" } })}>Import training or games (CSV)</button>
          <button className="btn ghost" style={{ marginBottom: 8 }} onClick={() => setModal({ type: "import" })}>Paste fixtures from Squadi</button>
          <button className="btn danger" onClick={() => setModal({ type: "reset" })}>Clear everything & start fresh</button>
        </div>
      </>}

      {showing !== "all" && !help && <button type="button" className="ghostlink set-help" onClick={() => setHelp(true)}>How sharing, match videos and calendar sync work</button>}
      {(showing === "all" || help) && <>
      <div className="card">
        <div className="label" style={{ marginBottom: 8 }}>How sharing works</div>
        <div className="note">
          Everyone who opens this dashboard sees the same data, and it's saved automatically. Sign-in decides who can edit: coaches and staff with an email on the team, parents for their own child's replies, and players with their own login for theirs. Squadi stays your source of truth: after each game, a coach pops the score in.
        </div>
      </div>

      <div className="card">
        <div className="label" style={{ marginBottom: 8 }}>Match videos</div>
        <div className="note">
          Two easy options per fixture (edit it in Coach mode):<br /><br />
          <b>Veo link (simplest)</b> — in Veo, set the recording to <b>Public</b> and your Clubhouse to <b>Unlisted</b>, copy the share link, and paste it in. No download, no re-upload, no login for parents; it opens in Veo in a new tab. You don't need a special Veo user — public links need no account.<br /><br />
          <b>YouTube link</b> — download the match from Veo (Team plan), upload to YouTube as <b>Unlisted</b>, and paste the link. This one plays inside the dashboard and supports jump-to-half chapters. More setup, but tidier for special games.<br /><br />
          Either way it's children's footage, so keep it link-only (Unlisted) and check your club's consent policy.
        </div>
      </div>

      <div className="card">
        <div className="label" style={{ marginBottom: 8 }}>Sync with Gmail / Microsoft 365</div>
        <div className="note">
          For a calendar that stays in sync, open the <b>Calendar</b> tab and use <b>Add to your calendar</b>: Google, Apple and Outlook each subscribe to the team's live calendar, so a changed time or a new game follows on its own.
        </div>
      </div>
      </>}
    </>
  );
}


// The game's kit on its Edit sheet. With the team's kit set (Team settings),
// the two kits, the team's chosen unless this game was switched: picking the
// team's kit again puts the game back on it. With none set, "Not set" too, as
// before the team had one. Each kit is named with the team's colour for it.
const kitButton = (k) => `${k.side} (${k.colour})`; // "Home (red)"
function GameKitField({ team, f, setF }) {
  const kits = teamKits(team);
  const usual = sanitizeStrip(team?.strip);
  const usualKit = kits.find((k) => k.strip === usual);
  const shown = gameKit(team, f)?.strip || "";
  const pick = (strip) => setF({ ...f, strip: usual && strip === usual ? "" : strip });
  const switched = !!usual && shown !== usual;
  return (
    <div className="field"><label>Playing kit</label>
      <div className="seg" role="group" aria-label="Playing kit">
        {!usual && <button className={!shown ? "sel" : ""} aria-pressed={!shown} onClick={() => setF({ ...f, strip: "" })}>Not set</button>}
        {kits.map((k) => <button key={k.strip} className={shown === k.strip ? "sel" : ""} aria-pressed={shown === k.strip} onClick={() => pick(k.strip)}>{kitButton(k)}</button>)}
      </div>
      {usual && <div className="note" style={{ marginTop: 6 }}>{switched
        ? `Switched for this game. The team usually wears the ${usualKit.colour} ${usualKit.name}.`
        : "The team's kit, from Team settings. Switch it for a colour clash."}</div>}
    </div>
  );
}

// The kit this team wears (team.strip): home or away, and the colour of each
// (team.kit, from the palette in lib/clubDirectory.js; red and blue until one
// is chosen). Written through /api/team-settings like the cards below; a game
// can still be switched to the other kit on its Edit sheet.
function KitCard({ team, patchLocal, clubSets = false, isAdmin = false }) {
  const named = useContext(PageNamed);
  const cur = sanitizeStrip(team?.strip);
  const kits = teamKits(team);
  const [err, setErr] = useState("");
  // One field of the team saved: shown at once, and put back if the save fails.
  const save = async (patch) => {
    const prev = Object.fromEntries(Object.keys(patch).map((key) => [key, team[key]]));
    setErr("");
    teamPatch(patchLocal, patch);
    try {
      const res = await fetchJson("/api/team-settings", patch, { named });
      const answered = Object.fromEntries(Object.keys(patch).filter((key) => res?.team && key in res.team).map((key) => [key, res.team[key]]));
      if (Object.keys(answered).length) teamPatch(patchLocal, answered);
    } catch (e) {
      teamPatch(patchLocal, prev);
      setErr(saveErrorText(e));
    }
  };
  const pick = (strip) => { if (strip !== cur) save({ strip }); };
  // A kit's colour: only that kit's is sent (kitChanges), and the server puts
  // it over the team's as stored, so the other kit keeps a colour another
  // coach has given it since this page loaded. The answer is both as stored.
  // Each kit's taps are counted: while one is on its way, the coach's latest
  // colour stays on the screen, and once the last of them is answered (or
  // fails) the kit shows what the server last said it has. A kit with nothing
  // on its way takes its colour from any answer.
  const taps = useRef({});
  const setSide = (side, colour) => patchLocal((d) => {
    const kit = { ...sanitizeKit(d.team?.kit) };
    if (colour) kit[side] = colour; else delete kit[side];
    return { ...d, team: { ...d.team, kit } };
  });
  const paint = (side, key) => {
    const t = taps.current[side] || (taps.current[side] = { n: 0, out: 0, stored: "" });
    if (!t.out) t.stored = sanitizeKit(team?.kit)[side] || "";
    const me = ++t.n;
    t.out += 1;
    setErr("");
    setSide(side, key);
    (async () => {
      try {
        const res = await fetchJson("/api/team-settings", { kitChanges: { [side]: key } }, { named });
        const answered = res?.team && "kit" in res.team ? sanitizeKit(res.team.kit) : null;
        if (answered) {
          t.stored = answered[side] || "";
          if (me === t.n || t.out === 1) setSide(side, t.stored);
          for (const other of ["home", "away"]) {
            if (other === side || taps.current[other]?.out) continue;
            if (taps.current[other]) taps.current[other].stored = answered[other] || "";
            setSide(other, answered[other] || "");
          }
        } else t.stored = key; // saved, the answer saying no more
      } catch (e) {
        if (me === t.n || t.out === 1) setSide(side, t.stored);
        setErr(saveErrorText(e));
      } finally {
        t.out -= 1;
      }
    })();
  };
  const k = kits.find((x) => x.strip === cur);
  const same = kits[0].colour === kits[1].colour;
  return (
    <div className="card">
      <div className="label" style={{ marginBottom: 10 }}>Playing kit</div>
      <div className="seg" role="group" aria-label="Playing kit">
        {kits.map((x) => <button key={x.strip} className={cur === x.strip ? "sel" : ""} aria-pressed={cur === x.strip} onClick={() => pick(x.strip)}>{kitButton(x)}</button>)}
      </div>
      {err && <div className="note" style={{ color: "var(--red)", marginTop: 8 }}>{err}</div>}
      <div className="note" style={{ marginTop: 10 }}>{k
        ? `Games are in the ${k.colour} ${k.name} unless you switch one on its Edit sheet, for a colour clash.`
        : "Pick the kit this team wears. You can still switch any one game to the other kit on its Edit sheet."}</div>
      {clubSets && <div className="note" style={{ marginTop: 10 }}>The club sets the logo and the kit colours for all its teams.{isAdmin && <> <a className="ghostlink" href="/admin#club-look">Change them in Club</a></>}</div>}
      {!clubSets && kits.map((x) => {
        const side = x.side.toLowerCase();
        return (
          <div key={x.strip} style={{ marginTop: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: "var(--muted)", marginBottom: 6 }}>{x.side} kit colour: {x.colour}</div>
            <div className="kitsw" role="group" aria-label={`${x.side} kit colour`}>
              {KIT_COLOURS.map((c) => {
                const on = x.hex === c.hex;
                return <button key={c.key} type="button" className={"kitsw-b" + (on ? " on" : "")} aria-label={c.name} title={c.name} aria-pressed={on} style={{ background: c.hex }} onClick={() => { if (!on) paint(side, c.key); }} />;
              })}
            </div>
          </div>
        );
      })}
      {same && <div className="note" style={{ marginTop: 10 }}>The home and away kits are the same colour, so switching kits won't help with a colour clash.</div>}
    </div>
  );
}

// The team's own logo (LogoPicker): uploaded, or picked from the club's
// website, and sized to fill its circle. A draft until Save logo, which
// writes the logo, its size and the website it came from through
// /api/team-settings; Undo changes goes back to what is saved.
function ClubLogoCard({ team, patchLocal, sites }) {
  const named = useContext(PageNamed);
  const saved = { logo: team?.logo || "", fill: ourLogoFill(team), site: team?.logoSite || "" };
  const [draft, setDraft] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [said, setSaid] = useState("");
  const changed = draft.logo !== saved.logo || cleanFill(draft.fill) !== saved.fill || (draft.site || "") !== saved.site;
  const save = async () => {
    setErr(""); setSaid(""); setBusy(true);
    try {
      const res = await fetchJson("/api/team-settings", { logo: draft.logo, logoFill: cleanFill(draft.fill), logoSite: draft.site || "" }, { named });
      if (res?.team) teamPatch(patchLocal, res.team);
      setDraft({ logo: res?.team?.logo ?? draft.logo, fill: cleanFill(res?.team?.logoFill ?? draft.fill), site: res?.team?.logoSite ?? draft.site });
      setSaid(draft.logo ? "Saved. Everyone sees the new logo next time they open the team." : "Saved. The team shows the club's crest again.");
    } catch (e) {
      setErr(e?.status === 400 || e?.status === 403 ? e.message : SAVE_ERROR);
    }
    setBusy(false);
  };
  return (
    <div className="card">
      <div className="label" style={{ marginBottom: 12 }}>Club logo</div>
      <LogoPicker value={draft} onChange={(v) => { setDraft(v); setSaid(""); setErr(""); }} ui="dash" name={team?.name} sites={sites} disabled={busy} named={named} fallback={clubCrestOrOurs(team)} />
      {err && <div className="note" role="alert" style={{ color: "var(--red)", marginTop: 8 }}>{err}</div>}
      {said && <div className="note" role="status" style={{ marginTop: 8 }}>{said}</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
        <button className="btn" disabled={!changed || busy} onClick={save}>{busy ? "Saving…" : "Save logo"}</button>
        {changed && !busy && <button className="chip" onClick={() => { setDraft(saved); setErr(""); }}>Undo changes</button>}
      </div>
    </div>
  );
}

/* ---------------- COACH SETTINGS CARDS ----------------
   Each card writes one team.* field through /api/team-settings and patches
   local state with what the server echoes back. */
const teamPatch = (patchLocal, patch) => patchLocal((d) => ({ ...d, team: { ...d.team, ...patch } }));
// Two lists of lineup rules in the same order, each switched the same way.
const sameRules = (a, b) => {
  const x = teamRules({ rules: a }), y = teamRules({ rules: b });
  return x.length === y.length && x.every((r, i) => r?.id === y[i]?.id && !r?.off === !y[i]?.off);
};

// "1 Feb – 30 Nov 2027" / "1 Oct 2026 – 31 Mar 2027" for the Season card.
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function seasonRange({ startISO, endISO }) {
  const dm = (iso) => `${+iso.slice(8, 10)} ${MONTHS_SHORT[+iso.slice(5, 7) - 1]}`;
  const y1 = startISO.slice(0, 4), y2 = endISO.slice(0, 4);
  return y1 === y2 ? `${dm(startISO)} – ${dm(endISO)} ${y2}` : `${dm(startISO)} ${y1} – ${dm(endISO)} ${y2}`;
}

// The dates a list of sessions and games covers: one [from, to] per item (a
// weekly session runs from its start to its finish) and the earliest and latest.
function scheduleSpan(items) {
  const spans = items.map((x) => (x.recur === "weekly" ? [x.startISO, x.untilISO || x.startISO] : [x.dateISO, x.dateISO]));
  return {
    spans,
    first: spans.reduce((m, [a]) => (!m || a < m ? a : m), ""),
    last: spans.reduce((m, [, b]) => (!m || b > m ? b : m), "")
  };
}

// Season window: two dates saved together through the narrow route once both
// are set (or both cleared); a half-filled pair waits. Optimistic, reverted on
// failure. Blank follows the current calendar year.
function SeasonCard({ team, patchLocal }) {
  const named = useContext(PageNamed);
  const stored = sanitizeSeason(team.season);
  const [draft, setDraft] = useState({ startISO: stored?.startISO || "", endISO: stored?.endISO || "" });
  const [err, setErr] = useState("");
  const storedKey = `${stored?.startISO || ""}|${stored?.endISO || ""}`;
  useEffect(() => { setDraft({ startISO: stored?.startISO || "", endISO: stored?.endISO || "" }); }, [storedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const effective = teamSeason(team);

  const change = async (patch) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    setErr("");
    const both = next.startISO && next.endISO, neither = !next.startISO && !next.endISO;
    if (!both && !neither) return; // wait for the other date
    const season = both ? sanitizeSeason(next) : null;
    if (both && !season) { setErr("Season finishes must be on or after it starts, and no more than 18 months later."); return; }
    if ((season?.startISO || "") === (stored?.startISO || "") && (season?.endISO || "") === (stored?.endISO || "")) return;
    const prev = team.season;
    teamPatch(patchLocal, { season });
    try {
      const res = await fetchJson("/api/team-settings", { season }, { named });
      if (res?.team && "season" in res.team) teamPatch(patchLocal, { season: res.team.season });
    } catch (e) {
      teamPatch(patchLocal, { season: prev });
      setErr(saveErrorText(e));
    }
  };
  return (
    <div className="card">
      <div className="label" style={{ marginBottom: 12 }}>Season</div>
      <div className="row2">
        <div className="field"><label>Season starts</label><input className="inp" type="date" aria-label="Season starts" value={draft.startISO} onChange={(e) => change({ startISO: e.target.value })} /></div>
        <div className="field"><label>Season finishes</label><input className="inp" type="date" aria-label="Season finishes" value={draft.endISO} onChange={(e) => change({ endISO: e.target.value })} /></div>
      </div>
      <div className="note">{stored ? seasonRange(effective) : `Following the calendar year: ${seasonRange(effective)}`}</div>
      {err && <div className="note" style={{ color: "var(--red)", marginTop: 8 }}>{err}</div>}
      <div className="note" style={{ marginTop: 8 }}>Weekly training and the calendar only run inside this window. Leave blank to follow the current calendar year.</div>
    </div>
  );
}

// Competition squads: who is going to each of the team's other competitions
// (a winter tournament often takes part of the squad). Only those players are
// asked to reply and counted for its games; the season is always everyone.
// The competitions come from /api/competition-squad (the club's set-up knows
// them before a game is drawn); the picks themselves are
// data.competitionSquads, patched locally as they change. A switch saves
// through the narrow route, optimistic and reverted on failure, like the cards
// above. A team with no other competition has no card.
//
// A write carries the switches flipped, not the whole squad: the server puts
// them over the squad as stored (applySquadChanges in lib/competitions.js),
// so a player another coach has put in or taken out since this page was
// opened stays as they left them. One write per competition is in flight at
// a time: switches flipped meanwhile wait and go together next, in the order
// they were flipped. If a write fails, the list goes back to what is stored,
// anything waiting is dropped with it, and the reason is said under that
// competition. A write with no answer in the time a save is given
// (SAVE_TIMEOUT_MS in lib/saveQueue.js) is waited for, never given up on: the
// server may still be making it, and a write sent beside it could land first
// and then be undone by it. Until it is answered the card says it is still
// waiting, on a line of its own beside anything else it says, and switches
// flipped meanwhile wait with it. The writes and what was said about them are
// the page's (`saves`), not the card's: Team settings left and opened again
// while a write is out joins it rather than sending a second beside it, and
// the card on screen says how it went.
//
// A team with no players has nobody to pick: the card says to add them first
// rather than offer a switch that can only stay on.
//
// What is stored is not always what the card showed, and it shows what is
// stored. Another coach's changes since this page was opened show without a
// word, as on the other cards; the rest is said (squadSaveNote in
// lib/dashboardData.js): a squad with nobody left in it is everyone again; a
// squad put back to everyone elsewhere is said to have been; and a player who
// has since left the team is left out, by name. That last comes from a page
// that is out of date, so it offers Reload, as does a save the server refuses
// because every player it puts in has left the team (or the team's players
// were cleared and added again), which is not saved at all. The line sits
// under the row that was tapped, where the coach is looking, however long the
// list is; a tap on Everyone, or one that puts the rows away, has it under the
// Everyone row. The line saying a write is still waited for follows the last
// row tapped the same way.
function CompetitionSquadsCard({ data, patchLocal, saves }) {
  const named = useContext(PageNamed);
  const [comps, setComps] = useState(null); // [{ id, name }] once loaded
  // competition id -> { text, error, reload, at } about its last save; at: the player whose row was tapped
  const [said, setSaid] = useState(() => saves.said);
  useEffect(() => { saves.show = setSaid; return () => { if (saves.show === setSaid) saves.show = null; }; }, [saves]);
  // competition id -> { busy, slow, changes, want, stored, at }; slow: the write that is out has had its time with no answer
  const writes = saves.writes;
  useEffect(() => {
    let cancelled = false;
    apiFetch("/api/competition-squad", { cache: "no-store" }, named)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!cancelled) setComps(Array.isArray(j?.competitions) ? j.competitions.map(({ id, name }) => ({ id, name })) : []); })
      .catch(() => { if (!cancelled) setComps([]); });
    return () => { cancelled = true; };
  }, []);
  if (!comps || comps.length === 0) return null;

  const players = [...(data.players || [])].sort((a, b) => (a.number || 0) - (b.number || 0) || String(a.name).localeCompare(String(b.name)));
  // A competition with a write on its way shows the coach's switches in it,
  // also on a hub opened again since, whose document was read without them.
  const squadIn = (comp) => {
    const w = writes[comp];
    if (!w?.busy) return competitionSquad(data, comp);
    const squads = { ...(data.competitionSquads || {}) };
    if (w.want === null) delete squads[comp]; else squads[comp] = w.want;
    return competitionSquad({ ...data, competitionSquads: squads }, comp);
  };
  const setSquad = (comp, ids) => patchLocal((d) => {
    const next = { ...(d.competitionSquads || {}) };
    if (ids === null) delete next[comp]; else next[comp] = ids;
    return { ...d, competitionSquads: next };
  });
  const say = (comp, note) => {
    const next = { ...saves.said };
    if (note) next[comp] = note; else delete next[comp];
    saves.said = next;
    saves.show?.(next);
  };
  // The card on screen drawn again, for a write's waiting line.
  const redraw = () => saves.show?.({ ...saves.said });
  // The players an answer is explained with: the page's as they are now (a
  // card drawn since this one, on a page that has had players added, may have
  // sent the switches answered), and this card's own for the names of any who
  // have gone since.
  const known = () => {
    const now = saves.players();
    return [...now, ...players.filter((p) => !now.some((n) => n && n.id === p.id))];
  };
  const send = async (comp) => {
    const w = writes[comp];
    w.busy = true;
    while (w.changes.length) {
      const changes = w.changes;
      const asked = w.want; // what the card shows with these switches flipped
      w.changes = [];
      // Slow to answer: said, and waited for (never given up on, which would
      // send the next switches beside a write the server may still make).
      const slow = setTimeout(() => { w.slow = true; redraw(); }, SAVE_TIMEOUT_MS);
      try {
        const res = await fetchJson("/api/competition-squad", { comp, changes }, { named });
        w.stored = res && "playerIds" in res ? res.playerIds : asked;
        // With newer switches waiting, their own answer is the one to show
        // and to explain.
        if (!w.changes.length) {
          w.want = w.stored;
          setSquad(comp, w.stored);
          const note = squadSaveNote(asked, w.stored, known(), { onTeam: res?.onTeam, emptied: !!res?.emptied });
          say(comp, note && { ...note, at: w.at });
        }
      } catch (e) {
        w.changes = [];
        w.want = w.stored;
        setSquad(comp, w.stored);
        // The route's two 409s (the players switched in have all left the
        // team; no team is chosen any more) each carry a sentence for the
        // coach, and Reload puts both right.
        const stale = e?.status === 409 && !!e.said;
        say(comp, { text: stale ? e.message : saveErrorText(e), error: true, reload: stale, at: w.at });
      } finally {
        // Answered or failed: the card is no longer waiting on it. While
        // switches flipped meanwhile still go, it says it is waiting until the
        // last of them is answered: the coach's latest switch isn't saved yet.
        clearTimeout(slow);
        if (w.slow && !w.changes.length) { w.slow = false; redraw(); }
      }
    }
    w.busy = false;
  };
  // change: the switch flipped, as the route takes it ({ everyone } or { player, in }).
  // shows: the squad's ids with it flipped, or null for everyone. at: the player whose switch was tapped (none for Everyone).
  const save = (comp, change, shows, at = null) => {
    const w = writes[comp] || (writes[comp] = { busy: false, slow: false, changes: [], want: null, stored: null, at: null });
    if (!w.busy) w.stored = squadIn(comp);
    w.changes.push(change);
    w.want = shows;
    w.at = at;
    // Nobody picked is everyone: said at the tap, not a round trip later. A
    // write still waited for stays said on its own line, under the row tapped
    // now (w.at).
    const nobody = Array.isArray(shows) && !shows.length;
    say(comp, nobody ? { text: SQUAD_NEEDS_SOMEONE, error: false, reload: false, at: null } : null);
    setSquad(comp, shows);
    if (!w.busy) send(comp);
  };
  return (
    <div className="card">
      <div className="label" style={{ marginBottom: 4 }}>Competition squads</div>
      <div className="note">Who is going to each competition. Only those players are asked to reply and counted for its games. The season is always everyone.</div>
      {players.length === 0 && (
        <div className="note sq-none" style={{ marginTop: 8, color: "var(--ink)" }}>
          No players on the team yet, so there's nobody to pick. Add them under Squad, then choose who's going to each competition here.
        </div>
      )}
      {players.length > 0 && comps.map((c) => {
        const picked = squadIn(c.id);
        const toggle = (p) => {
          const on = !picked.includes(p.id);
          save(c.id, { player: p.id, in: on }, players.filter((x) => (x.id === p.id ? on : picked.includes(x.id))).map((x) => x.id), p.id);
        };
        const note = said[c.id];
        const w = writes[c.id];
        // The row a line sits under: the player's it is about, while the rows
        // are shown, else Everyone's (null). undefined: no line.
        const rowFor = (at) => (picked && players.some((p) => p.id === at) ? at : null);
        const noteAt = note ? rowFor(note.at) : undefined;
        const waitAt = w && w.busy && w.slow ? rowFor(w.at) : undefined;
        const lines = (at) => (noteAt === at || waitAt === at) && (
          <div className="sq-said">
            {noteAt === at && <div className="note" role={note.error ? "alert" : "status"} style={{ color: note.error ? "var(--red)" : "var(--ink)" }}>{note.text}</div>}
            {noteAt === at && note.reload && <a className="chip lnk" href="/">Reload</a>}
            {waitAt === at && <div className="note" role="status" style={{ color: "var(--ink)" }}>{SQUAD_STILL_SAVING}</div>}
          </div>
        );
        return (
          <div key={c.id} className="sq-comp">
            <div className="sq-head">
              <span className="sq-name">{c.name}</span>
              <span className="sq-meta">{picked ? `${picked.length} of ${players.length} players` : "Everyone"}</span>
            </div>
            <div className="swrow">
              <span style={{ flex: 1, fontSize: 13.5 }}>Everyone</span>
              <Switch on={!picked} label={`Everyone is in the ${c.name} squad`} onClick={() => save(c.id, { everyone: !!picked }, picked ? null : players.map((p) => p.id))} />
            </div>
            {picked && <div className="note">Switch off anyone who isn't going.</div>}
            {lines(null)}
            {picked && players.map((p) => (
              <React.Fragment key={p.id}>
                <div className="swrow">
                  <span style={{ flex: 1, fontSize: 13.5 }}>{p.number ? `${p.number}. ` : ""}{playerFullName(p)}</span>
                  <Switch on={picked.includes(p.id)} label={`${playerFullName(p)} is in the ${c.name} squad`} onClick={() => toggle(p)} />
                </div>
                {lines(p.id)}
              </React.Fragment>
            ))}
          </div>
        );
      })}
    </div>
  );
}

// What parents see: switches in three groups. A switch shows its new place at
// once; the whole set is saved, one save out at a time, and a switch flipped
// meanwhile waits and goes next with the rest (lib/saveQueue.js), so an
// answer never puts back a switch flipped since. Only the last answer is
// shown; a failure puts back what the server last kept and says so.
function ParentsSeeCard({ team, patchLocal, queueFor }) {
  const cur = teamParentsSee(team);
  // A tap sends the switch it flipped, alone: the server keeps the others as
  // stored, so one another coach has flipped since this page loaded stays as
  // they left it. Taps made while a save is out go together in the next.
  const q = queueFor("parentsSee", (next, signal, named) => fetchJson("/api/team-settings", { parentsSee: next }, { signal, named }),
    { merge: (older, newer) => ({ ...older, ...newer }) });
  // The words of a failure live on the queue, so the card on screen says them
  // even if it is not the one the switch was flipped on.
  const [err, setErr] = useState(() => q.error || "");
  useEffect(() => { q.show = setErr; return () => { if (q.show === setErr) q.show = null; }; }, [q]);
  const toggle = async (key) => {
    const next = { ...cur, [key]: !cur[key] };
    q.error = null; setErr("");
    if (!q.pending()) q.kept = team.parentsSee; // nothing out: what is shown is what is stored
    teamPatch(patchLocal, { parentsSee: next });
    const r = await q.save({ [key]: next[key] });
    // The answer is every switch as stored.
    if (r.ok) q.kept = r.answer?.team?.parentsSee || { ...teamParentsSee({ parentsSee: q.kept }), ...r.value };
    if (r.newer) return;
    teamPatch(patchLocal, { parentsSee: q.kept });
    if (!r.ok) { q.error = saveErrorText(r.error); q.show?.(q.error); }
  };
  return (
    <div className="card">
      <div className="label" style={{ marginBottom: 4 }}>Parents can see</div>
      {parentsSeeGroups(team.features).map((g) => (
        <div key={g.title} style={{ marginTop: 10 }}>
          <div className="note" style={{ fontWeight: 700, color: "var(--ink)" }}>{g.title}</div>
          {g.keys.map((k) => (
            <div className="swrow" key={k}>
              <span style={{ flex: 1, fontSize: 13.5 }}>{PARENTS_SEE_LABELS[k]}</span>
              <Switch on={cur[k]} label={PARENTS_SEE_LABELS[k]} onClick={() => toggle(k)} />
            </div>
          ))}
        </div>
      ))}
      {err && <div className="note" style={{ color: "var(--red)", marginTop: 8 }}>{err}</div>}
      <div className="note" style={{ marginTop: 12 }}>Ratings, each player's position, lineup rules, your notes and the match record stay coach-only whatever you choose here. Goals and assists show as they do today.</div>
    </div>
  );
}

// A whole-minutes field for the match format. Once the coach types, the text
// is theirs until they leave the box (typing "5" on the way to "50" sends
// nothing), so an answer landing meanwhile never rewrites it under the cursor;
// until then the box shows the value as it stands, an answer's included. On
// blur or Enter the typed value is clamped to the same bounds the server
// applies and sent, unless it changes nothing: the card stands at it by then,
// or it is the number the box showed when the typing began and that number
// is not the coach's own still being saved (own()). An answer may have put
// another coach's number on the card meanwhile: typing back to the one the
// box began with (a slip typed and deleted) leaves theirs, as for any field
// this page hasn't changed, and the box shows it once left. So it does when
// the number the box began with was the coach's own and an answer has kept
// it since. A number of the coach's own, typed again after its save failed,
// goes again. Leaving the box without typing sends nothing, and so does
// clearing it, which keeps the value as it is.
function FormatNumber({ value, min, max, onCommit, own }) {
  const [draft, setDraft] = useState(null); // the text typed, else null
  // Set at the first keystroke since coming into the box: the number the box
  // showed then, and, if it was the coach's own still being saved, a check of
  // whether it still is (own()).
  const began = useRef(null);
  const commit = (e) => {
    const b = began.current;
    began.current = null;
    setDraft(null);
    if (!b) return; // nothing typed
    const raw = e.target.value.trim();
    if (raw === "") return;
    const n = Math.round(Number(raw));
    if (!Number.isFinite(n)) return;
    const clamped = Math.min(max, Math.max(min, n));
    if (clamped === value || (clamped === b.over && !b.own?.())) return;
    onCommit(clamped);
  };
  return (
    <input className="inp" type="number" min={min} max={max} step={1}
      value={draft ?? value}
      onChange={(e) => { if (!began.current) began.current = { over: value, own: own?.() || null }; setDraft(e.target.value); }}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === "Enter") e.target.blur(); }} />
  );
}

// Team default match format and home shape. Edits autosave 500ms after the
// last change; the echoed (sanitised) format is what lands in local state.
//
// The saves are queued by the page (formatSaveQueue), not the card: Team
// settings can be left and opened again with a save still out, and the card
// drawn then starts from the newest choice, joins the same queue and hears
// its answers. One save is out at a time, carrying only the fields changed:
// the server keeps the others as stored, so a field another coach has changed
// since this page loaded stays as they left it. A change made while one is out
// is the coach's newest word: it stays on the screen whatever that save's
// answer says, and goes next, with the fields of a save that failed under it
// (all but a shape that a size or keeper change made since has no room for:
// fieldsThen). The answer is the whole format as stored. An answer, or
// a failure, is shown only when nothing newer is waiting, so a choice never
// springs back under the coach's thumb and "Saved" is never said over a change
// still to be sent. A failure puts back the last format the server kept.
// Leaving Team settings inside the half second after a change sends it at once.
// A last word that comes while Team settings is closed and isn't "Saved" (a
// failure, or a shape not kept) is said by the card drawn next.
// A hub opened again joins its tab's saves (lib/tabSaves.js), but what those
// remember about a visit with nothing still out is that visit's, older than
// the document this hub has just read: the last value kept, and what was said
// about the last save. Those go, as for a hub opened for the first time.
function idleAsNew(set) {
  for (const q of set.queues.values()) if (!q.pending()) q.kept = undefined;
  const f = set.formatSaves;
  if (!f.busy && !f.pending && !f.timer) { f.kept = null; f.said = ""; f.shape = ""; }
  const sq = set.squadSaves;
  const said = { ...sq.said };
  for (const comp of Object.keys(said)) if (!sq.writes[comp]?.busy) delete said[comp];
  sq.said = said;
}

function formatSaveQueue(patchLocal, named) {
  const q = {
    busy: false,   // a save is out
    out: null,     // the fields of the save that is out
    pending: null, // the newest format not yet sent
    fields: null,  // the fields changed in it, which are what is sent
    newest: null,  // the newest format chosen and not yet settled, for a card drawn while it is out
    kept: null,    // the last format the server kept
    timer: null,   // set only inside the half second after a change
    card: null,    // the card on screen: { saved(format), failed(kept, message), show(format) }
    shape: "",     // a shape picked that the team's size had no room for, until the last word says so
    said: "",      // what a last word with no card on screen had to say, for the card drawn next
    chosen: {},    // per field: how many times the coach has chosen it, so the newest choice's number
    keptTo: {}     // per field: the number of the newest choice of it an answer has kept
  };
  // The last word, to the card on screen, else kept for the card drawn next.
  const lastWord = (mf, words) => {
    if (!q.card) q.said = words;
    else if (words) q.card.failed(mf, words);
    else q.card.saved(mf);
  };
  q.flush = async () => {
    if (q.busy) return; // the save that is out sends what is waiting once it has been answered
    q.busy = true;
    // A change still inside its half second is left for its own timer.
    while (q.pending && !q.timer) {
      const next = q.pending, fields = q.fields || next;
      q.pending = null; q.fields = null;
      q.out = fields;
      // What is sent is the newest choice of each field it carries.
      const choices = Object.keys(fields).map((key) => [key, q.chosen[key] || 0]);
      try {
        // Only the fields changed: the server keeps the rest as stored, so a
        // field another coach has changed since this page loaded stays as
        // they left it. The answer is the whole format as stored.
        const res = await fetchJson("/api/team-settings", { matchFormat: fields }, { named });
        q.out = null;
        for (const [key, n] of choices) q.keptTo[key] = Math.max(q.keptTo[key] || 0, n);
        const mf = res?.team?.matchFormat || next;
        q.kept = mf;
        teamPatch(patchLocal, { matchFormat: mf });
        // A shape picked for a size the team no longer plays (another coach
        // has changed it) isn't kept: the team's own stays, and the card says
        // so rather than "Saved". The size the coach has moved to since
        // (where their size and keeper taps ended), if it has no room for
        // that shape, puts it away, and the word with it. One with room
        // leaves the word: the shape still wasn't saved, and the coach may
        // want it. Unless the team has it all the same: a size saved without
        // a shape gets the first that fits where its own doesn't, which may
        // be that one, and then it is "Saved".
        if ("formation" in fields) q.shape = mf.formation === fields.formation ? "" : fields.formation;
        else if (("playersOnField" in fields || "hasGK" in fields) && q.shape && !fits(q.shape, outfieldOf(mf))) q.shape = "";
        if (!q.pending) {
          q.newest = null;
          const shape = q.shape;
          q.shape = "";
          lastWord(mf, shape && shape !== mf.formation ? shapeNote(shape, mf) : "");
        } else {
          // A change is waiting: it is shown over the format as stored, so the
          // card shows what another coach has changed and the next choice is
          // made on that.
          q.pending = formatOver(mf, q.fields || {});
          q.newest = q.pending;
          q.card?.show(q.pending);
        }
      } catch (e) {
        q.out = null;
        // Not kept, with a newer change waiting: the fields it carried go with that one.
        if (q.pending) q.fields = fieldsThen(fields, q.fields || {}, q.pending);
        else { q.newest = null; q.shape = ""; lastWord(q.kept, saveErrorText(e)); }
      }
    }
    q.busy = false;
  };
  q.change = (next, fields) => {
    for (const key of Object.keys(fields || next)) q.chosen[key] = (q.chosen[key] || 0) + 1;
    q.newest = next;
    q.pending = next;
    q.fields = fieldsThen(q.fields || {}, fields || next, next);
    q.said = "";
    clearTimeout(q.timer);
    q.timer = setTimeout(() => { q.timer = null; q.flush(); }, 500);
  };
  // Whether a field's number on the card is the coach's own still being
  // saved: in the save that is out, or in the change waiting to go. If it is,
  // what is returned tells later whether it still is: until an answer keeps
  // that choice. A failure leaves it the coach's own, carried with a change
  // waiting or not (typed again, it goes again).
  q.own = (key) => {
    if (![q.out, q.pending && (q.fields || q.pending)].some((f) => !!f && key in f)) return null;
    const n = q.chosen[key] || 0;
    return () => (q.keptTo[key] || 0) < n;
  };
  // The card is going: a change still inside its half second is sent now.
  q.leave = (card) => {
    if (q.card === card) q.card = null;
    if (q.timer) { clearTimeout(q.timer); q.timer = null; q.flush(); }
  };
  return q;
}
const PERIOD_LABELS = { 1: "Straight through", 2: "2 halves", 3: "3 thirds", 4: "4 quarters" };
// Team-size chips for the default match format: [players on the pitch, keeper by
// default]. 4v4 is U6-U7 (no keeper); 5v5 is the small-sided variant
// some hubs and carnivals run (keeper on by default, switch it off below);
// 6v6 with a keeper is the men's over-35s format; 7v7 U8-U9; 9v9 U10-U12;
// 11v11 for U13 and up. The keeper switch and the planner's per-game
// override can still set any size from 3 to 11.
const TEAM_SIZES = [[4, false], [5, true], [6, true], [7, true], [9, true], [11, true]];
const fits = (formation, outfield) => parseFormation(formation).reduce((s, n) => s + n, 0) === outfield;
// "9v9", or "9v9 with no keeper".
const formatSize = (mf) => `${mf.playersOnField}v${mf.playersOnField}${mf.hasGK ? "" : " with no keeper"}`;
const outfieldOf = (mf) => (Number(mf.playersOnField) || 0) - (mf.hasGK ? 1 : 0);
// Why a shape picked isn't the team's, said of the format as the last answer
// has it: that size has no room for it, or (the size changed again since the
// shape went) it had none when the shape was saved.
const shapeNote = (shape, mf) => (fits(shape, outfieldOf(mf))
  ? "That shape wasn't saved: the team's size changed at the same time. Pick one below."
  : `That shape doesn't fit ${formatSize(mf)}, which is what the team now plays. Pick one below.`);
// The fields to send: `newer` over `older`. A shape in `older` followed by a
// size or keeper change in `newer` with no room for it (in `shown`, the format
// the card shows with both made) isn't sent: the card shows the shape the
// team gets for the new size, which the server gives it without one. A shape
// the new size has room for still goes, even where the card shows another
// (an answer put it off the card while it waited, the team being another size
// then): it is the coach's choice, and the answer shows it kept.
function fieldsThen(older, newer, shown) {
  const all = { ...older, ...newer };
  if ("formation" in older && !("formation" in newer) && ("playersOnField" in newer || "hasGK" in newer) && !fits(older.formation, outfieldOf(shown))) delete all.formation;
  return all;
}
// The fields still to be sent, over a format as stored, with its shape as the
// server will make it (app/api/team-settings): one sent that doesn't fit the
// size gives way to the team's own where that fits, else to the first that does.
function formatOver(mf, fields) {
  const f = { ...mf, ...fields };
  const of = (Number(f.playersOnField) || 0) - (f.hasGK ? 1 : 0);
  if (!fits(f.formation, of)) f.formation = fits(mf.formation, of) ? mf.formation : fallbackFormation(of);
  return f;
}
function MatchFormatCards({ team, saves: q }) {
  const stored = team.matchFormat || defaultFormatForAgeGroup(team.ageGroup);
  // Drawn with a save still out (Team settings left and opened again): the newest choice.
  const [fmt, setFmt] = useState(() => q.newest || stored);
  const [saved, setSaved] = useState(false);
  // What a last word said while Team settings was closed, said here.
  const [err, setErr] = useState(() => q.said || "");
  const storedRef = useRef(stored); storedRef.current = stored;
  const savedTimer = useRef(null);
  // This card hears the queue's answers while it is on screen.
  useEffect(() => {
    const card = {
      saved: (mf) => {
        setFmt(mf);
        setSaved(true);
        clearTimeout(savedTimer.current);
        savedTimer.current = setTimeout(() => setSaved(false), 1800);
      },
      failed: (kept, message) => { setFmt(kept || storedRef.current); setErr(message); },
      show: (format) => setFmt(format)
    };
    q.card = card;
    if (q.said) { setErr(q.said); q.said = ""; }
    return () => { clearTimeout(savedTimer.current); q.leave(card); };
  }, [q]);

  // `sent`: the fields the change is saved as, when not all of `patch`.
  const change = (patch, sent = patch) => {
    const next = { ...fmt, ...patch };
    setFmt(next); setErr(""); setSaved(false);
    q.change(next, sent);
  };
  const outfield = (Number(fmt.playersOnField) || 0) - (fmt.hasGK ? 1 : 0);
  // A size or the keeper is saved without a shape: the team keeps its own
  // where it fits (another coach may have picked one for that size since this
  // page loaded), and gets the first that fits where it doesn't. Shown with
  // that one meanwhile, where the one shown doesn't fit.
  const setSize = (n, gk) => {
    if (n === fmt.playersOnField && gk === !!fmt.hasGK) return;
    const of = n - (gk ? 1 : 0);
    change({ playersOnField: n, hasGK: gk, ...(fits(fmt.formation, of) ? {} : { formation: fallbackFormation(of) }) }, { playersOnField: n, hasGK: gk });
  };
  const setGK = (gk) => {
    const of = (Number(fmt.playersOnField) || 0) - (gk ? 1 : 0);
    change({ hasGK: gk, ...(fits(fmt.formation, of) ? {} : { formation: fallbackFormation(of) }) }, { hasGK: gk });
  };
  const presets = FORMATION_PRESETS[outfield] || [fallbackFormation(outfield)];
  const shapes = presets.includes(fmt.formation) ? presets : [fmt.formation, ...presets];

  return (<>
    <div className="card">
      <div className="label" style={{ marginBottom: 10 }}>Match format</div>
      <div className="chips">
        {TEAM_SIZES.map(([n, gk]) => (
          <button key={n} type="button" className={"chip" + (fmt.playersOnField === n ? " act" : "")} onClick={() => setSize(n, gk)}>{n}v{n}</button>
        ))}
      </div>
      <div className="field"><label>Game length (minutes)</label>
        <FormatNumber min={10} max={120} value={fmt.gameLength} own={() => q.own("gameLength")} onCommit={(v) => change({ gameLength: v })} /></div>
      <div className="field"><label>Halves</label>
        <div className="seg">{[1, 2, 3, 4].map((n) => (
          <button key={n} type="button" className={fmt.periods === n ? "sel" : ""} onClick={() => change({ periods: n })}>{PERIOD_LABELS[n]}</button>
        ))}</div>
      </div>
      <div className="field"><label>Sub interval (minutes)</label>
        <FormatNumber min={2} max={45} value={fmt.subInterval} own={() => q.own("subInterval")} onCommit={(v) => change({ subInterval: v })} /></div>
      <div className="swrow" style={{ borderBottom: "none", paddingTop: 0 }}>
        <span style={{ flex: 1, fontSize: 13.5, fontWeight: 700 }}>Keeper</span>
        <Switch on={!!fmt.hasGK} label="Keeper" onClick={() => setGK(!fmt.hasGK)} />
      </div>
      <div className="note">This is the team default. A single fixture can override it.</div>
      {saved && <div className="note" style={{ color: "var(--win)", fontWeight: 700, marginTop: 6 }}>Saved</div>}
      {err && <div className="note" style={{ color: "var(--red)", marginTop: 6 }}>{err}</div>}
    </div>

    <div className="card">
      <div className="label" style={{ marginBottom: 10 }}>Home shape</div>
      <div className="chips">
        {shapes.map((s) => {
          const call = s === fmt.formation ? null : shapeCall(fmt.formation, s);
          return (
            <button key={s} type="button" className={"chip" + (s === fmt.formation ? " act" : "")} onClick={() => change({ formation: s })}>
              {s}{call ? " · " + call : ""}
            </button>
          );
        })}
      </div>
      <div className="note">The shape you start in. Where a chip shows a call, that's the word to shout to move into it mid-game.</div>
    </div>
  </>);
}

// The team's rules as stored, read again (null when it has none of its own),
// or undefined when they can't be read, or haven't come in the time a save is
// given (giveUpAfter): a read on a line that has stalled is given up on.
async function readRules(named) {
  try {
    return await giveUpAfter(async (signal) => {
      const res = await apiFetch("/api/data", { cache: "no-store", signal }, named);
      const doc = res.ok ? await res.json() : null;
      return doc?.team && typeof doc.team === "object" ? doc.team.rules ?? null : undefined;
    });
  } catch { return undefined; }
}

// Lineup rules the planner's auto-fill honours, in priority order. Built-ins
// can be switched off but not deleted; custom rules can be dragged to re-rank.
// Rule 1 reads in the team's halves, thirds or quarters (ruleLabel).
function LineupRulesCard({ team, patchLocal, queueFor }) {
  const rules = teamRules(team);
  const fmt = team.matchFormat || defaultFormatForAgeGroup(team.ageGroup);
  const named = useContext(PageNamed);
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const [dragId, setDragId] = useState(null);
  // Each tap sends the change it made, alone (lib/teamSetup.js
  // applyRuleChanges): the server makes it to the rules as stored, so a rule
  // another coach has added, removed, switched or moved since this page loaded
  // stays as they left it. Changes made while a save is out go together in the
  // next, in order; the answer is the rules as stored, whole. A save that
  // fails is not sent again: it may have been kept although no answer came,
  // and made again later it could undo what another coach has done since.
  const q = queueFor("rules", (changes, signal, named) => fetchJson("/api/team-settings", { ruleChanges: changes }, { signal, named }),
    { merge: (older, newer) => [...older, ...newer], fold: (failed, waiting) => waiting });
  // The words of a failure live on the queue, so the card on screen says them
  // even if it is not the one the change was made on.
  const [err, setErr] = useState(() => q.error || "");
  useEffect(() => { q.show = setErr; return () => { if (q.show === setErr) q.show = null; }; }, [q]);

  // From the first change made with nothing out to the answer that is the
  // last word, the queue keeps: kept, the rules as last stored; shown, the
  // rules as the coach last left them; missed, how many changes went in saves
  // that failed; unsure, whether one of those may have been kept all the same
  // (no answer came, or the server erred); left, the rules added that there
  // was no room for. Out means a save, or the rules being read again after
  // the change before this one (readFor holds that change's number, made); a
  // read that a later change's answer has overtaken is not.
  const commit = async (next, change) => {
    q.error = null; setErr("");
    const reading = !!q.readFor && q.readFor === q.made;
    if (!q.pending() && !reading) { q.kept = team.rules; q.missed = 0; q.unsure = false; q.left = []; }
    q.made = (q.made || 0) + 1;
    q.shown = next;
    teamPatch(patchLocal, { rules: next });
    const r = await q.save([change]);
    // Every change in a save hears the same answer: it is taken once.
    if (r.taken) return;
    r.taken = true;
    if (r.ok) {
      const stored = r.answer?.team?.rules;
      if (Array.isArray(stored)) {
        q.kept = stored;
        // A rule added with no room for it (another coach's took the last
        // place) is left out of the answer, and rulesFull says why.
        if (r.answer.rulesFull) {
          const have = new Set(stored.map((x) => x?.id));
          for (const c of r.value) {
            if (c.add && !have.has(c.add.id) && !r.value.some((d) => d.remove === c.add.id)) q.left.push(c.add.text);
          }
        }
      }
    } else {
      q.missed += r.value.length;
      if (!(r.error?.status >= 400 && r.error?.status < 500)) q.unsure = true;
    }
    if (r.newer) return;
    const notAdded = !q.left.length ? ""
      : q.left.length === 1 ? `“${q.left[0]}” wasn't added: there was no room for it. A team can have up to ${MAX_RULES} rules.`
      : `${q.left.length} rules weren't added: there was no room for them. A team can have up to ${MAX_RULES} rules.`;
    const say = (words) => {
      const all = [words, notAdded].filter(Boolean).join(" ");
      q.error = all || null;
      q.show?.(all);
    };
    // The rules as stored are shown. When a change went in a save that failed
    // and they aren't as the coach left them, the card says so.
    const lost = (stored) => q.missed > 0 && !sameRules(stored, q.shown);
    if (r.ok) {
      teamPatch(patchLocal, { rules: q.kept });
      say(lost(q.kept) ? (q.missed === 1 ? "One of your changes" : "Some of your changes") + " may not have been saved: the rules below are as the team has them now." : "");
      return;
    }
    if (!q.unsure) {
      teamPatch(patchLocal, { rules: q.kept });
      say(saveErrorText(r.error));
      return;
    }
    // A save that may have been kept: the rules are read again, as stored.
    const made = q.made;
    q.readFor = made;
    const stored = await readRules(named);
    if (q.readFor === made) q.readFor = 0;
    // A change made since has its own answer, which says how things stand.
    if (q.made !== made || q.pending()) return;
    const what = q.missed === 1 ? "That change" : "Some of your changes";
    if (stored === undefined) {
      teamPatch(patchLocal, { rules: q.kept });
      say(what + " may not have been saved. Reload the page to see the rules as the team has them now.");
      return;
    }
    q.kept = stored;
    teamPatch(patchLocal, { rules: stored });
    say(lost(stored) ? what + " may not have been saved: the rules below are as the team has them now." : "");
  };
  const toggleOff = (id) => {
    const was = rules.find((r) => r.id === id);
    if (!was) return;
    commit(rules.map((r) => {
      if (r.id !== id) return r;
      const { off, ...rest } = r;
      return off ? rest : { ...rest, off: true };
    }), { id, off: !was.off });
  };
  const remove = (id) => commit(rules.filter((r) => r.id !== id), { remove: id });
  const atCap = rules.length >= MAX_RULES;
  const add = () => {
    const t = text.trim().slice(0, 160);
    if (!t || atCap) return;
    const rule = { id: "r_" + uid(), text: t, builtin: false, createdAt: Date.now() };
    commit([...rules, rule], { add: rule });
    setText(""); setAdding(false);
  };
  const move = (fromId, toId) => {
    if (!fromId || !toId || fromId === toId) return;
    const list = [...rules];
    const fi = list.findIndex((r) => r.id === fromId), ti = list.findIndex((r) => r.id === toId);
    if (fi < 0 || ti < 0) return;
    const [it] = list.splice(fi, 1);
    list.splice(ti, 0, it);
    // Sent as where it was dropped: before the rule dropped on when dragged
    // up, after it when dragged down. Other rules may have moved since this
    // page loaded; it still lands next to that one.
    commit(list, fi > ti ? { move: fromId, before: toId } : { move: fromId, after: toId });
  };

  return (
    <div className="card">
      <div className="label" style={{ marginBottom: 4 }}>Lineup rules</div>
      <div className="note" style={{ marginBottom: 4 }}>In priority order: an earlier rule beats a later one.</div>
      {rules.map((r, i) => (
        <div key={r.id} className={"rule" + (r.off ? " off" : "")} draggable={!r.builtin}
          onDragStart={() => setDragId(r.id)} onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); move(dragId, r.id); setDragId(null); }} onDragEnd={() => setDragId(null)}>
          <span className="n">{i + 1}</span>
          {!r.builtin && <GripVertical size={15} aria-hidden="true" style={{ color: "var(--muted)", cursor: "grab", flexShrink: 0 }} />}
          <span style={{ flex: 1, fontSize: 13.5 }}>{ruleLabel(r, fmt)}</span>
          {r.builtin && <span className="bi">Built in</span>}
          <Switch on={!r.off} label={ruleLabel(r, fmt)} onClick={() => toggleOff(r.id)} />
          {!r.builtin && (
            <button type="button" className="iconbtn" style={{ width: 28, height: 28 }} aria-label={"Delete rule: " + r.text} onClick={() => remove(r.id)}><Trash2 size={13} /></button>
          )}
        </div>
      ))}
      {adding ? (
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 10 }}>
          <input className="inp" autoFocus value={text} maxLength={160} placeholder="e.g. Twins never on together"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } if (e.key === "Escape") { setAdding(false); setText(""); } }} />
          <button type="button" className="btn" style={{ width: "auto", marginTop: 0, padding: "11px 16px" }} onClick={add}>Add</button>
        </div>
      ) : atCap ? (
        <div className="note" style={{ marginTop: 10 }}>Up to {MAX_RULES} rules. Remove one to add another.</div>
      ) : (
        <button type="button" className="chip add" style={{ marginTop: 10 }} onClick={() => setAdding(true)}><Plus size={13} />Add a rule</button>
      )}
      {err && <div className="note" style={{ color: "var(--red)", marginTop: 8 }}>{err}</div>}
    </div>
  );
}

/* ============================================================
   MODALS
============================================================ */
function Modal({ modal, setModal, data, persist, patchLocal, isCoach, setIsCoach, me, hatSheet, showToast, openMatch, openPlayer, onOpen }) {
  const close = () => setModal(null);
  const named = useContext(PageNamed);
  // A reply sheet opened from another sheet goes back to it once the reply is sent.
  const closeReply = () => (modal.payload?.returnTo ? setModal(modal.payload.returnTo) : close());
  return (
    <div className="ov" onClick={(e) => { if (e.target.classList.contains("ov")) close(); }}>
      <div className="sheet">
        <div className="grab" />
        {modal.type === "hats" && <HatsSheet {...hatSheet} {...{ data, me, isCoach, close }} />}
        {modal.type === "fixture" && <FixtureSheet {...{ data, persist, payload: modal.payload, close }} />}
        {modal.type === "reply" && <ReplySheet {...{ data, payload: modal.payload, isCoach, me, patchLocal, showToast, close: closeReply }} />}
        {modal.type === "sideTeam" && <SideTeamSheet {...{ data, payload: modal.payload, isCoach, me, patchLocal, showToast, close }} />}
        {modal.type === "duty" && <DutySheet {...{ data, payload: modal.payload, isCoach, me, patchLocal, showToast, close }} />}
        {modal.type === "day" && <DaySheet {...{ data, iso: modal.payload?.iso, isCoach, me, setModal, openMatch, openPlayer, close }} />}
        {modal.type === "session" && <SessionSheet {...{ data, persist, patchLocal, showToast, payload: modal.payload, occ: modal.occ, isCoach, me, setModal, onOpen, openMatch, close }} />}
        {modal.type === "sessionPlans" && isCoach && teamFeatures(data.team).sessionPlans && (
          <SessionPlansSheet {...{ data, payload: modal.payload, named, setModal, patchLocal, showToast, loadPdf: ensurePdfjs }}
            close={() => { const t = (data.sessions || []).find((x) => x.id === modal.payload?.sessionId); setModal(t ? { type: "session", payload: t, occ: modal.payload.occ } : null); }} />
        )}
        {modal.type === "sessionEdit" && <SessionEditSheet {...{ data, persist, payload: modal.payload, close }} />}
        {modal.type === "player" && <PlayerSheet {...{ data, persist, payload: modal.payload, me, close }} />}
        {modal.type === "import" && <ImportSheet {...{ data, persist, close }} />}
        {modal.type === "playersImport" && <PlayersImportSheet {...{ data, persist, close }} />}
        {modal.type === "scheduleImport" && <ScheduleImportSheet {...{ data, persist, patchLocal, payload: modal.payload, showToast, close }} />}
        {modal.type === "resultsImport" && <ResultsImportSheet {...{ data, persist, showToast, close }} />}
        {modal.type === "reset" && <ResetSheet {...{ data, persist, close }} />}
      </div>
    </div>
  );
}

// Viewing-as sheet (header hat chip). Account mode: the person's roles on
// this team (tap one to wear it), then three areas: "This team" (Team
// settings, for a coach), "Club" (Club admin for the people who run the club) and "You" (Switch team
// back to My teams, the AI assistant page (/connect, when AI connections are
// on)), and Sign out. Other teams are not listed here: My teams
// is the one place for that, and it shows only the teams the person is on.
function HatsSheet({ data, me, isCoach, isAdmin, wear, signOut, openSettings, aiWaiting = null }) {
  const hats = me ? (me.hats || []) : [];
  const hatInitials = (h) => {
    if (h.role === "coach") return "C";
    if (h.role !== "parent") return "V";
    const names = h.playerNames || [];
    return names.length === 1 ? initials(names[0]) : (names.map((n) => (firstName(n)[0] || "")).join("").slice(0, 3).toUpperCase() || "P");
  };
  // A player signed in as themselves replies for "yourself", and for a child in the same team by name.
  const hatSub = (h) => h.role === "coach" ? "Edit fixtures, scores and duties"
    : h.role === "parent" ? `Reply for ${youAnd(isPlayerHat(h) ? 1 : 0, kidNames(h))}${isPlayerHat(h) && kidNames(h).length ? "," : ""} and see the team`
    : "Read everything, change nothing";
  // Switch team leads to My teams, so it is offered when there is another team
  // of the person's own to go to (or any, when this one was opened from club admin).
  const mine = me ? (me.teams || []).filter((t) => t.mine) : [];
  const onOwnTeam = mine.some((t) => t.teamSlug === me?.teamSlug);
  const canSwitch = onOwnTeam ? mine.length > 1 : mine.length > 0;
  const sub = !me ? ""
    : hats.some((h) => !h.club) ? (hats.length > 1 ? "Your roles on this team. Tap one to switch." : "Your role on this team.")
    : me.admin ? "You're not on this team yourself. You're here as the club's super admin."
    : "You're not on this team yourself. You're here as a club admin, view only.";
  const Row = ({ href, onClick, lead, title, sub: line, right }) => {
    const inner = <>{lead}<span className="txt"><b>{title}</b>{line && <span>{line}</span>}</span>{right}</>;
    return href ? <a className="hs-row" href={href}>{inner}</a> : <button className="hs-row" onClick={onClick}>{inner}</button>;
  };
  const chevron = <ChevronRight size={18} color="#9AA3A6" aria-hidden="true" style={{ flexShrink: 0 }} />;
  return (<>
    <div className="hs-title">Viewing as</div>
    <div className="hs-sub">{sub}</div>
    <div className="hs-list">
      {hats.map((h) => {
        const worn = h.role === me.role;
        return <Row key={h.role} onClick={() => wear(me.teamSlug, h.role)}
          lead={<span className={"disc" + (worn ? " on" : "")}>{hatInitials(h)}</span>}
          title={hatLabel(h)} sub={hatSub(h)}
          right={worn ? <Check size={18} color="var(--pitch)" strokeWidth={2.5} aria-label="Current role" /> : null} />;
      })}
      {isCoach && (<>
        <div className="label hs-label">This team</div>
        <Row onClick={openSettings} lead={<span className="ico"><SettingsIcon size={16} /></span>} title="Team settings"
          sub="Details, match format, duties and what parents can see" right={chevron} />
      </>)}
      {isAdmin && (<>
        <div className="label hs-label">Club</div>
        <Row href="/admin" lead={<span className="ico"><ShieldCheck size={16} /></span>} title="Club admin"
          sub={me.admin ? "Every team, and who can do what" : "Every team"} right={chevron} />
      </>)}
      {(canSwitch || aiWaiting !== null) && (<>
        <div className="label hs-label">You</div>
        {canSwitch && <Row href="/teams" lead={<span className="ico"><ArrowLeftRight size={16} /></span>} title="Switch team"
          sub={`My teams: ${mine.length}`} right={chevron} />}
        {aiWaiting !== null && <Row href={aiWaiting > 0 ? "/connect#approve" : "/connect"} lead={<span className="ico"><Bot size={16} /></span>} title="AI assistant"
          sub={aiWaiting > 0 ? `${aiWaiting === 1 ? "A change is" : `${aiWaiting} changes are`} waiting for your approval` : "Connect Claude, ChatGPT or another assistant"} right={chevron} />}
      </>)}
    </div>
    <button className="hs-out" onClick={signOut}><LogOut size={15} />Sign out</button>
  </>);
}

function SheetHead({ title, close }) {
  return <div className="sh-head"><h2>{title}</h2><button className="xbtn" onClick={close}><X size={18} /></button></div>;
}

// Weekly focus card (S3): label, the focus title, the coach's question and
// points when set, and who it's from. `coach` is the head coach's first name.
function FocusCard({ f, label = "This week's focus", coach }) {
  if (!f?.focusTitle) return null;
  const points = (f.focusPoints || "").split("\n").map(s => s.trim()).filter(Boolean);
  const day = weekdayLong(f.dateISO) || "Saturday";
  return (
    <div className="card focuscard">
      <div className="label">{label}</div>
      <div className="fc-title">{f.focusTitle}</div>
      {f.focusQuestion && <div className="fc-q">{f.focusQuestion}</div>}
      {points.length > 0 && <div className="fc-pts">{points.map((p, i) => <div className="fc-pt" key={i}>{p}</div>)}</div>}
      <div className="fc-foot">One thing for the kids to think about on {day}{coach ? ` — Coach ${coach}` : ""}</div>
    </div>
  );
}

// Duties (fruit, gk, jersey) are not edited here: they are written through
// /api/duty from the Duties screen (or the planner's keeper write-back) and
// lib/protect.js keeps the whole-document save from touching them. The blank
// template still carries empty slots so a new fixture starts "nobody yet".
function FixtureSheet({ data, persist, payload, close }) {
  const blank = { id: uid(), round: data.fixtures.length + 1, dateISO: "", time: "09:00", opponent: "", venue: "", homeAway: "H", status: "upcoming", us: null, them: null, fruit: "", gk: "", goals: [], assists: [], notes: "", video: "", chapters: [], manual: true };
  const [f, setF] = useState(payload ? JSON.parse(JSON.stringify(payload)) : blank);
  const players = data.players.filter(p => activeOn(p, f.dateISO)).sort((a, b) => a.number - b.number);
  // Part of a carnival: every carnival session by date. Choosing one links the
  // fixture (carnivalId), prefills an empty date / venue from the carnival and
  // clears a new fixture's default round (carnival games have none — the row
  // shows a medal instead). "Not part of a carnival" unlinks it.
  const carnivals = (data.sessions || []).filter(isCarnival).sort((a, b) => String(a.dateISO || "9999").localeCompare(String(b.dateISO || "9999")));
  const pickCarnival = (id) => {
    const c = carnivals.find(x => x.id === id);
    if (!c) { const { carnivalId, ...rest } = f; setF(rest); return; }
    setF({ ...f, carnivalId: c.id, dateISO: f.dateISO || c.dateISO || "", venue: f.venue || c.location || "", round: !payload && f.round === blank.round ? null : f.round });
  };

  const cnt = (arr, pid) => arr.find(x => x.pid === pid)?.n || 0;
  const bump = (key, pid, d) => {
    const arr = [...(f[key] || [])]; const i = arr.findIndex(x => x.pid === pid);
    if (i === -1) { if (d > 0) arr.push({ pid, n: 1 }); }
    else { arr[i] = { ...arr[i], n: Math.max(0, arr[i].n + d) }; if (arr[i].n === 0) arr.splice(i, 1); }
    setF({ ...f, [key]: arr });
  };

  // A squad that plays as two teams: a game entered by hand can be one team's.
  // (A game from a draw is its draw's team's, and the sync says which.) The
  // other team's game on the same day pairs with it, and one reply covers both.
  const sides = teamSides(data);
  const canSide = sides.length === 2 && !f.squadiId && !carnivalOf(data, f);
  const mySide = isSide(data, f.side) ? f.side : "";
  const otherSide = mySide ? sides.find(x => x !== mySide) : "";
  const otherGame = otherSide && f.dateISO ? data.fixtures.find(x => x.id !== f.id && x.side === otherSide && x.dateISO === f.dateISO && !carnivalOf(data, x)) : null;
  // Offered for a game that has no partner as it is stored: a game already
  // one of a pair keeps its partner when its day is changed here, and its
  // partner's day is changed on its own sheet.
  const storedTwin = payload ? twinOf(data, data.fixtures.find(x => x.id === payload.id)) : null;
  const [addOther, setAddOther] = useState(true);
  const setSide = (sd) => { const { side, ...rest } = f; setF(sd ? { ...rest, side: sd } : rest); };

  const save = () => {
    const exists = data.fixtures.some(x => x.id === f.id);
    // A new game joining the other team's takes the replies already given for that day.
    const mine = !exists && canSide && otherGame ? { ...f, availability: { ...(otherGame.availability || {}) } } : f;
    let fixtures = exists ? data.fixtures.map(x => x.id === f.id ? mine : x) : [...data.fixtures, mine];
    // The other team's game alongside: same opponent, day and place to start
    // from, and the replies this one has.
    if (canSide && mySide && !otherGame && !storedTwin && addOther && f.dateISO) {
      const stored = data.fixtures.find(x => x.id === f.id);
      fixtures = [...fixtures, {
        id: uid(), round: f.round, dateISO: f.dateISO, time: f.time, opponent: f.opponent, venue: f.venue, homeAway: f.homeAway, status: f.status === "cancelled" ? "cancelled" : "upcoming",
        us: null, them: null, fruit: "", gk: "", goals: [], assists: [], notes: "", video: "", chapters: [], manual: true, side: otherSide,
        ...(f.comp ? { comp: f.comp } : {}), ...(f.opponentLogo ? { opponentLogo: f.opponentLogo } : {}), ...(f.opponentCrest ? { opponentCrest: f.opponentCrest } : {}),
        availability: { ...((stored || mine).availability || {}) }
      }];
    }
    persist({ ...data, fixtures, isSample: false }); close();
  };

  return (<>
    <SheetHead title={payload ? "Edit fixture" : "Add fixture"} close={close} />
    <div className="row2">
      <div className="field"><label>Round</label><input className="inp" type="number" aria-label="Round" value={f.round ?? ""} onChange={e => setF({ ...f, round: e.target.value === "" ? null : +e.target.value })} /></div>
      <div className="field"><label>Time</label><input className="inp" type="time" value={f.time} onChange={e => setF({ ...f, time: e.target.value })} /></div>
    </div>
    <div className="field"><label>Date</label><input className="inp" type="date" value={f.dateISO} onChange={e => setF({ ...f, dateISO: e.target.value })} /></div>
    <div className="field"><label>Opponent</label><input className="inp" value={f.opponent} onChange={e => setF({ ...f, opponent: e.target.value })} /></div>
    <div className="field"><label>Venue</label><input className="inp" value={f.venue} onChange={e => setF({ ...f, venue: e.target.value })} /></div>
    {canSide && (
      <div className="field"><label>Team</label>
        <div className="seg" role="group" aria-label="Team">
          {["", ...sides].map(sd => <button key={sd || "squad"} type="button" className={mySide === sd ? "sel" : ""} aria-pressed={mySide === sd} onClick={() => setSide(sd)}>{sd || "Whole squad"}</button>)}
        </div>
        {mySide && otherGame && <div className="note" style={{ marginTop: 6 }}>{otherSide} play {otherGame.opponent ? `${otherGame.opponent} ` : ""}that day{otherGame.time ? ` at ${otherGame.time}` : ""}. One reply from a family covers both games.</div>}
        {mySide && !otherGame && storedTwin && <div className="note" style={{ marginTop: 6 }}>{otherSide}'s game is on {fmtDate(storedTwin.dateISO) || "another day"}. Change its day on its own Edit screen to keep the two together.</div>}
        {mySide && !otherGame && !storedTwin && (
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10 }}>
            <Switch on={addOther} label={`Add the ${otherSide} game too`} onClick={() => setAddOther(!addOther)} />
            <span className="note" style={{ flex: 1 }}>Add the {otherSide} game too: same opponent, day and place to start from, with the replies already given. Its time and field can then be changed.</span>
          </div>
        )}
      </div>
    )}
    {carnivals.length > 0 && (
      <div className="field"><label>Part of a carnival</label>
        <select className="inp" aria-label="Part of a carnival" value={carnivalOf(data, f)?.id || ""} onChange={e => pickCarnival(e.target.value)}>
          <option value="">Not part of a carnival</option>
          {carnivals.map(c => <option key={c.id} value={c.id}>{c.title} · {fmtDate(c.dateISO) || "Date TBC"}</option>)}
        </select>
      </div>
    )}
    {carnivalOf(data, f) && (
      <div className="field"><label>Pitch (optional)</label><input className="inp" aria-label="Pitch" placeholder="4" value={f.pitch || ""} onChange={e => setF({ ...f, pitch: e.target.value })} /></div>
    )}
    <div className="field"><label>Home / Away</label>
      <div className="seg">{["H", "A"].map(h => <button key={h} className={f.homeAway === h ? "sel" : ""} onClick={() => setF({ ...f, homeAway: h })}>{h === "H" ? "Home" : "Away"}</button>)}</div>
    </div>
    <div className="field"><label>Status</label>
      <div className="seg">{["upcoming", "played", "cancelled"].map(s => <button key={s} className={f.status === s ? "sel" : ""} onClick={() => setF({ ...f, status: s, ...(s === "cancelled" ? { us: null, them: null } : {}) })}>{s === "upcoming" ? "Upcoming" : s === "played" ? "Played" : "Cancelled"}</button>)}</div>
    </div>

    {f.status === "played" && (
      <div className="row2">
        <div className="field"><label>Our score</label><input className="inp" type="number" value={f.us ?? ""} onChange={e => setF({ ...f, us: e.target.value === "" ? null : +e.target.value })} /></div>
        <div className="field"><label>Their score</label><input className="inp" type="number" value={f.them ?? ""} onChange={e => setF({ ...f, them: e.target.value === "" ? null : +e.target.value })} /></div>
      </div>
    )}

    {f.status === "played" && players.length > 0 && (
      <div className="field"><label>Goals & assists</label>
        <div className="gscroll">
          {players.map(p => (
            <div className="grow" key={p.id}>
              <div className="gnm">{Number(p.number) > 0 ? `${p.number}. ` : ""}{p.name}</div>
              <div style={{ textAlign: "center" }}>
                <div className="l" style={{ fontSize: 9, color: "var(--muted)", marginBottom: 2 }}>G</div>
                <div className="stepper"><button onClick={() => bump("goals", p.id, -1)}>–</button><div className="val">{cnt(f.goals, p.id)}</div><button onClick={() => bump("goals", p.id, 1)}>+</button></div>
              </div>
              <div style={{ textAlign: "center" }}>
                <div className="l" style={{ fontSize: 9, color: "var(--muted)", marginBottom: 2 }}>A</div>
                <div className="stepper"><button onClick={() => bump("assists", p.id, -1)}>–</button><div className="val">{cnt(f.assists, p.id)}</div><button onClick={() => bump("assists", p.id, 1)}>+</button></div>
              </div>
            </div>
          ))}
        </div>
      </div>
    )}

    <GameKitField team={data.team} f={f} setF={setF} />

    {teamFeatures(data.team).focus && (
    <div className="field" style={{ borderTop: "1px solid var(--line)", paddingTop: 14 }}>
      <label>Focus this week — training & game (optional)</label>
      <select className="inp" style={{ marginBottom: 8 }}
        value={FOCUS_PRESETS.some(p => p.title === f.focusTitle) ? f.focusTitle : (f.focusTitle ? "__custom" : "")}
        onChange={e => {
          const v = e.target.value;
          if (v === "") { setF({ ...f, focusTitle: "", focusQuestion: "", focusPoints: "" }); return; }
          if (v === "__custom") { setF({ ...f, focusTitle: f.focusTitle || "Custom focus" }); return; }
          const p = FOCUS_PRESETS.find(x => x.title === v);
          setF({ ...f, focusTitle: p.title, focusQuestion: p.question, focusPoints: p.points });
        }}>
        <option value="">— no focus set —</option>
        {FOCUS_PRESETS.map(p => <option key={p.title} value={p.title}>{p.title}</option>)}
        <option value="__custom">Custom…</option>
      </select>
      {f.focusTitle && <>
        <input className="inp" value={f.focusTitle || ""} placeholder="Focus area"
          onChange={e => setF({ ...f, focusTitle: e.target.value })} style={{ marginBottom: 8 }} />
        <input className="inp" value={f.focusQuestion || ""} placeholder="Headline question"
          onChange={e => setF({ ...f, focusQuestion: e.target.value })} style={{ marginBottom: 8 }} />
        <textarea className="inp" rows={3} value={f.focusPoints || ""} placeholder={"Coaching points, one per line"}
          onChange={e => setF({ ...f, focusPoints: e.target.value })} />
      </>}
    </div>
    )}

    <div className="field"><label>Notes (optional)</label><textarea className="inp" rows={2} value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} /></div>

    {f.status === "played" && (
      <div className="field"><label>Match report / Veo AI summary</label>
        <textarea className="inp" rows={6} value={f.report || ""} placeholder="Paste the Veo match summary here…"
          onChange={e => setF({ ...f, report: e.target.value })} />
      </div>
    )}

    <VideoEditor f={f} setF={setF} />

    <button className="btn" onClick={save}>Save fixture</button>
    {payload && data.fixtures.some(x => x.id === payload.id) && (
      <button className="btn danger" style={{ marginTop: 8 }}
        onClick={() => { persist({ ...data, fixtures: data.fixtures.filter(x => x.id !== payload.id), isSample: false }); close(); }}>
        Delete fixture
      </button>
    )}
  </>);
}

function VideoEditor({ f, setF }) {
  const chapters = f.chapters || [];
  const setCh = (ch) => setF({ ...f, chapters: ch });
  const kind = videoKind(f.video);
  const addCh = () => setCh([...chapters, { label: chapters.length === 0 ? "Kick-off" : "New chapter", t: chapters.length === 0 ? 0 : "" }]);
  const updCh = (i, key, val) => { const c = [...chapters]; c[i] = { ...c[i], [key]: val }; setCh(c); };
  const delCh = (i) => setCh(chapters.filter((_, x) => x !== i));

  const ytText = ["0:00 " + (chapters[0]?.label || "Kick-off")]
    .concat([...chapters].sort((a, b) => clockToSec(a.t) - clockToSec(b.t)).slice(chapters[0] && clockToSec(chapters[0].t) === 0 ? 1 : 0)
      .map(c => `${secToClock(clockToSec(c.t))} ${c.label}`))
    .join("\n");

  return (
    <div className="field" style={{ borderTop: "1px solid var(--line)", paddingTop: 14 }}>
      <label>Match video — paste a Veo or YouTube link</label>
      <input className="inp" value={f.video || ""} placeholder="https://app.veo.co/…  or  https://youtu.be/…"
        onChange={e => setF({ ...f, video: e.target.value })} />
      {f.video && !kind && <div className="note" style={{ color: "var(--red)", marginTop: 5 }}>That doesn't look like a link yet.</div>}

      {kind === "veo" && (
        <div className="note" style={{ marginTop: 7 }}>
          <b>Veo link.</b> Shows as a “Watch on Veo” button that opens in a new tab. Set the recording to Public so it opens without a login. (Veo can't play inside the dashboard or jump to chapters — that's YouTube only.)
        </div>
      )}
      {kind === "other" && (
        <div className="note" style={{ marginTop: 7 }}>Shows as a “Watch” button that opens this link in a new tab.</div>
      )}

      {kind === "youtube" && (<>
        <label style={{ marginTop: 14 }}>Chapters (jump-to buttons inside the player)</label>
        {chapters.map((c, i) => (
          <div className="chrow" key={i}>
            <input className="inp lab" value={c.label} placeholder="e.g. 2nd half" onChange={e => updCh(i, "label", e.target.value)} />
            <input className="inp tm" value={typeof c.t === "number" ? secToClock(c.t) : c.t} placeholder="mm:ss"
              onChange={e => updCh(i, "t", e.target.value)} onBlur={e => updCh(i, "t", clockToSec(e.target.value))} />
            <button className="iconbtn" onClick={() => delCh(i)}><Trash2 size={14} /></button>
          </div>
        ))}
        <button className="chip add" onClick={addCh}><Plus size={13} />Add chapter</button>

        {chapters.length >= 2 && (<>
          <label style={{ marginTop: 14 }}>Paste this into your YouTube description</label>
          <div className="copybox">{ytText}</div>
          <button className="chip" onClick={() => { navigator.clipboard?.writeText(ytText); }}><Check size={13} />Copy chapter text</button>
        </>)}
      </>)}
    </div>
  );
}

/* ---------------- MATCH DETAIL (S3, Direction C) ---------------- */
// A pushed screen. `f` is the fixture read live from data by App, so RSVPs
// and plan saves show without reopening.
function MatchScreen({ data, f, persist, patchLocal, isCoach, me, setModal, onOpen, showToast, openPlayer }) {
  const [seek, setSeek] = useState(null);
  const kind = videoKind(f.video);
  const ytid = ytId(f.video);
  const chapters = [...(f.chapters || [])].sort((a, b) => (a.t || 0) - (b.t || 0));
  const src = ytid
    ? `https://www.youtube.com/embed/${ytid}?rel=0&modestbranding=1${seek != null ? `&start=${seek}&autoplay=1` : ""}`
    : null;
  const todayISO = isoLocal(new Date());
  const home = f.homeAway === "H";
  const us = data.team.name, usLogo = ourCrest(data.team), opp = oppCrestFor(f.opponent, f.opponentLogo, f.opponentCrest);
  const { cancelled, scored, past, upcoming, result } = fixtureState(f);
  // The kit for this game: its own when the coach switched it, else the team's.
  const kit = gameKit(data.team, f);
  const hs = home ? f.us : f.them, as = home ? f.them : f.us;
  // Hero centre: score + Win/Loss/Draw, kick-off + date, Cancelled, or no score.
  const centre = cancelled ? { big: "Cancelled", cls: "loss", sub: "Called off" }
    : scored ? { big: `${hs}–${as}`, cls: result, sub: result === "win" ? "Win" : result === "loss" ? "Loss" : "Draw" }
    : past ? { big: "–", cls: "none", sub: "No score" }
    : { big: f.time || "TBC", cls: "", sub: matchDate(f.dateISO), up: true };
  const pname = (pid) => data.players.find(p => p.id === pid)?.name || "—";
  const players = data.players.filter(p => activeOn(p, f.dateISO)).sort((a, b) => a.number - b.number);
  // The game is for its competition's squad: counts are over those players
  // and a family is asked only about a child who is in it.
  const counts = replyCounts(playersFor(data, f), f.availability, f.dateISO);
  const ownAll = ownPlayers(data, { isCoach, me });
  const own = ownAll.filter(p => inSquad(data, f, p.id));
  const squadNote = notInSquadNote(data, f, ownAll);
  const scorers = (f.goals || []).map(g => ({ p: data.players.find(x => x.id === g.pid), name: pname(g.pid), n: g.n }));
  const staff = getStaff(data.team);
  const headCoach = staff.find(s => /head coach/i.test(s.role || "")) || staff[0];
  const coachFirst = headCoach?.name ? firstName(headCoach.name) : null;
  const planExists = !!(f.plan && (f.plan.assignments || []).some((s) => Object.keys(s || {}).length));
  const changes = recentChanges(f);
  // A carnival game: the hero reads "Carnival · title · date", and one reply
  // covers the whole day, so the Who's in card hands off to the carnival sheet.
  const carnival = carnivalOf(data, f);
  const carnivalCounts = carnival ? replyCounts(data.players, carnival.availability?.[carnival.dateISO], carnival.dateISO) : null;
  const openCarnival = () => setModal({ type: "session", payload: carnival, occ: carnival.dateISO });
  const side = (ours) => (
    <div className="mu-side">
      <Crest src={ours ? usLogo : opp.src} drawn={!ours && opp.drawn} name={ours ? us : f.opponent} ours={ours} fallback={clubCrestOrOurs(data.team)} fill={ours ? ourLogoFill(data.team) : 1} className="mu-crest" discClass="mu-disc" />
      <span className={"mu-name" + (ours ? " ours" : "")}>{ours ? us : f.opponent}</span>
    </div>
  );
  const dismissChanges = () => persist({ ...data, fixtures: data.fixtures.map(x => x.id === f.id ? { ...x, schedChanges: [] } : x), isSample: false });

  return (<>
    <div className="card mhero">
      <div className="mh-head">
        <span className="mh-label">{carnival ? `Carnival · ${carnival.title} · ${fmtDate(f.dateISO) || "Date TBC"}` : `${roundLabel(f) ? `${roundLabel(f)} · ` : ""}${sideOf(data, f) ? `${sideOf(data, f)} · ` : ""}${home ? "Home" : "Away"} · ${fmtDate(f.dateISO) || "Date TBC"}`}</span>
        {isCoach && <button className="mh-edit" onClick={() => setModal({ type: "fixture", payload: f })}><Pencil size={13} />Edit</button>}
      </div>
      <div className="matchup">
        {side(home)}
        <div className="mu-centre">
          <div className={"mu-big" + (centre.cls ? " " + centre.cls : "")}>{centre.big}</div>
          <div className={"mu-sub" + (centre.up ? " up" : "")}>{centre.sub}</div>
        </div>
        {side(!home)}
      </div>
      {f.venue && (
        <div className="ng-venue">
          <span className="ng-place"><MapPin size={12} /><span>{f.venue}</span></span>
          <a className="dirpill" href={mapsUrl(f.venue)} target="_blank" rel="noopener noreferrer"><Navigation size={13} />Directions</a>
        </div>
      )}
      {upcoming && (kit || f.time) && (
        <div className="mpills">
          {kit && <span className="mpill kit">{kitLabel(kit)}</span>}
          {f.time && <span className="mpill">Arrive {addMin(f.time, -30)}</span>}
        </div>
      )}
    </div>

    {changes.length > 0 && (
      <div className="card">
        <div className="label" style={{ marginBottom: 6 }}>Schedule changed</div>
        {changes.map((c, i) => (
          <div className="chgrow" key={i}>
            <span className="fld">{c.field}</span>
            {c.oldText && <span className="chg-old">{c.oldText}</span>}
            <span className="chg-new">{c.newText}</span>
          </div>
        ))}
        {isCoach && <button className="chip" style={{ marginTop: 8 }} onClick={dismissChanges}><Check size={13} />Dismiss</button>}
      </div>
    )}

    {scored && scorers.length > 0 && (
      <div className="card goals">
        <div className="label">Goals</div>
        {scorers.map((s, i) => (
          <button key={i} className="goalrow" disabled={!s.p} onClick={() => s.p && openPlayer(s.p)}>
            <span className="gr-disc">{initials(s.name)}</span>
            <span className="gr-name">{s.name}</span>
            <span className="gr-n">{s.n === 1 ? "1 goal" : `${s.n} goals`}</span>
          </button>
        ))}
      </div>
    )}
    {scored && scorers.length === 0 && <div className="card quiet">No scorers recorded for this one.</div>}

    {kind === "youtube" && (
      <div className="card">
        <div className="label" style={{ marginBottom: 10 }}>Match video</div>
        <div className="vidwrap" style={{ marginBottom: chapters.length ? 12 : 0 }}>
          <iframe key={seek} src={src} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen title="Match video" />
        </div>
        {chapters.length > 0 && (
          <div className="chips" style={{ marginBottom: 0 }}>
            {chapters.map((c, i) => (
              <button key={i} className={"chip" + (seek === (c.t || 0) ? " act" : "")} onClick={() => setSeek(c.t || 0)}>
                {c.label}<span className="t">{secToClock(c.t || 0)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    )}
    {(kind === "veo" || kind === "other") && (
      <a className="card linkcard" href={f.video} target="_blank" rel="noopener noreferrer">
        <span className="lc-ic"><Video size={17} /></span>
        <span className="lc-body"><span className="lc-title">Match video</span><span className="lc-sub">{kind === "veo" ? "Watch on Veo" : "Opens in a new tab"}</span></span>
        <ChevronRight size={15} color="#9AA3A6" style={{ flexShrink: 0 }} />
      </a>
    )}
    {!kind && isCoach && <div className="card quiet">No match video linked yet. Add one with Edit.</div>}

    {f.report && (
      <div className="card">
        <div className="label" style={{ marginBottom: 8 }}>Match report</div>
        <div className="note" style={{ fontSize: 13.5, whiteSpace: "pre-wrap", color: "var(--ink)" }}>{f.report}</div>
        <div className="note" style={{ marginTop: 8, fontSize: 11 }}>AI-generated summary from the Veo match camera.</div>
      </div>
    )}
    {f.notes && <div className="card"><div className="label" style={{ marginBottom: 6 }}>Notes</div><div className="note" style={{ fontSize: 13.5 }}>{f.notes}</div></div>}

    {upcoming && players.length > 0 && carnival && (
      <button className="card linkcard" onClick={openCarnival}>
        <span className="lc-ic"><Medal size={17} /></span>
        <span className="lc-body"><span className="lc-title">Replies are on the carnival</span><span className="lc-sub">{carnivalCounts.in} in · {carnivalCounts.out} out · {carnivalCounts.nr} no reply</span></span>
        <ChevronRight size={15} color="#9AA3A6" style={{ flexShrink: 0 }} />
      </button>
    )}
    {upcoming && players.length > 0 && !carnival && (
      <div className="card whosin">
        <div className="wi-head">
          <span className="label">Who's in</span>
          <span className="wi-count">{counts.in} in · {counts.out} out · {counts.nr} no reply</span>
        </div>
        {own.length > 0 && (
          <div className="replyrows">
            {own.map(p => <ReplyRow key={p.id} p={p} status={f.availability?.[p.id]?.status || null}
              onTap={() => setModal({ type: "reply", payload: { fixture: f, playerId: p.id } })} />)}
          </div>
        )}
        {squadNote && <div className="note squadnote">{squadNote}</div>}
        <button className="softbtn" onClick={() => onOpen("whosin", { kind: "game", fixtureId: f.id })}>See everyone's replies</button>
      </div>
    )}

    {f.status === "played" && players.some(p => f.availability?.[p.id]?.status === "out") && (
      <div className="card">
        <div className="label" style={{ marginBottom: 6 }}>Unavailable this game</div>
        {players.filter(p => f.availability?.[p.id]?.status === "out").map(p => (
          <div key={p.id} style={{ display: "flex", gap: 8, padding: "5px 0", fontSize: 14 }}>
            <span style={{ fontWeight: 600 }}>{p.name}</span>
            <span className="note">{f.availability?.[p.id]?.reason || ""}</span>
          </div>
        ))}
      </div>
    )}

    {!cancelled && twinOf(data, f) && <TeamsCard {...{ data, f, isCoach, me, own: ownAll, setModal }} />}

    {upcoming && <DutyCard data={data} f={f} onOpen={onOpen} />}

    {/* Match day (D2): coach only, one slot in the duties-card pattern; tap opens
        the planner takeover. Parents get the read-only live lineup once a plan exists. */}
    {isCoach && upcoming && (() => {
      const { stages, counts: c, noReply } = matchDayStages(data, f, todayISO);
      const plan = stages.find((s) => s.key === "plan"), record = stages.find((s) => s.key === "record");
      const val = record.state === "done" ? "Record saved" : plan.state === "done" ? plan.sub : plan.state === "now" ? "Gaps to fill" : "Plan not started";
      const names = noReply.map((p) => firstName(p.name));
      const meta = c.nr > 0
        ? `${joinNames(names)} ${names.length === 1 ? "hasn't" : "haven't"} replied. They're counted in until you mark them out.`
        : `${c.in} in · ${c.out} out`;
      const open = () => setModal({ type: "plan", payload: f });
      return (
        <div className="card dutycard" role="button" tabIndex={0} aria-label="Match day"
          onClick={open} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } }}>
          <div className="dc-slot">
            <span className="dc-ic gk"><ClipboardList size={16} /></span>
            <div className="dc-txt">
              <div className="dc-label">Match day</div>
              <div className="dc-val">{val}</div>
              <div className="dc-meta">{meta}</div>
            </div>
          </div>
          <ChevronRight size={15} color="#9AA3A6" style={{ flexShrink: 0 }} />
        </div>
      );
    })()}
    {!isCoach && !cancelled && planExists && (
      <button className="card linkcard" onClick={() => setModal({ type: "plan", payload: f })}>
        <span className="lc-ic"><Play size={17} /></span>
        <span className="lc-body"><span className="lc-title">Live lineup</span><span className="lc-sub">See who's on and when</span></span>
        <ChevronRight size={15} color="#9AA3A6" style={{ flexShrink: 0 }} />
      </button>
    )}

    {teamFeatures(data.team).focus && <FocusCard f={f} label={past ? "Focus that week" : "This week's focus"} coach={coachFirst} />}

    <div className="card">
      <a className="washare" target="_blank" rel="noopener noreferrer"
        href={"https://wa.me/?text=" + encodeURIComponent(
          `⚽ ${sideName(data, f)} — ${carnival ? carnival.title : roundLabel(f) || "Match"} vs ${f.opponent}\n` +
          (f.status === "played" && f.us != null
            ? `Result: ${f.us}–${f.them}` +
              ((f.goals || []).length ? `\nGoals: ${(f.goals || []).map(g => `${pname(g.pid)}${g.n > 1 ? " ×" + g.n : ""}`).join(", ")}` : "")
            : `${fmtDate(f.dateISO)} · ${f.time}\n📍 ${f.venue || "TBC"}`) +
          (gameKit(data.team, f) ? `\n👕 Strip: ${kitLabel(gameKit(data.team, f)).replace(/ kit$/, "")}` : "") +
          (f.focusTitle ? `\n🎯 Focus: ${f.focusTitle}` : "") +
          (f.fruit ? `\n🍊 Fruit: ${pname(f.fruit)}` : "") +
          `\n\n${loginLine(appLink(), f.status === "played" ? "see the full result" : "reply In or Out")}`
        )}>
        Share to WhatsApp
      </a>
    </div>
  </>);
}

/* ---------------- A PAIRED ROUND'S TEAMS ---------------- */
// One squad, two games on the day: the whole squad replies once, and the
// coaches then pick who plays in which (lib/dashboardData sidePlayers,
// /api/side-team). The card sits on each game's screen. A coach sees both
// teams and opens either; a family sees where their own child plays once the
// coaches have shown the teams.
function TeamsCard({ data, f, isCoach, me, own, setModal }) {
  const games = [f, twinOf(data, f)].sort(inSideOrder(data, () => 0));
  if (!isCoach) {
    const lines = own.map((p) => ({ p, games: publishedGamesFor(data, f, p.id) })).filter((x) => x.games.length);
    if (!lines.length) return null;
    return (
      <div className="card">
        <div className="label" style={{ marginBottom: 6 }}>Teams</div>
        {lines.map(({ p, games: gs }) => (
          <div key={p.id} style={{ padding: "5px 0", fontSize: 14 }}>
            <span style={{ fontWeight: 700 }}>{p.isSelf ? "You're" : `${firstName(p.name)} is`} in {joinNames(gs.map((g) => g.side))}</span>
            {gs.map((g) => <div className="note" key={g.id}>{[gs.length > 1 ? g.side : "", g.time || "Time to be confirmed", g.venue || "Venue to be confirmed"].filter(Boolean).join(" · ")}</div>)}
          </div>
        ))}
      </div>
    );
  }
  const mine = coachSide(data, me?.email);
  // Once picked, the plain list of one team: a coach's own, whichever game's
  // screen this is; for a coach of both, this game's.
  const own1 = (mine && games.find((g) => g.side === mine)) || f;
  const ids1 = sidePlayers(data, own1);
  const list = ids1 && data.players.filter((p) => ids1.includes(p.id)).sort((a, b) => (a.number || 0) - (b.number || 0) || String(a.name).localeCompare(String(b.name)));
  return (
    <div className="card">
      <div className="label" style={{ marginBottom: 6 }}>Teams</div>
      {games.map((g) => {
        const ids = sidePlayers(data, g);
        const can = canCoachGame(data, g, me?.email);
        const line = ids ? `${ids.length} ${ids.length === 1 ? "player" : "players"}${g.sidePublished ? " · shown to families" : " · not shown to families yet"}` : "Not picked yet";
        return (
          <button key={g.id} className="ng-side" aria-label={`${g.side}: ${line}. ${can ? "Pick the team" : "See the team"}`} onClick={() => setModal({ type: "sideTeam", payload: { id: g.id } })}>
            <span className="sidetag">{g.side}</span>
            <span className="f">{line}</span>
            <span className="note" style={{ flexShrink: 0 }}>{can ? (ids ? "Change" : "Pick") : "See"}</span>
            <ChevronRight size={15} color="#9AA3A6" style={{ flexShrink: 0 }} />
          </button>
        );
      })}
      {mine && <div className="note" style={{ marginTop: 8 }}>You pick {mine}. The other team is its own coach's, and you can see it.</div>}
      {list && (
        <div className="st-list" role="group" aria-label={`${own1.side} team`} style={{ borderTop: "1px solid var(--line)", marginTop: 10, paddingTop: 10 }}>
          <div className="label" style={{ marginBottom: 4 }}>{mine ? `Your team · ${own1.side}` : own1.side} · {list.length}</div>
          {list.map((p) => (
            <div key={p.id} className="st-name" style={{ display: "flex", gap: 8, padding: "4px 0", fontSize: 14 }}>
              <span style={{ fontWeight: 600 }}>{Number(p.number) > 0 ? `${p.number}. ` : ""}{p.name}</span>
              {own1.availability?.[p.id]?.status === "out" && <span className="note" style={{ color: "var(--pitch)" }}>replied Out</span>}
              {!own1.availability?.[p.id]?.status && <span className="note">no reply</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// The sheet for a paired round's two teams, side by side: the first team's
// column on the left, the players down the middle (those who are in first,
// each with their reply), the second team's column on the right. A tap puts a
// player in that team; for a coach who picks both teams it also takes them
// out of the other, unless "in both teams" is on. Each column opens on what is
// stored or, before anything is, on the players whose usual team it is. A
// coach with a team of their own changes only its column and reads the
// other. Saving sends each changed-able team's whole list and whether
// families may see it.
function SideTeamSheet({ data, payload, isCoach, me, patchLocal, showToast, close }) {
  const named = useContext(PageNamed);
  const f0 = (data.fixtures || []).find((x) => x.id === payload?.id);
  const twin0 = f0 ? twinOf(data, f0) : null;
  const games = f0 && twin0 ? [f0, twin0].sort(inSideOrder(data, () => 0)) : [];
  const may = (g) => isCoach && !me?.viewingAs && canCoachGame(data, g, me?.email);
  const [sel, setSel] = useState(() => games.map((g) => new Set(sidePlayers(data, g) || (may(g) ? usualSidePlayers(data, g) : []))));
  const [pub, setPub] = useState(() => games.some((g) => may(g) && g.sidePublished));
  const [both, setBoth] = useState(() => games.length === 2 && [...sel[0]].some((id) => sel[1].has(id)));
  const [busy, setBusy] = useState(false);
  if (games.length !== 2) return (<><SheetHead title="Teams" close={close} /><div className="note">This game is no longer one of two on the day.</div></>);
  const f = games[0];
  const can = games.map(may);
  const any = can[0] || can[1], all = can[0] && can[1];
  const rank = (p) => { const st = f.availability?.[p.id]?.status; return st === "in" ? 0 : st === "out" ? 2 : 1; };
  const players = playersFor(data, f).filter((p) => activeOn(p, f.dateISO))
    .sort((a, b) => rank(a) - rank(b) || (a.number || 0) - (b.number || 0) || String(a.name).localeCompare(String(b.name)));
  const count = (k) => players.filter((p) => sel[k].has(p.id)).length;
  const spare = players.filter((p) => !sel[0].has(p.id) && !sel[1].has(p.id) && f.availability?.[p.id]?.status !== "out");
  const fromUsual = games.some((g, k) => can[k] && !sidePlayers(data, g) && sel[k].size > 0);
  const tap = (k, id) => setSel((cur) => {
    const next = cur.map((x) => new Set(x));
    if (next[k].has(id)) next[k].delete(id);
    else { next[k].add(id); if (!both && can[1 - k]) next[1 - k].delete(id); }
    return next;
  });
  const save = async () => {
    setBusy(true);
    try {
      const done = [];
      for (let k = 0; k < 2; k++) {
        if (!can[k]) continue;
        const playerIds = players.filter((p) => sel[k].has(p.id)).map((p) => p.id);
        const res = await apiFetch("/api/side-team", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fixtureId: games[k].id, playerIds, published: pub && playerIds.length > 0 }) }, named);
        if (!res.ok) throw Object.assign(new Error("side-team " + res.status), { status: res.status, said: await refusalOf(res) });
        const j = await res.json();
        done.push(games[k].side);
        patchLocal((d) => ({ ...d, fixtures: (d.fixtures || []).map((x) => {
          if (x.id !== games[k].id) return x;
          const { sidePlayers: _p, sidePublished: _s, ...rest } = x;
          return { ...rest, ...(j.playerIds ? { sidePlayers: j.playerIds } : {}), ...(j.published ? { sidePublished: true } : {}) };
        }) }));
      }
      showToast(`${joinNames(done)} saved${pub ? " and shown to families" : ""}`);
      close();
    } catch (e) {
      console.error("Could not save the teams:", e);
      showToast(toldWhy(e) || "Couldn't save the teams. Try again.");
      setBusy(false);
    }
  };
  const cols = { display: "grid", gridTemplateColumns: "minmax(64px, 84px) minmax(0, 1fr) minmax(64px, 84px)", alignItems: "center", columnGap: 8 };
  const dot = (k, p) => {
    const on = sel[k].has(p.id);
    return (
      <button type="button" className="st-dot" aria-pressed={on} aria-label={`${p.name} in ${games[k].side}`} disabled={busy || !can[k]} onClick={() => tap(k, p.id)}
        style={{ justifySelf: "center", width: 44, height: 44, border: "none", background: "none", padding: 0, cursor: can[k] ? "pointer" : "default", display: "flex", alignItems: "center", justifyContent: "center", opacity: can[k] ? 1 : 0.55 }}>
        <span aria-hidden="true" style={{ width: 26, height: 26, borderRadius: "50%", boxSizing: "border-box", border: on ? "none" : "2px solid var(--line)", background: on ? "var(--pitch)" : "transparent", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}>
          {on && <Check size={15} />}
        </span>
      </button>
    );
  };
  return (<>
    <SheetHead title={`Teams · vs ${f.opponent || "TBC"}`} close={close} />
    <div className="note" style={{ marginBottom: 10 }}>{fmtDate(f.dateISO)}{spare.length ? ` · ${spare.length} not in a team yet` : ""}</div>
    {!all && any && <div className="note" style={{ marginBottom: 8 }}>You pick {games[can[0] ? 0 : 1].side}. {games[can[0] ? 1 : 0].side} is its own coach's, and is shown as they have it.</div>}
    {any && fromUsual && <div className="note" style={{ marginBottom: 8 }}>Started from each player's usual team. Nothing is saved until you save.</div>}
    {players.length === 0 && <div className="note">No players in the squad yet. Add them under Squad first.</div>}
    <div style={{ ...cols, paddingBottom: 8 }}>
      {[0, 1].map((k) => (
        <div key={k} style={{ gridColumn: k === 0 ? 1 : 3, gridRow: 1, textAlign: "center", minWidth: 0 }}>
          <span className="sidetag">{games[k].side}</span>
          <div className="wi-count" style={{ marginTop: 4 }} aria-label={`${games[k].side}: ${count(k)} picked`}>{count(k)}</div>
          <div className="note" style={{ fontSize: 11 }}>{games[k].time || "Time TBC"}{fieldOf(games[k].venue) ? ` · ${fieldOf(games[k].venue)}` : ""}</div>
        </div>
      ))}
      <div className="label" style={{ gridColumn: 2, gridRow: 1, textAlign: "center" }}>Player</div>
    </div>
    <div role="group" aria-label="Players and their teams">
      {players.map((p) => {
        const st = f.availability?.[p.id]?.status;
        const picked = sel[0].has(p.id) || sel[1].has(p.id);
        const home = games.findIndex((g) => g.side === p.side);
        const usual = home >= 0 && !sel[home].has(p.id) ? `usually ${p.side}` : "";
        return (
          <div key={p.id} className="st-row" style={{ ...cols, borderTop: "1px solid var(--line)", minHeight: 52, opacity: st === "out" && !picked ? 0.55 : 1 }}>
            {dot(0, p)}
            <div style={{ textAlign: "center", minWidth: 0, padding: "6px 0" }}>
              <div style={{ fontWeight: 700, fontSize: 14.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{Number(p.number) > 0 ? `${p.number}. ` : ""}{p.name}</div>
              <div className="note" style={{ color: st === "out" && picked ? "var(--pitch)" : undefined }}>{[st === "in" ? "In" : st === "out" ? (picked ? "Replied Out" : "Out") : "No reply", usual].filter(Boolean).join(" · ")}</div>
            </div>
            {dot(1, p)}
          </div>
        );
      })}
    </div>
    {any && (<>
      {all && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 0", borderTop: "1px solid var(--line)" }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700, fontSize: 14.5 }}>A player can be in both teams</div>
            <div className="note">Off: picking a team for a player takes them out of the other.</div>
          </div>
          <Switch on={both} label="A player can be in both teams" onClick={() => setBoth(!both)} disabled={busy} />
        </div>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 0", borderTop: "1px solid var(--line)" }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700, fontSize: 14.5 }}>Show families</div>
          <div className="note">Each family then sees their child's team, kick-off and field on the game.</div>
        </div>
        <Switch on={pub} label="Show families the teams" onClick={() => setPub(!pub)} disabled={busy} />
      </div>
      <button className="btn" disabled={busy} onClick={save}>{busy ? "Saving…" : all ? "Save teams" : `Save ${games[can[0] ? 0 : 1].side}`}</button>
    </>)}
  </>);
}

/* ---------------- WHO'S IN (S6, Direction C) ---------------- */
// A pushed screen. `events` is whosInEvents(): the game and/or training
// occurrence, and which is shown. Everything renders from the event in data
// (patchLocal writes through sendReply), so Home, Match detail and the
// session sheet counts stay in step; a refused write reverts with a toast.
// Permission mirror of /api/rsvp: the coach marks anyone (inline In / Out,
// D1 1b); a parent only their own children (the reply sheet, D1 1a); viewers
// nobody. Past events are read-only.
function WhosInScreen({ data, events, setShow, isCoach, me, setModal, patchLocal, showToast }) {
  const named = useContext(PageNamed);
  const { game, session, show } = events;
  const isSession = show === "session";
  const f = game, s = session?.s, occ = session?.occ;
  const dateISO = isSession ? occ : f.dateISO;
  const time = isSession ? s.time : f.time;
  const avail = (isSession ? s.availability?.[occ] : f.availability) || {};
  const todayISO = isoLocal(new Date());
  const past = isSession ? occ < todayISO : fixtureState(f).past;
  const account = !!me;
  const ownIds = account && me.role === "parent" ? (me.playerIds || []) : [];
  const ownNames = account ? (me.playerNames || []) : [];
  // In the footnote a signed-in player is "yourself"; their children go by name.
  const selfIds = isCoach ? [] : selfIdsOf(me);

  const order = { in: 0, out: 1 };
  // A game is for its competition's squad; training is for everyone.
  const pool = isSession ? data.players : playersFor(data, f);
  const rows = pool.filter(p => activeOn(p, dateISO))
    .sort((a, b) => ((order[avail[a.id]?.status] ?? 2) - (order[avail[b.id]?.status] ?? 2)) || ((a.number || 0) - (b.number || 0)));
  const counts = replyCounts(pool, avail, dateISO);
  const noReply = rows.filter(p => !avail[p.id]?.status);

  const target = isSession ? { kind: "session", session: s, occ } : { kind: "game", fixture: f };
  const mark = (p, status, reason, quiet) => sendReply({ ...target, playerId: p.id, status, reason, by: "Coach", first: firstName(p.name), players: data.players, patchLocal, showToast, quiet, named });
  const openSheet = (p) => setModal({ type: "reply", payload: { ...target, playerId: p.id } });

  // D7: nothing is sent from here. The reminder is copied and WhatsApp opened
  // with it; the toast says exactly that.
  const eventName = isSession ? s.title : `${roundLabel(f) ? `${roundLabel(f)} ` : ""}vs ${f.opponent}`;
  const reminder = `${eventName}, ${nudgeDate(dateISO)}${time ? " " + time : ""}. Still need In or Out from ${listNames(noReply)}.\n\n${loginLine(appLink())}`;
  const nudge = () => {
    try { const c = navigator.clipboard; if (c?.writeText) Promise.resolve(c.writeText(reminder)).catch(() => {}); } catch {}
    window.open("https://wa.me/?text=" + encodeURIComponent(reminder), "_blank", "noopener");
    showToast("Reminder copied — paste it in the group");
  };
  const familyText = (p, parent) => `Hi${parent ? " " + parent : ""}, could you mark ${firstName(p.name)} In or Out for ${eventName} (${nudgeDate(dateISO)})? Thanks.\n\n${loginLine(appLink())}`;
  const n = noReply.length;

  // A family replies for its players who are on this list: all of them for
  // training, those in the competition's squad for a game.
  const hereIds = ownIds.filter((id) => isSession || inSquad(data, f, id));
  const kidsHere = ownNames.filter((_, i) => hereIds.includes(ownIds[i]) && !selfIds.includes(ownIds[i]));
  const selfHere = hereIds.filter((id) => selfIds.includes(id)).length;
  const foot = past ? `This ${isSession ? "session" : "game"} has passed.`
    : isCoach ? "As coach you can reply for anyone."
    : hereIds.length ? `You can reply for ${youAnd(selfHere, kidsHere)}. Coaches can reply for anyone.`
    : ownIds.length ? notInSquadNote(data, f, ownPlayers(data, { isCoach, me }))
    : "Only coaches and families can reply.";

  return (
    <div className="wi-screen">
      {game && session && (
        <div className="wi-seg" role="tablist" aria-label="Game or training">
          <button role="tab" aria-selected={!isSession} className={isSession ? "" : "on"} onClick={() => setShow("game")}>{WEEKDAYS[new Date(game.dateISO + "T00:00:00").getDay()]} · Game</button>
          <button role="tab" aria-selected={isSession} className={isSession ? "on" : ""} onClick={() => setShow("session")}>{WEEKDAYS[new Date(session.occ + "T00:00:00").getDay()]} · Training</button>
        </div>
      )}

      <div className="wi-tiles">
        <div className="wi-tile in"><div className="v">{counts.in}</div><div className="k">In</div></div>
        <div className="wi-tile out"><div className="v">{counts.out}</div><div className="k">Out</div></div>
        <div className="wi-tile nr"><div className="v">{counts.nr}</div><div className="k">No reply</div></div>
      </div>

      <div className="card wi-list">
        {rows.length === 0 && <div className="wi-empty">No players on the list for this date.</div>}
        {rows.map(p => {
          const a = avail[p.id] || {};
          const mine = ownIds.includes(p.id);
          const coachRow = isCoach && !past;
          const parentRow = !isCoach && !past && mine;
          const tail = [a.by, a.at ? fmtWhen(a.at) : null].filter(Boolean).join(" · ");
          const hint = a.status ? [a.status === "in" ? "In" : (a.reason || "Out"), tail].filter(Boolean).join(" · ") : "No reply yet";
          return (
            <div className={"av-row" + (mine ? " mine" : "")} key={p.id}>
              <span className="avatar">{initials(p.name)}</span>
              <div className="av-body">
                <div className="av-name"><span>{p.name}</span>{p.position && <span className={"pos-pill pos-" + p.position}>{p.position}</span>}</div>
                <div className="av-hint">
                  {coachRow && a.status === "out" ? (<>
                    <select className="av-reason" aria-label={`Why ${firstName(p.name)} is out`} value={a.reason || "Away"} onChange={e => mark(p, "out", e.target.value, true)}>
                      {ABSENCE_REASONS.map(r => <option key={r} value={r}>{r}</option>)}
                    </select>
                    {tail && <span>· {tail}</span>}
                  </>) : hint}
                </div>
              </div>
              {coachRow ? (
                <div className="av-seg">
                  <button className={"in" + (a.status === "in" ? " on" : "")} onClick={() => mark(p, a.status === "in" ? null : "in")}>In</button>
                  <button className={"out" + (a.status === "out" ? " on" : "")} onClick={() => mark(p, a.status === "out" ? null : "out", a.reason || "Away")}>Out</button>
                </div>
              ) : parentRow ? (
                <button className={"rr-btn" + (a.status ? " " + a.status : "")} onClick={() => openSheet(p)}>
                  {a.status === "in" ? "In" : a.status === "out" ? "Out" : "Reply"}
                </button>
              ) : (
                <span className={"st-pill " + (a.status || "nr")}>{a.status === "in" ? "In" : a.status === "out" ? (a.reason || "Out") : "No reply"}</span>
              )}
            </div>
          );
        })}
      </div>

      {isCoach && !past && n > 0 && (<>
        <button className="nudge" onClick={nudge}><MessageCircle size={17} />Nudge the {n} who {n === 1 ? "hasn't" : "haven't"} replied</button>
        <details className="fam-direct">
          <summary>Message a family directly</summary>
          {noReply.map(p => {
            const gs = guardiansOf(p);
            const g = gs.find(x => x.mobile) || gs[0] || {};
            const parent = g.name ? firstName(g.name) : "";
            return (
              <div className="fd-row" key={p.id}>
                <div className="fd-body">
                  <div className="fd-name">{p.name}</div>
                  {parent && <div className="fd-who">{parent}</div>}
                </div>
                {g.mobile
                  ? <a className="fd-link" href={`https://wa.me/${intlPhone(g.mobile)}?text=${encodeURIComponent(familyText(p, parent))}`} target="_blank" rel="noopener noreferrer">Remind</a>
                  : <span className="fd-none">no contact</span>}
              </div>
            );
          })}
        </details>
      </>)}

      <div className="wi-foot">{foot}</div>
    </div>
  );
}

function PlayerSheet({ data, persist, payload, me, close }) {
  const [p, setP] = useState(() => {
    const base = payload || { id: uid(), name: "", number: "", position: "MID" };
    // Migrate any legacy single-parent fields into the guardians array on open.
    if (!base.guardians) {
      base.guardians = (base.parentName || base.parentContact || (base.parentEmails || []).length)
        ? [{ name: base.parentName || "", mobile: base.parentContact || "", email: (base.parentEmails || [])[0] || "" }]
        : [];
    }
    return JSON.parse(JSON.stringify(base));
  });
  const setG = (i, patch) => setP({ ...p, guardians: p.guardians.map((g, j) => j === i ? { ...g, ...patch } : g) });
  const addG = () => setP({ ...p, guardians: [...p.guardians, { name: "", mobile: "", email: "" }] });
  const delG = (i) => setP({ ...p, guardians: p.guardians.filter((_, j) => j !== i) });
  // What is wrong with the player's own email, shown under the field.
  const [emailErr, setEmailErr] = useState("");

  const save = () => {
    if (!p.name) return;
    const guardians = (p.guardians || []).filter(g => g.name || g.mobile || g.email);
    // The player's own email is their own login so it has to
    // be an address, and one login cannot be two players. Blank removes it.
    const ownEmail = String(p.email || "").trim().toLowerCase();
    if (me && ownEmail) {
      if (!EMAIL_RE.test(ownEmail)) { setEmailErr("That doesn't look like an email address."); return; }
      const taken = data.players.find(x => x.id !== p.id && String(x.email || "").trim().toLowerCase() === ownEmail);
      if (taken) { setEmailErr(`That email is already ${playerFullName(taken)}'s own login. An address a family shares belongs under Parents / guardians.`); return; }
    }
    // Keep legacy fields in sync for reminders, login resolution, contact display.
    const { surname: typedSurname, ...rest } = p;
    delete rest.email; // put back below, tidied, only when there is one
    const surname = String(typedSurname || "").trim();
    const np = {
      ...rest, ...(surname ? { surname } : {}), ...(ownEmail ? { email: ownEmail } : {}), number: +p.number || 0, guardians,
      parentName: guardians[0]?.name || "",
      parentContact: guardians[0]?.mobile || "",
      parentEmails: [...new Set(guardians.map(g => (g.email || "").trim().toLowerCase()).filter(Boolean))]
    };
    const exists = data.players.some(x => x.id === p.id);
    const players = exists ? data.players.map(x => x.id === p.id ? np : x) : [...data.players, np];
    persist({ ...data, players, isSample: false }); close();
  };
  // Remove (edit mode): the Player screen behind the sheet pops itself once
  // the player is gone from data.
  const remove = () => { persist({ ...data, players: data.players.filter(x => x.id !== p.id), isSample: false }); close(); };
  return (<>
    <SheetHead title={payload ? "Edit player" : "Add player"} close={close} />
    <div className="row2">
      <div className="field"><label htmlFor="pl-name">Name</label><input id="pl-name" className="inp" value={p.name} autoFocus onChange={e => setP({ ...p, name: e.target.value })} /></div>
      <div className="field"><label htmlFor="pl-surname">Last name</label><input id="pl-surname" className="inp" value={p.surname || ""} onChange={e => setP({ ...p, surname: e.target.value })} /></div>
    </div>
    <div className="note" style={{ marginTop: -6, marginBottom: 12 }}>The squad list and the player's page show both. Tight spots such as replies and duties show just the name, for example Levi H.</div>
    <div className="row2">
      <div className="field"><label>Jersey number</label><input className="inp" type="number" value={p.number} onChange={e => setP({ ...p, number: e.target.value })} /></div>
      <div className="field"><label>Birthday</label><input className="inp" type="date" value={p.dob || ""} onChange={e => setP({ ...p, dob: e.target.value })} /></div>
    </div>
    <div className="field"><label>Position</label>
      <div className="seg">{POSITIONS.map(pos => <button key={pos} className={p.position === pos ? "sel" : ""} onClick={() => setP({ ...p, position: pos })}>{pos}</button>)}</div>
    </div>
    {teamSides(data).length === 2 && (
      <div className="field"><label>Usual team (optional)</label>
        <div className="seg" role="group" aria-label="Usual team">
          {["", ...teamSides(data)].map(sd => <button key={sd || "none"} type="button" className={(isSide(data, p.side) ? p.side : "") === sd ? "sel" : ""} aria-pressed={(isSide(data, p.side) ? p.side : "") === sd}
            onClick={() => { const { side, ...rest } = p; setP(sd ? { ...rest, side: sd } : rest); }}>{sd || "None"}</button>)}
        </div>
        <div className="note" style={{ marginTop: 6 }}>Where picking a match's teams starts from. The coaches still choose every match.</div>
      </div>
    )}

    <div className="field" style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
      <label>Parents / guardians (coach only)</label>
      {p.guardians.map((g, i) => (
        <div key={i} style={{ background: "var(--soft)", borderRadius: 12, padding: 10, marginBottom: 8 }}>
          <div style={{ display: "flex", gap: 8, marginBottom: 6 }}>
            <input className="inp" style={{ flex: 1 }} value={g.name} placeholder={`Parent ${i + 1} name`} onChange={e => setG(i, { name: e.target.value })} />
            <button className="chip" onClick={() => delG(i)} style={{ flexShrink: 0 }}><Trash2 size={13} /></button>
          </div>
          <input className="inp" style={{ marginBottom: 6 }} value={g.mobile} placeholder="Mobile e.g. 0400 000 000" onChange={e => setG(i, { mobile: e.target.value })} />
          <input className="inp" value={g.email} placeholder="Email (used for parent login)" onChange={e => setG(i, { email: e.target.value })} />
        </div>
      ))}
      <button className="chip" onClick={addG}><Plus size={13} />Add a parent / guardian</button>
      <div className="note" style={{ marginTop: 6 }}>Record both parents so either can log in, and so coaches can WhatsApp, call or text them. Email is the parent login key.</div>
    </div>

    {me && <div className="field" style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
      <label htmlFor="pl-email">Player's own email (optional)</label>
      <input id="pl-email" className="inp" type="email" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false}
        value={p.email || ""} placeholder="Their own address, for their own login"
        aria-invalid={emailErr ? true : undefined} aria-describedby="pl-email-note"
        onChange={e => { setP({ ...p, email: e.target.value }); setEmailErr(""); }} />
      {emailErr && <div className="note" role="alert" style={{ color: "var(--red)", marginTop: 6 }}>{emailErr}</div>}
      <div className="note" id="pl-email-note" style={{ marginTop: 6 }}>For adult teams and older players. With it they sign in as themselves and reply for themselves. Leave it blank for a young player, whose parents reply for them. Only the coaches and this player's family can see it.</div>
    </div>}

    <div className="field" style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
      <label>Player type</label>
      <div className="seg">
        <button className={!p.guest ? "sel" : ""} onClick={() => setP({ ...p, guest: false })}>Regular squad</button>
        <button className={p.guest ? "sel" : ""} onClick={() => setP({ ...p, guest: true })}>Guest / temporary</button>
      </div>
    </div>
    {p.guest && <>
      <div className="row2">
        <div className="field"><label>Playing from</label><input className="inp" type="date" value={p.fromISO || ""} onChange={e => setP({ ...p, fromISO: e.target.value })} /></div>
        <div className="field"><label>Until</label><input className="inp" type="date" value={p.untilISO || ""} onChange={e => setP({ ...p, untilISO: e.target.value })} /></div>
      </div>
      <div className="note" style={{ marginTop: -6, marginBottom: 10 }}>Guests only appear in the squad, availability lists and duty pickers for games inside this window. Afterwards they drop out automatically (their goals stay in the history).</div>
    </>}
    <button className="btn" onClick={save}>Save player</button>
    {payload && <button className="btn danger" onClick={remove}>Remove player</button>}
  </>);
}

// Coach-only position ratings (0-5 per line, null = not rated) and a private
// note, saved through /api/player-coach. A rating shows at once; one save per
// player is out at a time, and ratings and a note changed meanwhile wait and
// go together next (lib/saveQueue.js), so an answer never puts back a rating
// tapped since. Only the last answer is shown; a failure puts back what the
// server last kept and says so. The note box is never rewritten while the
// coach is in it.
const RATING_LINES = ["GK", "DEF", "MID", "FWD"];
function RatingsCard({ player, patchLocal, queueFor }) {
  const coach = player.coach || {};
  const ratings = { GK: null, DEF: null, MID: null, FWD: null, ...(coach.ratings || {}) };
  const q = queueFor("coach:" + player.id, (body, signal, named) => fetchJson("/api/player-coach", { playerId: player.id, ...body }, { signal, named }), { merge: (older, newer) => ({ ...older, ...newer }) });
  // A note that was not kept lives on the queue (q.note), like the words of a
  // failure (see ParentsSeeCard), so the player's screen opened again still
  // has it in the box.
  const [note, setNote] = useState(() => q.note ?? coach.note ?? "");
  const [err, setErr] = useState(() => q.error || "");
  useEffect(() => { q.show = setErr; return () => { if (q.show === setErr) q.show = null; }; }, [q]);
  // The box is left as typed while the coach is in it, and while a note is
  // not kept (it goes with the next rating, or when the box is left again).
  const typing = useRef(false);
  const noteUnsaved = () => q.note !== undefined;
  useEffect(() => { if (!typing.current && !noteUnsaved()) setNote(coach.note || ""); }, [coach.note]); // eslint-disable-line react-hooks/exhaustive-deps
  const setCoach = (c) => patchLocal((d) => ({ ...d, players: (d.players || []).map((x) => x.id === player.id ? { ...x, coach: c } : x) }));
  const save = async (body, optimistic) => {
    q.error = null; setErr("");
    if (!q.pending()) q.kept = player.coach; // nothing out: what is shown is what is stored
    setCoach(optimistic);
    const r = await q.save(body);
    if (r.ok) q.kept = r.answer?.coach || { ...(q.kept || {}), ...r.value };
    if (r.ok && r.value.note !== undefined) q.note = undefined;
    if (r.newer) return;
    if (!r.ok && r.value.note !== undefined) q.note = r.value.note;
    setCoach(q.kept);
    if (!r.ok) { q.error = saveErrorText(r.error); q.show?.(q.error); }
  };
  const setRating = (k, n) => {
    const next = { ...ratings, [k]: ratings[k] === n ? 0 : n };
    // A note that was not kept goes with the rating, so it is never left looking saved.
    const withNote = noteUnsaved() ? { note: note.trim().slice(0, 400) } : {};
    save({ ratings: next, ...withNote }, { ...coach, ratings: next, ...withNote });
  };
  const saveNote = () => {
    const t = note.trim().slice(0, 400);
    // Back to the note the server has: nothing is unsaved any more.
    if (t === (coach.note || "")) { q.note = undefined; return; }
    save({ note: t }, { ...coach, note: t });
  };
  // Leaving the player while still in the box (some phones do not take focus
  // out of it first), or with a note not kept: the note is sent all the same,
  // through the page's queue.
  const leaveRef = useRef(null);
  leaveRef.current = () => { if (typing.current || noteUnsaved()) { typing.current = false; saveNote(); } };
  useEffect(() => () => leaveRef.current?.(), []);
  return (
    <div className="card notes">
      <div className="pl-head" style={{ marginBottom: 4 }}>
        <span className="label">Ratings</span>
        <span className="softbadge">Coaches only</span>
      </div>
      {RATING_LINES.map((k) => {
        const r = ratings[k];
        return (
          <div className="swrow" key={k}>
            <span style={{ width: 36, fontWeight: 800, fontSize: 12.5 }}>{k}</span>
            <div className="pips">
              {[1, 2, 3, 4, 5].map((n) => (
                <i key={n} role="button" tabIndex={0} aria-label={k + " " + n} aria-pressed={r === n}
                  className={r != null && r >= n ? "on" : ""}
                  onClick={() => setRating(k, n)}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setRating(k, n); } }} />
              ))}
            </div>
            <span className="note" style={{ width: 64, textAlign: "right", fontWeight: 700 }}>{r == null ? "Not rated" : r}</span>
          </div>
        );
      })}
      <div className="note" style={{ marginTop: 8 }}>0 to 5 for each line. Suggest never places a 0.</div>
      <div className="field" style={{ marginTop: 12, marginBottom: 0 }}>
        <label>Coach note</label>
        <textarea className="inp" rows={3} maxLength={400} value={note} aria-label="Coach note" style={{ resize: "vertical" }}
          placeholder={"Anything to remember about " + firstName(player.name)}
          onFocus={() => { typing.current = true; }}
          onChange={(e) => setNote(e.target.value)} onBlur={() => { typing.current = false; saveNote(); }} />
      </div>
      {err && <div className="note" style={{ color: "var(--red)", marginTop: 6 }}>{err}</div>}
    </div>
  );
}

// "Turns 8 on Fri, 24 July" when the dob carries a real year (the age at the
// next birthday), "Birthday Fri, 24 July" otherwise; null without a dob.
function birthdayText(dob, fromISO) {
  if (!dob || dob.length < 10) return null;
  const md = dob.slice(5, 10);
  let year = +fromISO.slice(0, 4);
  let iso = `${year}-${md}`;
  if (iso < fromISO) { year += 1; iso = `${year}-${md}`; }
  if (isNaN(new Date(iso + "T00:00:00"))) return null;
  const by = parseInt(dob.slice(0, 4), 10);
  return by > 1990 ? `Turns ${year - by} on ${bdayDate(iso)}` : `Birthday ${bdayDate(iso)}`;
}

// Player screen (S5, Direction C): pushed from a Squad row, a Goals row or a
// birthday row. Hero (number or photo, name, position tag, birthday, coach
// Edit), three tiles, the reply card for the next game, the Family card (coach
// and the child's own parent only — the server already strips other families'
// guardians, this mirrors it) or the privacy line, and the coach's Ratings card.
// The Family card also carries the player's own email when they have their
// own login, and a player signed in as themselves is asked "Are you playing?".
function PlayerScreen({ data, p, next, persist, patchLocal, isCoach, me, setModal, queueFor }) {
  const todayISO = isoLocal(new Date());
  const ownIds = ownPlayers(data, { isCoach, me }).map(x => x.id);
  const own = ownIds.includes(p.id);
  // The signed-in player looking at their own page.
  const self = !isCoach && selfIdsOf(me).includes(p.id);
  const canSeeContacts = isCoach || own;
  const canReply = !!next && (isCoach || own) && inSquad(data, next, p.id);
  // Photos still go through the whole-document write, which the server only
  // accepts from a coach — so parents don't get a button that would be refused.
  const canEditPhoto = isCoach;

  const played = data.fixtures.filter(f => f.status === "played");
  let goals = 0, assists = 0;
  played.forEach(f => {
    goals += (f.goals || []).filter(x => x.pid === p.id).reduce((s, x) => s + x.n, 0);
    assists += (f.assists || []).filter(x => x.pid === p.id).reduce((s, x) => s + x.n, 0);
  });
  // Games and minutes come from saved match records (written after full time).
  const season = data.fixtures.reduce((acc, f) => {
    const m = (f.record?.minutes || []).find((x) => x.pid === p.id);
    if (m && m.min > 0) { acc.games++; acc.min += m.min; }
    return acc;
  }, { games: 0, min: 0 });
  const minutes = Math.round(season.min);
  const inGoal = data.fixtures.filter(f => dutySlots(data, f, "gk").some((k) => f[k] === p.id)).length;
  const bday = birthdayText(p.dob, todayISO);
  const ended = p.guest && p.untilISO && todayISO > p.untilISO;

  const guardians = p.guardians && p.guardians.length
    ? p.guardians
    : (p.parentName || p.parentContact) ? [{ name: p.parentName, mobile: p.parentContact, email: (p.parentEmails || [])[0] }] : [];

  const savePhoto = async (file) => {
    if (!file) return;
    try {
      const photo = await downscaleImage(file, 320);
      persist({ ...data, players: data.players.map(x => x.id === p.id ? { ...x, photo } : x), isSample: false });
    } catch {}
  };
  const openReply = () => setModal({ type: "reply", payload: { fixture: next, playerId: p.id } });
  const first = firstName(p.name);

  return (<>
    <div className="card phero">
      {isCoach && <button className="mh-edit ph-edit" onClick={() => setModal({ type: "player", payload: p })}><Pencil size={13} />Edit</button>}
      {p.photo
        ? <div className="ph-photo"><img src={p.photo} alt="" />{p.number ? <span className="numbadge">{p.number}</span> : null}</div>
        : <div className="ph-num">{p.number || ""}</div>}
      <div className="ph-name">{playerFullName(p)}</div>
      {(p.position || bday || p.guest) && (
        <div className="ph-row">
          {p.position && <span className={"pos-pill lg pos-" + p.position}>{p.position}</span>}
          {p.guest && <span className={"guesttag" + (ended ? " ended" : "")}>{ended ? "Guest · ended" : "Guest"}</span>}
          {bday && <span className="ph-bday">{bday}</span>}
        </div>
      )}
      {canEditPhoto && (
        <label className="ghostlink ph-photo-btn">
          {p.photo ? "Change photo" : "Add photo"}
          <input type="file" accept="image/*" style={{ display: "none" }} onChange={e => savePhoto(e.target.files?.[0])} />
        </label>
      )}
    </div>

    <div className="ptiles-wrap">
      <div className="ptiles">
        {[[goals, "Goals"], [season.games, "Games"], [inGoal, "In goal"]].map(([v, k]) => (
          <div className="ptile" key={k}><div className="v">{v}</div><div className="k">{k}</div></div>
        ))}
      </div>
      {(assists > 0 || minutes > 0) && (
        <div className="pt-line">{assists} {assists === 1 ? "assist" : "assists"} · {minutes} {minutes === 1 ? "minute" : "minutes"}</div>
      )}
    </div>

    {canReply && (
      <div className="card preply">
        <div className="label">{[roundLabel(next), fmtDate(next.dateISO), next.time || ""].filter(Boolean).join(" · ")}</div>
        <GameBrief data={data} f={next} both when={false} plain />
        <div className="replyrows">
          <ReplyRow p={self ? { ...p, isSelf: true } : p} name={self ? "Are you playing?" : `Is ${first} playing?`} status={next.availability?.[p.id]?.status || null} onTap={openReply} />
        </div>
      </div>
    )}

    {canSeeContacts ? (
      <div className="card family">
        <div className="label">{guardians.length || !p.email ? "Family" : "Contact"}</div>
        {/* The player's own email: their own login (the server sends it only to coaches and the family). */}
        {p.email && (
          <div className="fam-row">
            <div className="fam-body">
              <div className="fam-name">{self ? "Your login" : `${first}'s own login`}</div>
              <a className="fam-mail" href={"mailto:" + p.email}>{p.email}</a>
            </div>
          </div>
        )}
        {guardians.length === 0 && !p.email && <div className="fam-empty">No family contacts yet.</div>}
        {guardians.map((gd, i) => (
          <div className="fam-row" key={i}>
            <div className="fam-body">
              <div className="fam-name">{gd.name || `Parent ${i + 1}`}</div>
              {gd.mobile && <div className="fam-phone">{gd.mobile}</div>}
              {gd.email && <a className="fam-mail" href={"mailto:" + gd.email}>{gd.email}</a>}
            </div>
            {gd.mobile && (
              <a className="wa-btn" href={`https://wa.me/${intlPhone(gd.mobile)}`} target="_blank" rel="noopener noreferrer"><MessageCircle size={15} />WhatsApp</a>
            )}
          </div>
        ))}
      </div>
    ) : (
      <div className="privacy">Contact details are only shown to the family and the coaches.</div>
    )}

    {isCoach && <RatingsCard player={p} patchLocal={patchLocal} queueFor={queueFor} />}
  </>);
}

function ImportSheet({ data, persist, close }) {
  const [txt, setTxt] = useState("");
  const parse = () => {
    const lines = txt.split("\n").map(l => l.trim()).filter(Boolean);
    const start = data.fixtures.length;
    const add = lines.map((l, i) => ({
      id: uid(), round: start + i + 1, dateISO: "", time: "09:00",
      opponent: l.replace(/\s+vs\s+/i, " ").slice(0, 60), venue: "", homeAway: "H",
      status: "upcoming", us: null, them: null, fruit: "", gk: "", goals: [], assists: [], notes: "Imported — tidy up", manual: true
    }));
    persist({ ...data, fixtures: [...data.fixtures, ...add], isSample: false }); close();
  };
  return (<>
    <SheetHead title="Paste from Squadi" close={close} />
    <div className="note" style={{ marginBottom: 12 }}>
      Squadi can't feed in live, but you can copy your fixture list from the Squadi page and paste it below — one match per line. Each line becomes a draft fixture you then tap to add dates, venue and scores. Rough by design; tidy each up afterwards.
    </div>
    <div className="field"><textarea className="inp" rows={7} placeholder={"Round 5 vs City\nRound 6 vs Strikers\n..."} value={txt} onChange={e => setTxt(e.target.value)} /></div>
    <button className="btn" onClick={parse} disabled={!txt.trim()}>Create draft fixtures</button>
  </>);
}

function PlayersImportSheet({ data, persist, close }) {
  const [txt, setTxt] = useState("");
  const [fileName, setFileName] = useState("");
  const [fileErr, setFileErr] = useState("");
  // Parsing (Majestri CSV / Excel copy / simple list) lives in lib/majestri.js,
  // shared with the /admin team wizard's import step.
  const { isMajestri, players: parsed, staff: parsedStaff } = useMemo(() => parsePlayerImport(txt), [txt]);
  // Anyone already in the squad is updated (blank last name, birthday, family
  // details), never added twice — so the same list can be imported again.
  const merged = useMemo(() => mergeImportedPlayers(data.players, parsed), [data.players, parsed]);
  const nAdd = merged.added.length, nUpd = merged.updated.length;
  const plural = (n) => `${n} player${n === 1 ? "" : "s"}`;
  // The file's coach and manager rows, folded into the team's staff list the
  // same way: nobody twice, nothing already there replaced. They come across
  // unless the coach says not to, and each is read back first, because a
  // staff member with an email can sign in and edit the team.
  const [withStaff, setWithStaff] = useState(true);
  const staffMerged = useMemo(() => mergeImportedStaff(getStaff(data.team), parsedStaff), [data.team, parsedStaff]);
  const sAdd = withStaff ? staffMerged.added.length : 0, sUpd = withStaff ? staffMerged.updated.length : 0;
  const staffChanging = sAdd + sUpd > 0;
  // What happens to one person on the file's staff rows, in a line.
  const staffLine = (who) => {
    // Matched to a row typed another way ("Pat" for Pat Lane): say which, so a wrong match is seen.
    const already = `Already on the staff${who.listedAs ? ` as ${who.listedAs}` : ""}.`;
    return who.change === "add"
      ? (who.login ? `Will be added, and can sign in as ${who.email}.` : "Will be added. No email for them in the file, so no login yet.")
      : who.change === "update"
      ? (who.login ? `${already} Adding their email, ${who.email}, so they can sign in.` : `${already} Filling in their missing details.`)
      : already;
  };

  // Upload: the chosen file's text goes into the same box a paste does, so one
  // parser and one preview serve both.
  const onFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // so the same file can be chosen again
    if (!file) return;
    setFileErr("");
    const reader = new FileReader();
    reader.onload = () => { setTxt(String(reader.result || "")); setFileName(file.name); };
    reader.onerror = () => { setFileName(""); setFileErr("Couldn't read that file. Try again, or paste the list instead."); };
    reader.readAsText(file);
  };

  const save = () => {
    if (!nAdd && !nUpd && !staffChanging) return;
    // One save for the whole import: the squad, and the staff list when it changes.
    persist({ ...data, players: merged.players, ...(staffChanging ? { team: { ...data.team, staff: staffMerged.staff } } : {}), isSample: false });
    close();
  };
  // With staff coming across the button names both halves ("Update 19 players, add 2 staff").
  const playersPart = nAdd && nUpd ? `add ${nAdd} and update ${nUpd} players` : nUpd ? `update ${plural(nUpd)}` : nAdd ? `add ${plural(nAdd)}` : "";
  const staffPart = sAdd && sUpd ? `add ${sAdd} and update ${sUpd} staff` : sUpd ? `update ${sUpd} staff` : sAdd ? `add ${sAdd} staff` : "";
  const both = [playersPart, staffPart].filter(Boolean).join(", ");
  const action = staffPart ? both[0].toUpperCase() + both.slice(1)
    : nAdd && nUpd ? `Add ${nAdd} and update ${nUpd}`
    : nUpd ? `Update ${plural(nUpd)}`
    : nAdd ? `Add ${plural(nAdd)}`
    : parsed.length || parsedStaff.length ? "Nothing to change" : "Add players";

  return (<>
    <SheetHead title="Import player list" close={close} />
    <label className="filebtn">
      <Upload size={16} aria-hidden="true" />{fileName ? "Choose a different file" : "Upload CSV"}
      <input type="file" accept={PLAYER_FILE_ACCEPT} onChange={onFile} />
    </label>
    {fileName && <div className="note" style={{ marginBottom: 10 }}>Loaded <b>{fileName}</b></div>}
    {fileErr && <div className="note" role="alert" style={{ color: "var(--red)", marginBottom: 10 }}>{fileErr}</div>}
    <div className="note" style={{ marginBottom: 12 }}>
      <b>Majestri:</b> upload the team contact list CSV, or paste it below (from the file, or straight out of <b>Excel</b>, with or without the header row). It's detected automatically. Parents' names, emails and mobiles come across, and mobiles get their leading 0 restored. Coach and manager rows are offered as the team's staff, and you choose whether they come in. Medical fields are skipped.<br /><br />
      <b>Or a simple list</b>, one player per line: <b>Name, number, position, parent, parent mobile, birthday</b> (position GK/DEF/MID/FWD; birthday dd/mm/yyyy; only the name is required).<br /><br />
      Players already in the squad are updated, not added twice.
    </div>
    <div className="field">
      <textarea className="inp" rows={8} aria-label="Player list" value={txt} onChange={e => setTxt(e.target.value)}
        placeholder={"Or paste the list here:\nSpencer, 6, MID, Damien, 0400 000 000, 12/03/2018"} />
    </div>
    {txt.trim() && (
      <div className="note" role="status" style={{ marginBottom: 10 }}>
        {isMajestri && <div><b>Majestri export detected.</b></div>}
        {parsed.length === 0 ? (parsedStaff.length === 0 && <div>Nothing readable yet. Check the format.</div>) : (<>
          {nAdd > 0 && <div>Ready to add <b>{nAdd}</b>: {merged.added.join(", ")}</div>}
          {nUpd > 0 && <div>Filling in missing details for <b>{nUpd}</b> already in the squad: {merged.updated.join(", ")}</div>}
          {merged.unchanged > 0 && <div>{merged.unchanged} already up to date.</div>}
        </>)}
      </div>
    )}
    {parsedStaff.length > 0 && (
      <div className="imp-staff" role="group" aria-label="Staff in this file">
        <div className="swrow" style={{ borderBottom: "none", paddingTop: 0, alignItems: "flex-start" }}>
          <span style={{ flex: 1, fontSize: 13 }}>
            <b>{parsedStaff.length}</b> {parsedStaff.length === 1 ? "staff member" : "staff"} in this file. Bring them in as the team's staff.
          </span>
          <Switch on={withStaff} label="Bring in the staff from this file" onClick={() => setWithStaff(!withStaff)} />
        </div>
        {withStaff && staffMerged.people.map((who, i) => (
          <div className="imp-row" key={i}>
            <span><b>{who.name}</b> · {who.role}<br />{staffLine(who)}</span>
          </div>
        ))}
        {withStaff && staffMerged.logins.length > 0 && (
          <div className="note imp-staffnote">Staff who can sign in can edit this team: fixtures, scores, the squad and its settings. Check each address is theirs.</div>
        )}
        {!withStaff && <div className="note imp-staffnote">The staff list is left as it is.</div>}
      </div>
    )}
    <button className="btn" onClick={save} disabled={!nAdd && !nUpd && !staffChanging}>{action}</button>
  </>);
}

// A one-off import of the season's results (lib/resultsImport.js), for a
// draw that keeps none: one game per line, the round and the score, ours
// first, or that it was rained out. Every line is read back against the
// season game of its round before anything is saved, and only a game with no
// score yet takes one: a score already entered is never changed.
function ResultsImportSheet({ data, persist, showToast, close }) {
  const [txt, setTxt] = useState("");
  const [saving, setSaving] = useState(false);
  const plan = useMemo(() => planResults(data, txt), [data, txt]);
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const scores = plan.filter((p) => p.action === "score").length;
  const offs = plan.filter((p) => p.action === "off").length;
  const saves = [scores && count(scores, "score", "scores"), offs && count(offs, "rained-out game", "rained-out games")].filter(Boolean).join(" and ");
  const save = async () => {
    if (!saves || saving) return;
    setSaving(true);
    const ok = await persist(applyResults(data, plan));
    setSaving(false);
    if (ok) { showToast?.(`Saved ${saves}`); close(); }
  };
  const where = (g) => [roundLabel(g) || `Round ${g.round}`, g.dateISO && fmtDate(g.dateISO), `${g.homeAway === "A" ? "at" : "vs"} ${g.opponent}`].filter(Boolean).join(" · ");
  return (<>
    <SheetHead title="Import results" close={close} />
    <div className="note" style={{ marginBottom: 12 }}>
      For a season whose draw keeps no scores. Paste one game per line: the round and the score, <b>ours first</b>, or that it was rained out. For example <b>R1 4-6</b> or <b>R6 rained out</b>. The opponent's name can stay on the line: it is checked against the game. Only a game with no score yet takes one.
    </div>
    <div className="field">
      <textarea className="inp" rows={7} aria-label="Results list" value={txt} onChange={e => setTxt(e.target.value)} placeholder={"R1 4-6\nR2 1-5\nR6 rained out"} />
    </div>
    {plan.length > 0 && (
      <div className="ri-list" role="list" aria-label="What each line will do">
        {plan.map((p, i) => (
          <div key={i} role="listitem" className={"ri-row " + p.action}>
            <div className="ri-main">{p.game ? where(p.game) : p.line.text}</div>
            <div className="ri-note">{p.note}</div>
          </div>
        ))}
      </div>
    )}
    <button className="btn" onClick={save} disabled={!saves || saving}>{saving ? "Saving…" : saves ? `Save ${saves}` : "Nothing to save"}</button>
  </>);
}

// Bulk import of training sessions and games (lib/scheduleImport.js): upload
// a CSV or paste a list, see exactly what was understood, then save. Opened
// from Calendar ("Import training") and Results ("Import games"); either way
// a file's own Type column can carry both. Dates outside the team's season
// would be saved but not shown, so the sheet offers to widen the season to
// fit them (a separate, narrow write). Each import is stamped on what it
// added, and listed under "Earlier imports" so a wrong file can be taken back
// in one go rather than a session at a time.
function ScheduleImportSheet({ data, persist, patchLocal, payload, showToast, close }) {
  const named = useContext(PageNamed);
  const [mode, setMode] = useState(payload?.mode === "games" ? "games" : "training");
  const [txt, setTxt] = useState("");
  const [fileName, setFileName] = useState("");
  const [fileErr, setFileErr] = useState("");
  const [picked, setPicked] = useState([]); // teams / groups chosen, when the file names several
  const [extend, setExtend] = useState(true);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(""); // the earlier import being confirmed for removal

  const parsed = useMemo(() => parseScheduleImport(txt, { mode }), [txt, mode]);
  const manyGroups = parsed.groups.length > 1;
  const chosen = useMemo(() => (manyGroups ? onlyGroups(parsed, picked) : parsed), [parsed, manyGroups, picked]);

  // Every date the chosen rows touch, to compare with the team's season: the
  // ones already on the calendar count too, since they are hidden just the same.
  const season = teamSeason(data.team);
  const all = scheduleSpan([...chosen.sessions, ...chosen.fixtures]);
  const outside = all.spans.filter(([a, b]) => a < season.startISO || b > season.endISO).length;
  const wider = outside ? sanitizeSeason({ startISO: all.first < season.startISO ? all.first : season.startISO, endISO: all.last > season.endISO ? all.last : season.endISO }) : null;
  const extending = !!wider && extend;
  const merged = useMemo(() => mergeSchedule(data, chosen, { season: extending ? wider : season }),
    [data, chosen, extending, wider?.startISO, wider?.endISO, season.startISO, season.endISO]); // eslint-disable-line react-hooks/exhaustive-deps

  const nS = merged.addedSessions.length, nG = merged.addedFixtures.length;
  const already = merged.unchanged + merged.covered;
  const changes = nS + nG + merged.updated > 0;
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const adding = [nS && count(nS, "session", "sessions"), nG && count(nG, "game", "games")].filter(Boolean).join(" and ");
  // With nothing new, the button can still widen the season for what is there.
  const action = adding ? `Add ${adding}` : merged.updated ? `Update ${merged.updated}` : extending ? "Extend the season"
    : (chosen.sessions.length + chosen.fixtures.length ? "Nothing to add" : (mode === "games" ? "Add games" : "Add sessions"));
  const canSave = !saving && (changes || extending);
  const added = scheduleSpan([...merged.addedSessions, ...merged.addedFixtures]);
  // One line showing how an item was read, so dates and times can be checked.
  const describe = (x) => [fmtDate(x.dateISO || x.startISO), "opponent" in x ? `${x.time || "Time TBC"} vs ${x.opponent}` : `${x.recur === "weekly" ? "weekly, " : ""}${timeWindow(x) || "Time TBC"}`, x.venue || x.location].filter(Boolean).join(" · ");
  const sample = [...merged.addedSessions, ...merged.addedFixtures][0];

  const onFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setFileErr("");
    const reader = new FileReader();
    reader.onload = () => { setTxt(String(reader.result || "")); setFileName(file.name); setPicked([]); };
    reader.onerror = () => { setFileName(""); setFileErr("Couldn't read that file. Try again, or paste the list instead."); };
    reader.readAsText(file);
  };

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    const now = new Date();
    const lists = stampImport(merged, `${isoLocal(now)}T${now.toTimeString().slice(0, 8)}`);
    const ok = changes ? await persist({ ...data, ...lists, isSample: false }) : true;
    if (ok && extending) {
      const prev = data.team.season;
      teamPatch(patchLocal, { season: wider });
      try {
        const res = await fetchJson("/api/team-settings", { season: wider }, { named });
        if (res?.team && "season" in res.team) teamPatch(patchLocal, { season: res.team.season });
      } catch (e) {
        teamPatch(patchLocal, { season: prev });
        showToast?.(changes ? "Added. The season could not be changed: set it in Team settings." : "The season could not be changed: set it in Team settings.");
      }
    }
    setSaving(false);
    close();
  };

  // Earlier imports still on the lists, each removable as a whole.
  const batches = importBatches(data);
  const batchText = (b) => [b.sessions && count(b.sessions, "session", "sessions"), b.games && count(b.games, "game", "games")].filter(Boolean).join(" and ");
  const batchWhen = (b) => `${fmtDate(b.stamp.slice(0, 10))}, ${b.stamp.slice(11, 16)}`; // the stamp is local time
  const takeBack = async (b) => {
    if (saving) return;
    setSaving(true);
    const ok = await persist({ ...data, ...removeImport(data, b.stamp) });
    setSaving(false);
    setRemoving("");
    if (ok) showToast?.(`Removed ${batchText(b)}`);
  };

  const games = mode === "games";
  return (<>
    <SheetHead title={games ? "Import games" : "Import training"} close={close} />
    <div className="wi-seg" style={{ marginBottom: 12 }}>
      <button className={!games ? "on" : ""} aria-pressed={!games} onClick={() => setMode("training")}>Training</button>
      <button className={games ? "on" : ""} aria-pressed={games} onClick={() => setMode("games")}>Games</button>
    </div>
    <label className="filebtn">
      <Upload size={16} aria-hidden="true" />{fileName ? "Choose a different file" : "Upload CSV"}
      <input type="file" accept={PLAYER_FILE_ACCEPT} onChange={onFile} />
    </label>
    {fileName && <div className="note" style={{ marginBottom: 10 }}>Loaded <b>{fileName}</b></div>}
    {fileErr && <div className="note" role="alert" style={{ color: "var(--red)", marginBottom: 10 }}>{fileErr}</div>}
    <div className="note" style={{ marginBottom: 12 }}>
      {games
        ? <>Upload a CSV with <b>Date, Time, Opponent, Home or away, Venue</b> and <b>Round</b> columns, or paste one game per line in that order. A <b>Score</b> column (3-1) marks a game as played. Dates are day first (14/02/2027). A game already on the list is not added twice.</>
        : <>Upload a CSV with <b>Date, Start, Finish, Title, Venue</b> and <b>Notes</b> columns, or paste one session per line: date, start, finish, venue. An XPS import file works as it is. Dates are day first (12/01/2027). A session already on the calendar is not added twice.</>}
      <button type="button" className="ghostlink" style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 0 0", minHeight: 32 }}
        onClick={() => downloadText(games ? "games-template.csv" : "training-template.csv", scheduleTemplate(mode), "text/csv;charset=utf-8")}>
        <Download size={13} aria-hidden="true" />Download a template
      </button>
    </div>
    <div className="field">
      <textarea className="inp" rows={fileName ? 3 : 6} aria-label={games ? "Games list" : "Training list"} value={txt} onChange={e => { setTxt(e.target.value); setPicked([]); }}
        placeholder={games ? "Or paste the list here:\n14/02/2027, 9:00am, City, Home, Home Ground, 1" : "Or paste the list here:\n12/01/2027, 5:00pm, 6:00pm, Home Ground"} />
    </div>
    {manyGroups && (
      <div className="field">
        <label>This file covers {parsed.groups.length} teams. Import which?</label>
        <div className="chips">
          {parsed.groups.map((g) => {
            const on = picked.includes(g);
            return <button key={g} type="button" className={"ds-chip" + (on ? " on" : "")} aria-pressed={on} onClick={() => setPicked(on ? picked.filter((x) => x !== g) : [...picked, g])}>{g}</button>;
          })}
        </div>
      </div>
    )}
    {txt.trim() && !saving && (
      <div className="note" role="status" style={{ marginBottom: 10 }}>
        {parsed.sessions.length + parsed.fixtures.length === 0 && parsed.problems.length === 0 && <div>Nothing readable yet. Check the format.</div>}
        {manyGroups && picked.length === 0 && <div>Choose a team above.</div>}
        {nS > 0 && <div>Ready to add <b>{count(nS, "session", "sessions")}</b></div>}
        {nG > 0 && <div>Ready to add <b>{count(nG, "game", "games")}</b></div>}
        {nS + nG > 0 && <div>{added.first === added.last ? `${fmtDate(added.first)} ${added.first.slice(0, 4)}` : seasonRange({ startISO: added.first, endISO: added.last })}</div>}
        {sample && <div>First one: {describe(sample)}</div>}
        {merged.updated > 0 && <div>Filling in missing details on <b>{merged.updated}</b> already there.</div>}
        {already > 0 && <div>{already} already on the calendar.</div>}
        {parsed.problems.length > 0 && <div style={{ color: "var(--red)" }}>
          {count(parsed.problems.length, "row", "rows")} skipped: {parsed.problems.slice(0, 3).map((p) => `row ${p.row} has ${p.reason}`).join("; ")}{parsed.problems.length > 3 ? "; and more" : ""}.
        </div>}
      </div>
    )}
    {outside > 0 && (wider ? (
      <div className="swrow" style={{ borderBottom: "none", paddingTop: 0, alignItems: "flex-start" }}>
        <span style={{ flex: 1, fontSize: 13 }}>
          <b>{outside}</b> {outside === 1 ? "is" : "are"} outside this team's season ({seasonRange(season)}). Extend the season to {seasonRange(wider)} so {outside === 1 ? "it shows" : "they show"} on the calendar.
        </span>
        <Switch on={extend} label="Extend the season to fit" onClick={() => setExtend(!extend)} />
      </div>
    ) : (
      <div className="note" style={{ marginBottom: 10 }}>
        <b>{outside}</b> {outside === 1 ? "is" : "are"} outside this team's season ({seasonRange(season)}) and too far from it to extend here. {outside === 1 ? "It is" : "They are"} saved, but the calendar only shows months inside the season: change it in Team settings.
      </div>
    ))}
    <button className="btn" onClick={save} disabled={!canSave}>{saving ? "Saving…" : action}</button>
    {batches.length > 0 && (
      <div className="imp-past">
        <div className="label">Earlier imports</div>
        {batches.map((b) => (removing === b.stamp ? (
          <div className="imp-row" key={b.stamp}>
            <span>Remove {batchText(b)}, and any replies to them?</span>
            <button type="button" className="ghostlink" disabled={saving} onClick={() => takeBack(b)}>Remove</button>
            <button type="button" className="ghostlink quiet" disabled={saving} onClick={() => setRemoving("")}>Keep</button>
          </div>
        ) : (
          <div className="imp-row" key={b.stamp}>
            <span>{batchWhen(b)} · {batchText(b)}{b.played ? ` (${count(b.played, "played game stays", "played games stay")})` : ""}</span>
            <button type="button" className="ghostlink" aria-label={`Remove the import of ${batchText(b)} made ${batchWhen(b)}`} disabled={saving} onClick={() => setRemoving(b.stamp)}>Remove</button>
          </div>
        )))}
      </div>
    )}
  </>);
}

function ResetSheet({ data, persist, close }) {
  return (<>
    <SheetHead title="Start fresh?" close={close} />
    <div className="note" style={{ marginBottom: 16 }}>This wipes all players, fixtures, training and duties for everyone using this dashboard and gives you an empty team to set up. This can't be undone.</div>
    <button className="btn danger" onClick={() => { persist({ ...(Number.isInteger(data._rev) ? { _rev: data._rev } : {}), team: { ...data.team, name: "Your Team Name" }, players: [], fixtures: [], sessions: [], isSample: false }); close(); }}>Yes, clear everything</button>
    <button className="btn ghost" style={{ marginTop: 8 }} onClick={close}>Cancel</button>
  </>);
}

function SessionSheet({ data, persist, patchLocal, showToast, payload, occ, isCoach, me, setModal, onOpen, openMatch, close }) {
  const named = useContext(PageNamed);
  // Read the session live from data so a reply sent from here shows at once.
  const s = (data.sessions || []).find(x => x.id === payload.id) || payload;
  const showISO = occ || s.dateISO;
  const carnival = isCarnival(s);
  const Icon = carnival ? Medal : s.kind === "event" ? Star : Dumbbell;
  // The carnival's games: its linked fixtures (tappable → Match detail), or an
  // old hand-typed list read-only.
  const games = carnival ? carnivalGameRows(s, data) : [];
  // Deleting a carnival unlinks its games: they become normal fixtures.
  const del = () => {
    const unlink = ({ carnivalId, ...f }) => f;
    const fixtures = carnival ? (data.fixtures || []).map(f => (f.carnivalId === s.id ? unlink(f) : f)) : data.fixtures;
    persist({ ...data, fixtures, sessions: (data.sessions || []).filter(x => x.id !== s.id), isSample: false }); close();
  };

  // Attendance is stored per occurrence: s.availability[occurrenceISO][playerId]
  // = { status, reason, by, at }. This card mirrors Match detail's Who's in:
  // counts, the parent's own-child reply rows, and the full list on Who's in.
  const past = !!showISO && showISO < isoLocal(new Date());
  const avail = (s.availability && s.availability[showISO]) || {};
  const own = ownPlayers(data, { isCoach, me }).filter(p => activeOn(p, showISO));
  const aplayers = data.players.filter(p => activeOn(p, showISO));
  const counts = replyCounts(data.players, avail, showISO);
  const self = { type: "session", payload: s, occ };
  const openReply = (p) => setModal({ type: "reply", payload: { kind: "session", session: s, occ: showISO, playerId: p.id, returnTo: self } });
  const seeAll = () => { close(); onOpen("whosin", { kind: "session", sessionId: s.id, occ: showISO }); };
  return (<>
    <SheetHead title={s.title} close={close} />
    <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
      <div className="ic" style={{ width: 40, height: 40, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center", background: carnival ? "var(--red-tint)" : s.kind === "event" ? "#e6f0ff" : "#fff1da", color: carnival ? "var(--red-strong)" : s.kind === "event" ? "#2563a8" : "var(--amber)" }}><Icon size={19} /></div>
      <span className={"kpill " + (s.kind || "training")}>{carnival ? "Carnival" : s.kind === "event" ? "Activity" : "Training"}</span>
    </div>

    <div className="card" style={{ marginTop: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 10 }}><CalendarDays size={15} color="var(--pitch)" /><b>{fmtDate(showISO)}</b></div>
      <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 10 }}><Clock size={15} color="var(--pitch)" />{s.time}{s.endTime ? ` – ${s.endTime}` : ""}</div>
      <div style={{ display: "flex", alignItems: "center", gap: 9 }}><MapPin size={15} color="var(--pitch)" />{s.location
        ? <a href={placeUrl(s.location, s.mapUrl)} target="_blank" rel="noopener noreferrer" style={{ color: "var(--pitch)", fontWeight: 700, textDecoration: "underline" }}>{s.location}</a>
        : "—"}</div>
      {s.recur === "weekly" && (
        <div className="recur-line"><Repeat size={14} />Every {FULLDAYS[s.weekday]} during the season</div>
      )}
    </div>

    {s.notes && <div className="card"><div className="label" style={{ marginBottom: 6 }}>Notes</div><div className="note" style={{ fontSize: 13.5 }}>{s.notes}</div></div>}

    {carnival && (
      <div className="card cv-games">
        <div className="label">Games</div>
        {games.length === 0 && <div className="cv-empty">{isCoach ? "No games linked yet. Add each game under Results and choose this carnival." : "The game schedule hasn't been published yet."}</div>}
        {games.map(g => {
          const f = g.fixture, st = f ? fixtureState(f) : null;
          const tap = f ? () => { close(); openMatch(f); } : null;
          const right = st?.cancelled ? <span className="mstate">Canc</span>
            : st?.scored ? <span className={"mscore " + st.result}>{f.us}–{f.them}</span>
            : pitchLabel(g.pitch) ? <span className="cv-pitch">{pitchLabel(g.pitch)}</span> : null;
          return (
            <div className="cv-game" key={g.id || g.time + g.opponent} role={tap ? "button" : undefined} tabIndex={tap ? 0 : undefined}
              onClick={tap || undefined} onKeyDown={tap ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); tap(); } } : undefined}>
              <span className="cv-time">{g.time || "TBC"}</span>
              <OppCrest name={g.opponent} logo={f?.opponentLogo} crest={f?.opponentCrest} className="cv-crest" discClass="cv-crest ph" />
              <span className="cv-opp">{g.opponent}</span>
              {right}
            </div>
          );
        })}
      </div>
    )}

    {/* The session plan (coach only), for a training with a date: not an activity or a carnival. */}
    {isCoach && showISO && !carnival && (s.kind || "training") === "training" && teamFeatures(data.team).sessionPlans && (
      <SessionPlanCard {...{ data, s, occ: showISO, named, setModal, patchLocal, showToast }} />
    )}

    {/* The Unity Cup, on the same kind of training: the coach's, and to look
        at for parents and players once the coach has switched that on and
        there are games to show. */}
    {showISO && !carnival && (s.kind || "training") === "training" && (isCoach ? teamFeatures(data.team).unityTrophy : parentsSeeUnity(data.team) && unityDays(data).length > 0) && (
      <UnityCard {...{ data, s, occ: showISO, setModal, readOnly: !isCoach }} />
    )}

    {showISO && aplayers.length > 0 && (
      <div className="card whosin">
        <div className="wi-head">
          <span className="label">{past ? "Attendance" : (s.kind === "event" || carnival) ? "Who's coming?" : "Who's training?"}</span>
          <span className="wi-count">{counts.in} in · {counts.out} out · {counts.nr} no reply</span>
        </div>
        {!past && own.length > 0 && (
          <div className="replyrows">
            {own.map(p => <ReplyRow key={p.id} p={p} status={avail[p.id]?.status || null} onTap={() => openReply(p)} />)}
          </div>
        )}
        <button className="softbtn" onClick={seeAll}>See everyone's replies</button>
      </div>
    )}


    {isCoach && (
      <div className="row2" style={{ marginTop: 14 }}>
        <button className="btn ghost" onClick={() => setModal({ type: "sessionEdit", payload: s })}>Edit</button>
        <button className="btn danger" onClick={del}>Delete</button>
      </div>
    )}
  </>);
}

function SessionEditSheet({ data, persist, payload, close }) {
  // Blank From/Until means "the whole season": the team's window bounds every weekly session.
  const blank = { id: uid(), title: "Training", kind: "training", recur: "weekly", weekday: 2, startISO: "", untilISO: "", dateISO: "", time: "17:30", endTime: "19:00", location: "", mapUrl: "", notes: "" };
  const [s, setS] = useState(payload ? { ...blank, ...payload } : blank);
  const carnival = isCarnival(s);
  // Default titles follow the kind until the coach types their own.
  const DEFAULT_TITLES = ["Training", "Team event", "Carnival"];
  const retitle = (title) => (DEFAULT_TITLES.includes(s.title) ? title : s.title);
  const setKind = (kind) => {
    if (kind === "carnival") setS({ ...s, kind, recur: "once", title: retitle("Carnival"), time: "08:00", endTime: "14:00" });
    else setS({ ...s, kind, title: retitle(kind === "training" ? "Training" : "Team event") });
  };
  // A carnival's games are fixtures linked from the fixture editor (Part of a
  // carnival), so nothing about them is edited here. An old hand-typed `games`
  // list on an existing carnival passes through untouched (it still shows
  // until games are linked); a new carnival never gets one.
  const save = () => {
    // A Google Maps link is kept only when it is one (lib/dashboardData.js mapLink).
    const base = { ...s, mapUrl: mapLink(s.mapUrl) };
    if (!base.mapUrl) delete base.mapUrl;
    const out = carnival ? { ...base, recur: "once" } : base;
    const exists = (data.sessions || []).some(x => x.id === out.id);
    const sessions = exists ? data.sessions.map(x => x.id === out.id ? out : x) : [...(data.sessions || []), out];
    persist({ ...data, sessions, isSample: false }); close();
  };
  const season = teamSeason(data.team);
  const MIN = season.startISO, MAX = season.endISO;
  return (<>
    <SheetHead title={payload ? (carnival ? "Edit carnival" : "Edit activity") : "Add training / activity"} close={close} />
    <div className="field"><label>Type</label>
      <div className="seg">
        <button className={s.kind === "training" ? "sel" : ""} onClick={() => setKind("training")}>Training</button>
        <button className={s.kind === "event" ? "sel" : ""} onClick={() => setKind("event")}>Activity / event</button>
        <button className={carnival ? "sel" : ""} onClick={() => setKind("carnival")}>Carnival</button>
      </div>
    </div>
    <div className="field"><label>Title</label><input className="inp" value={s.title} onChange={e => setS({ ...s, title: e.target.value })} /></div>
    {/* A carnival can fall outside the season (pre-season, end-of-season), so its date isn't bound to the window. */}
    {carnival && <div className="field"><label>Date</label><input className="inp" type="date" aria-label="Carnival date" value={s.dateISO} onChange={e => setS({ ...s, dateISO: e.target.value })} /></div>}
    <div className="field"><label>Location</label><input className="inp" value={s.location} onChange={e => setS({ ...s, location: e.target.value })} /></div>
    <div className="field"><label>Google Maps link (optional)</label>
      <input className="inp" type="url" inputMode="url" placeholder="https://maps.app.goo.gl/…" aria-label="Google Maps link"
        value={s.mapUrl || ""} onChange={e => setS({ ...s, mapUrl: e.target.value })} />
    </div>
    {String(s.mapUrl || "").trim() && !mapLink(s.mapUrl)
      ? <div className="note bad" style={{ marginTop: -4, marginBottom: 12 }}>That isn't a Google Maps link. In Google Maps, open the place, tap Share and copy the link.</div>
      : <div className="note" style={{ marginTop: -4, marginBottom: 12 }}>{s.location.trim() ? `Tapping "${s.location.trim()}" opens ${mapLink(s.mapUrl) ? "this link" : "a Google Maps search for it"}.` : "Paste the place's link from Google Maps (Share → Copy link) so parents land on the right ground."}</div>}
    <div className="row2">
      <div className="field"><label>Start time</label><input className="inp" type="time" value={s.time} onChange={e => setS({ ...s, time: e.target.value })} /></div>
      <div className="field"><label>End time</label><input className="inp" type="time" value={s.endTime} onChange={e => setS({ ...s, endTime: e.target.value })} /></div>
    </div>

    {carnival && (
      <div className="note" style={{ marginTop: -4, marginBottom: 12 }}>Add the day's games under Results and choose this carnival in each one — they show here and in Results, tagged with the carnival. Parents can reply and block out the day before the schedule is out.</div>
    )}

    {!carnival && (
      <div className="field"><label>Repeats</label>
        <div className="seg">
          <button className={s.recur === "once" ? "sel" : ""} onClick={() => setS({ ...s, recur: "once" })}>One-off</button>
          <button className={s.recur === "weekly" ? "sel" : ""} onClick={() => setS({ ...s, recur: "weekly" })}>Weekly</button>
        </div>
      </div>
    )}

    {carnival ? null : s.recur === "once" ? (
      <div className="field"><label>Date</label><input className="inp" type="date" min={MIN} max={MAX} value={s.dateISO} onChange={e => setS({ ...s, dateISO: e.target.value })} /></div>
    ) : (<>
      <div className="field"><label>Day of week</label>
        <select className="inp" value={s.weekday} onChange={e => setS({ ...s, weekday: +e.target.value })}>
          {[1, 2, 3, 4, 5, 6, 0].map(w => <option key={w} value={w}>{FULLDAYS[w]}</option>)}
        </select>
      </div>
      <div className="row2">
        <div className="field"><label>From</label><input className="inp" type="date" min={MIN} max={MAX} value={s.startISO} onChange={e => setS({ ...s, startISO: e.target.value })} /></div>
        <div className="field"><label>Until</label><input className="inp" type="date" min={MIN} max={MAX} value={s.untilISO} onChange={e => setS({ ...s, untilISO: e.target.value })} /></div>
      </div>
      <div className="note" style={{ marginTop: -4, marginBottom: 12 }}>Shows on every {FULLDAYS[s.weekday]} between these dates — leave them blank for the whole {seasonLabel(season)} season.</div>
    </>)}

    <div className="field"><label>Notes (optional)</label><textarea className="inp" rows={2} value={s.notes} onChange={e => setS({ ...s, notes: e.target.value })} /></div>
    <button className="btn" onClick={save}>Save</button>
  </>);
}
