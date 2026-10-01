import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(root, "src") },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // Swap-constrained host: unbounded workers stall DB roundtrips past the 5s default.
    maxWorkers: 4,
    testTimeout: 20000,
    env: {
      AUTH_SECRET: "vitest-secret-long-enough",
      AUTH_PASSWORD: "vitest-password",
      DATABASE_URL:
        process.env.DATABASE_URL ?? "postgres://leadgen:leadgen@localhost:5432/leadgen",
    },
  },
});
