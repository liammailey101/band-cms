import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
    globalSetup: ["./tests/global-setup.ts"],
    // Tests share one database, so run files one at a time.
    fileParallelism: false,
  },
});
