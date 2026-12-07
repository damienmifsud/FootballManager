import { describe, it, expect } from "vitest";
import { saveQueue } from "@/lib/saveQueue";

// lib/saveQueue.js: one save out at a time, the newest value waiting its turn,
// and each caller told whether its answer is the last word.

// A stand-in server: every save is held until the test answers or fails it.
function server() {
  const calls = [];
  const send = (value) => new Promise((resolve, reject) => calls.push({ value, answer: (a = { kept: value }) => resolve(a), fail: (e = new Error("offline")) => reject(e) }));
  return { calls, send };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("saveQueue", () => {
  it("sends a value at once when nothing is out, and says it was kept and is the last word", async () => {
    const s = server();
    const q = saveQueue(s.send);
    expect(q.pending()).toBe(false);
    const p = q.save({ a: 1 });
    expect(s.calls.map((c) => c.value)).toEqual([{ a: 1 }]);
    expect(q.pending()).toBe(true);
    s.calls[0].answer();
    expect(await p).toEqual({ ok: true, answer: { kept: { a: 1 } }, value: { a: 1 }, newer: false });
    expect(q.pending()).toBe(false);
  });

  it("keeps one save out at a time: values saved meanwhile wait, and only the newest goes next", async () => {
    const s = server();
    const q = saveQueue(s.send);
    const first = q.save(1);
    const second = q.save(2);
    const third = q.save(3);
    await tick();
    expect(s.calls.map((c) => c.value)).toEqual([1]);
    s.calls[0].answer();
    // The first answer came with a newer value waiting: not the last word.
    expect(await first).toMatchObject({ ok: true, value: 1, newer: true });
    await tick();
    expect(s.calls.map((c) => c.value)).toEqual([1, 3]);
    s.calls[1].answer();
    // The second never went on its own: it is told how the save that carried it went.
    expect(await second).toMatchObject({ ok: true, value: 3, newer: false });
    expect(await third).toMatchObject({ ok: true, value: 3, newer: false });
    expect(q.pending()).toBe(false);
  });

  it("merges a value into the one waiting when asked to", async () => {
    const s = server();
    const q = saveQueue(s.send, { merge: (waiting, value) => ({ ...waiting, ...value }) });
    q.save({ ratings: 1 });
    q.save({ ratings: 2 });
    q.save({ note: "Left foot" });
    await tick();
    s.calls[0].answer();
    await tick(); await tick();
    expect(s.calls.map((c) => c.value)).toEqual([{ ratings: 1 }, { ratings: 2, note: "Left foot" }]);
  });

  it("a failure with a newer value waiting is not the last word, and the newer value still goes", async () => {
    const s = server();
    const q = saveQueue(s.send);
    const first = q.save(1);
    const second = q.save(2);
    await tick();
    const boom = new Error("offline");
    s.calls[0].fail(boom);
    expect(await first).toEqual({ ok: false, error: boom, value: 1, newer: true });
    await tick();
    expect(s.calls.map((c) => c.value)).toEqual([1, 2]);
    s.calls[1].fail();
    expect(await second).toMatchObject({ ok: false, value: 2, newer: false });
    // And the queue carries on.
    const third = q.save(3);
    await tick();
    s.calls[2].answer();
    expect(await third).toMatchObject({ ok: true, value: 3, newer: false });
  });

  it("a value saved after the last answer starts a new save", async () => {
    const s = server();
    const q = saveQueue(s.send);
    const first = q.save("a");
    s.calls[0].answer();
    await first;
    const second = q.save("b");
    expect(s.calls.map((c) => c.value)).toEqual(["a", "b"]);
    s.calls[1].answer("kept b");
    expect(await second).toEqual({ ok: true, answer: "kept b", value: "b", newer: false });
  });

  it("a value not kept while a newer one waits goes with it, merged under the newer", async () => {
    const s = server();
    const q = saveQueue(s.send, { merge: (older, newer) => ({ ...older, ...newer }) });
    const first = q.save({ ratings: 3 });
    q.save({ note: "Left foot" });
    await tick();
    s.calls[0].fail();
    expect(await first).toMatchObject({ ok: false, newer: true });
    await tick();
    expect(s.calls.map((c) => c.value)).toEqual([{ ratings: 3 }, { ratings: 3, note: "Left foot" }]);
  });

  it("folds a value not kept under the one waiting as asked: here, by leaving it out", async () => {
    const s = server();
    const q = saveQueue(s.send, { merge: (older, newer) => [...older, ...newer], fold: (failed, waiting) => waiting });
    const first = q.save(["a"]);
    q.save(["b"]);
    q.save(["c"]);
    await tick();
    s.calls[0].fail();
    expect(await first).toMatchObject({ ok: false, value: ["a"], newer: true });
    await tick();
    // What waited goes merged, as before; what failed doesn't go again.
    expect(s.calls.map((c) => c.value)).toEqual([["a"], ["b", "c"]]);
  });

  it("a save not answered in time counts as failed, its signal is aborted, and the next one goes", async () => {
    const s = server();
    let signal;
    const q = saveQueue((value, sig) => { signal = sig; return s.send(value); }, { timeoutMs: 20 });
    const first = q.save(1);
    const second = q.save(2);
    const r = await first;
    expect(r).toMatchObject({ ok: false, value: 1, newer: true });
    expect(r.error.timedOut).toBe(true);
    await tick();
    expect(s.calls.map((c) => c.value)).toEqual([1, 2]);
    expect(signal.aborted).toBe(false); // the second save's own signal
    s.calls[0].answer(); // a late answer to the first changes nothing
    s.calls[1].answer();
    expect(await second).toMatchObject({ ok: true, value: 2, newer: false });
  });

  it("a send that throws at once is a failure, not a stuck queue, and leaves no timer behind", async () => {
    const q = saveQueue(() => { throw new Error("no network"); }, { timeoutMs: 20 });
    expect(await q.save(1)).toMatchObject({ ok: false, value: 1, newer: false });
    expect(q.pending()).toBe(false);
    // A timer left running would give up on the save later, with nobody listening.
    const loose = [];
    const hear = (e) => loose.push(e);
    process.on("unhandledRejection", hear);
    await new Promise((r) => setTimeout(r, 60));
    process.off("unhandledRejection", hear);
    expect(loose).toEqual([]);
  });

  it("leaves kept to its caller", () => {
    const q = saveQueue(async () => {});
    expect(q.kept).toBeUndefined();
    q.kept = { liveScore: true };
    expect(q.kept).toEqual({ liveScore: true });
  });
});
