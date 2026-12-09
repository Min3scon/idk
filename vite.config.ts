import { defineConfig } from "vite";

export default defineConfig({
  base: "./", // relative paths, so the build works from any folder (itch.io, GitHub Pages)
  build: { chunkSizeWarningLimit: 800 }, // three.js is most of the ~145 kB gzipped bundle
  server: { host: true }, // reachable from a phone on the same Wi-Fi: open the "Network" URL
});
