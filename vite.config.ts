import { defineConfig } from "vite";

export default defineConfig({
  base: "./", // relative paths, so the build works from any folder
  build: { chunkSizeWarningLimit: 900 },
  server: {
    host: true, // reachable from a phone on the same Wi-Fi: open the "Network" URL
    proxy: { "/ws": { target: "ws://localhost:8787", ws: true } },
  },
});
