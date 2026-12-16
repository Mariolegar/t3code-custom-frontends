import { defineConfig } from "vite-plus";

export default defineConfig({
  base: "/",
  esbuild: {
    jsx: "automatic",
  },
  build: {
    outDir: "dist",
  },
});
