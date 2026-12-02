import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Low-memory settings (see ~/CLAUDE.md): at most 2 workers, forked processes,
// and every mock is reset and restored between tests.
export default defineConfig({
  plugins: [react()],
  test: {
    include: ["*.test.{js,jsx}"],
    setupFiles: ["./vitest.setup.js"],
    pool: "forks",
    maxWorkers: 2,
    poolOptions: { forks: { maxForks: 2, minForks: 1 } },
    clearMocks: true,
    mockReset: true,
    restoreMocks: true,
    unstubGlobals: true,
    teardownTimeout: 3000,
  },
});
