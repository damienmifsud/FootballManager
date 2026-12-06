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
//     (`merge`, by default the newer replaces it), so only the newest goes;
//   - every caller is told how its save went, and whether a newer value was
//     waiting when the answer came (`newer`). Only an answer with nothing
//     newer waiting is the last word: the caller shows that one, and leaves
//     the screen alone for the rest.
//
// The queue does not touch the screen. `kept` is free for the caller to hold
// the last value the server kept, to put back when the last word is a failure.
//
//   const q = saveQueue((value) => fetchJson("/api/x", value));
//   const r = await q.save(next);   // { ok, answer?, error?, value, newer }
export function saveQueue(send, { merge = (waiting, value) => value } = {}) {
  let busy = false;
  let waiting = null; // { value, done: [resolve, …] }

  const run = async () => {
    if (busy) return;
    busy = true;
    while (waiting) {
      const { value, done } = waiting;
      waiting = null;
      let result;
      try { result = { ok: true, answer: await send(value), value }; }
      catch (error) { result = { ok: false, error, value }; }
      result.newer = !!waiting;
      for (const resolve of done) resolve(result);
    }
    busy = false;
  };

  const q = {
    kept: undefined,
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
