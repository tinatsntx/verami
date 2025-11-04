import path from "path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@duet/trait-engine": path.resolve(
        __dirname,
        "../../packages/trait-engine/dist/index.mjs"
      ),
      "@duet/reciprocal-matcher": path.resolve(
        __dirname,
        "../../packages/reciprocal-matcher/dist/index.mjs"
      ),
      "@duet/conversational-profiler": path.resolve(
        __dirname,
        "../../packages/conversational-profiler/dist/index.mjs"
      ),
    },
  },
  optimizeDeps: {
    include: [
      "@duet/trait-engine",
      "@duet/reciprocal-matcher",
      "@duet/conversational-profiler",
    ],
    esbuildOptions: {
      supported: {
        "dynamic-import": true,
      },
    },
  },
  server: {
    port: 5173,
  },
  preview: {
    port: 5173,
  },
  build: {
    commonjsOptions: {
      transformMixedEsModules: true,
    },
    rollupOptions: {
      output: {
        entryFileNames: "assets/[name].js",
        chunkFileNames: "assets/[name].js",
        assetFileNames: "assets/[name].[ext]",
      },
    },
  },
});
