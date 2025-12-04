import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    setupFiles: ["./test/setup.ts"],
    reporters: "default",
  },
  resolve: {
    alias: {
      "@duet/shared": path.resolve(__dirname, "../../packages/shared/src"),
    },
  },
});
