// One AI change at a time per team. Every write to a team is "read the
// document, change it, save it whole" (lib/store.js), with nothing to stop two
// of them overlapping, and an assistant asked to "mark Sam and Mia out for all
// four trainings" may fire eight tool calls at once. So each write a tool makes
// runs under a short per-team lock (lib/store.js takeLock), and a call that
// finds it taken waits its turn, briefly, instead of losing someone's change.
// A browser saving at the same moment is no safer than it was before.
import { takeLock, dropLock } from "@/lib/store";

const LOCK = "mcp";
const HOLD_SECONDS = 20;     // a crashed holder frees it by itself after this
const WAIT_MS = 8000;        // how long a call waits for its turn
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class TeamBusyError extends Error {
  constructor() { super("The team is busy saving another change. Try again in a moment."); this.name = "TeamBusyError"; }
}

export async function withTeamLock(slug, fn, { waitMs = WAIT_MS } = {}) {
  const until = Date.now() + waitMs;
  let delay = 60;
  while (!(await takeLock(slug, LOCK, HOLD_SECONDS))) {
    if (Date.now() + delay > until) throw new TeamBusyError();
    await sleep(delay);
    delay = Math.min(delay * 2, 600);
  }
  try {
    return await fn();
  } finally {
    await dropLock(slug, LOCK).catch(() => {});
  }
}
