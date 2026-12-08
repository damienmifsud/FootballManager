// What a test's stand-in for lib/store.js gives for the compare-and-write
// calls, made from its own getData/setData (or getStoredTeams/setStoredTeams)
// stand-ins: the change is made over what the read gives, and what it
// writes is set, as lib/store.js update() does with nothing in between.
// (test/store.test.js tests the real ones.)
export const updateVia = (get, set) => async (...args) => {
  const change = args.pop();
  const out = await change(await get(...args));
  if (out && out.write !== undefined) await set(...args, out.write);
  return out;
};
export class StoreBusyError extends Error {}
