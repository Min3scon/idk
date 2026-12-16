import { defineConfig, type Plugin } from "vite";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

// Every build gets a unique id. Open tabs poll dist/version.json and reload when it changes,
// so a deploy updates everyone (see src/update.ts).
const BUILD_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
// Open tabs reload at once when this changes (src/access/gate.ts): edit force-reload.txt, or change the
// blocked networks in rules.ts, which already-open tabs would otherwise never see.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const FORCE_ID = createHash("sha256").update(read("./force-reload.txt") + read("./src/access/rules.ts")).digest("hex").slice(0, 16);

const versionFile = (): Plugin => ({
  name: "version-file",
  apply: "build",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ build: BUILD_ID, force: FORCE_ID }) });
  },
});

export default defineConfig({
  base: "./", // relative paths, so the build works from any folder
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID), __FORCE_ID__: JSON.stringify(FORCE_ID) },
  plugins: [versionFile()],
  // the game, and the dev team's apartment at /dev/ (the other dev/ pages stay unbuilt test pages)
  build: { chunkSizeWarningLimit: 900, rollupOptions: { input: { main: "index.html", studio: "dev/index.html" } } },
  server: {
    host: true, // reachable from a phone on the same Wi-Fi: open the "Network" URL
    proxy: { "/ws": { target: "ws://localhost:8787", ws: true } },
  },
});
