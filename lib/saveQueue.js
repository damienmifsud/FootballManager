// One thing saved at a time, the newest choice waiting its turn.
//
// A screen that saves on every tap (a switch, a rating, the game plan) can
// have a save still out when the coach taps again. Sent at once, the two can
// land in either order, and the answer to the older one, put on the screen,
// undoes the newer tap: the next tap is then built on the old value and the
// newer choice is lost without a word. A queue per thing saved stops that:
//
//   - one save is out at a time;
//   - a value saved while one is out waits, and a newer one joins it
//     (`merge(older, newer)`, by default the newer replaces it), so only the
//     newest goes;
//   - a save that fails while a newer value waits is folded under that value
//     (`fold(failed, waiting)`, by default the same as `merge`), so what it
//     carried (a note waiting behind a rating, the keeper behind a plan) still
//     goes with the next save. A caller whose saves can't safely be made
//     twice (one may have been kept although its answer never came) folds by
//     leaving the failed value out;
//   - a save that has not been answered after `timeoutMs` counts as failed,
//     so one stuck request never holds back every later choice;
//   - every caller is told how its save went, and whether a newer value was
//     waiting when the answer came (`newer`). Only an answer with nothing
//     newer waiting is the last word: the caller shows that one, and leaves
//     the screen alone for the rest.
//
// The queue does not touch the screen. `kept` is free for the caller to hold
// the last value the server kept, to put back when the last word is a
// failure; `error` and `show` for the words of that failure, so a card drawn
// again after it went can still say them.
//
//   const q = saveQueue((value, signal) => fetchJson("/api/x", value, { signal }));
//   const r = await q.save(next);   // { ok, answer?, error?, value, newer }
export const SAVE_TIMEOUT_MS = 15_000;

// `send(signal)`, given up on after timeoutMs: it then fails (timedOut) and
// its signal is aborted too, so a request on a line that has stalled never
// holds things up for good. For a request made outside a queue as well.
export function giveUpAfter(send, timeoutMs = SAVE_TIMEOUT_MS) {
  const ctrl = new AbortController();
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => { ctrl.abort(); reject(Object.assign(new Error("The save took too long."), { timedOut: true })); }, timeoutMs);
  });
  let sending;
  try { sending = Promise.resolve(send(ctrl.signal)); } catch (e) { sending = Promise.reject(e); }
  return Promise.race([sending, late]).finally(() => clearTimeout(timer));
}

export function saveQueue(send, { merge = (older, newer) => newer, fold = merge, timeoutMs = SAVE_TIMEOUT_MS } = {}) {
  let busy = false;
  let waiting = null; // { value, done: [resolve, …] }

  // The send, given up on after timeoutMs (its signal is aborted too).
  const attempt = (value) => giveUpAfter((signal) => send(value, signal), timeoutMs);

  const run = async () => {
    if (busy) return;
    busy = true;
    while (waiting) {
      const { value, done } = waiting;
      waiting = null;
      let result;
      try { result = { ok: true, answer: await attempt(value), value }; }
      catch (error) { result = { ok: false, error, value }; }
      result.newer = !!waiting;
      // Not kept, with a newer value waiting: what this one carried goes with it.
      if (!result.ok && waiting) waiting = { ...waiting, value: fold(value, waiting.value) };
      for (const resolve of done) resolve(result);
    }
    busy = false;
  };

  const q = {
    kept: undefined,
    error: null,
    show: null,
    // Saves `value`, or adds it to the one waiting. Resolves with how the save
    // that carried it went.
    save(value) {
      return new Promise((resolve) => {
        waiting = waiting ? { value: merge(waiting.value, value), done: [...waiting.done, resolve] } : { value, done: [resolve] };
        run();
      });
    },
    // A save is out or waiting.
    pending: () => busy || !!waiting
  };
  return q;
}
