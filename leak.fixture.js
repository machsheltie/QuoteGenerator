import { it } from "vitest";

// Not a *.test.js file, so the suite never picks it up: memoryGuard.test.js runs it in a child
// vitest under a small TEST_RSS_BUDGET_MB to prove the guard fails a test that goes over.
const held = [];

it("holds 400 MB", () => {
  held.push(Buffer.alloc(400 * 1024 * 1024, 1)); // fill = touch every page, so it counts in rss
});
