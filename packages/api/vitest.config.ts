import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    fileParallelism: false,
    maxWorkers: 1,
    minWorkers: 1,
    pool: "forks",
    poolOptions: {
      forks: {
        singleFork: true
      }
    },
    setupFiles: [path.resolve(__dirname, "tests/setup.ts")],
    coverage: {
      reporter: ["text", "lcov"]
    }
  },
  resolve: {
    alias: {
      "@verami/idv": path.resolve(__dirname, "../idv/src"),
      "@duet/shared": path.resolve(__dirname, "../shared/src"),
      "@duet/config": path.resolve(__dirname, "../config/src"),
      "@duet/anti-abuse": path.resolve(__dirname, "../anti-abuse/src")
    }
  }
});
