import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/e2e/**/*.test.ts"],
    // Several files sign in as the same seeded owner and read the shared outbox, so run them one at a time.
    fileParallelism: false,
    // A cold browser launch plus sign-in can take a while on CI.
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
});
