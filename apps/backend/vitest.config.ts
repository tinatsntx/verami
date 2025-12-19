import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    setupFiles: ["./test/setup.ts"],
    reporters: "default",
    hookTimeout: 30000,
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
