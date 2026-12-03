import { defineConfig } from "vitest/config";
import base from "./vitest.config.js";

// The same config and setup as the real suite, pointed at the leak fixture only.
export default defineConfig({
  ...base,
  test: { ...base.test, include: ["leak.fixture.js"] },
});
