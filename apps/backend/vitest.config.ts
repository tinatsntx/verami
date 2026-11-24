import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    // DB suites use shared fixture IDs and cleanup tables; serialize their files.
    fileParallelism: false,
    setupFiles: ["./test/setup.ts"],
    reporters: "default",
    poolOptions: {
      threads: {
        singleThread: true,
      },
    },
  },
  resolve: {
    alias: {
      "@duet/shared": path.resolve(__dirname, "../../packages/shared/src"),
      "@duet/config": path.resolve(__dirname, "../../packages/config/src"),
      "@duet/anti-abuse": path.resolve(__dirname, "../../packages/anti-abuse/src"),
    },
  },
});
