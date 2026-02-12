import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const srcPath = fileURLToPath(new URL("./src", import.meta.url));
const repoRequire = createRequire(new URL("../../package.json", import.meta.url));
const reactPath = repoRequire.resolve("react");
const reactDomPath = repoRequire.resolve("react-dom");
const reactRouterPath = repoRequire.resolve("react-router");
const reactRouterDomPath = repoRequire.resolve("react-router-dom");

export default defineConfig({
  define: {
    "process.env.NODE_ENV": JSON.stringify("test")
  },
  plugins: [react()],
  resolve: {
    alias: [
      { find: "@/", replacement: `${srcPath}/` },
      { find: "@", replacement: srcPath },
      { find: /^react$/, replacement: reactPath },
      { find: /^react-dom$/, replacement: reactDomPath },
      { find: /^react-router$/, replacement: reactRouterPath },
      { find: /^react-router-dom$/, replacement: reactRouterDomPath }
    ],
    dedupe: ["react", "react-dom"]
  },
  server: {
    deps: {
      inline: ["@testing-library/react", "@testing-library/jest-dom"]
    }
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: "./src/setupTests.ts",
    deps: {
      optimizer: {
        web: {
          include: ["@testing-library/react", "@testing-library/jest-dom"]
        }
      }
    },
    exclude: ["node_modules/**", "dist/**", "build/**", "coverage/**", "tests/e2e/**"]
  }
});
