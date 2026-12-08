// Run before every test file (vitest.config.js setupFiles).
import { afterEach } from "vitest";
import { forgetTabSaves } from "@/lib/tabSaves";

// A hub's saves are kept for the browser tab (lib/tabSaves.js); each test is
// a tab of its own.
afterEach(() => forgetTabSaves());
