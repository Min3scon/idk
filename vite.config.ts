import { defineConfig, type Plugin } from "vite";

// Every build gets a unique id. Open tabs poll dist/version.json and reload when it changes,
// so a deploy updates everyone (see src/update.ts).
const BUILD_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const versionFile = (): Plugin => ({
  name: "version-file",
  apply: "build",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ build: BUILD_ID }) });
  },
});

export default defineConfig({
  base: "./", // relative paths, so the build works from any folder
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  plugins: [versionFile()],
  // the game, and the dev team's apartment at /dev/ (the other dev/ pages stay unbuilt test pages)
  build: { chunkSizeWarningLimit: 900, rollupOptions: { input: { main: "index.html", studio: "dev/index.html" } } },
  server: {
    host: true, // reachable from a phone on the same Wi-Fi: open the "Network" URL
    proxy: { "/ws": { target: "ws://localhost:8787", ws: true } },
  },
});
