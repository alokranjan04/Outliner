import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";

/**
 * The Content-Security-Policy that nginx sends in production
 * (deploy/nginx.conf), also sent by `vite preview` so the built app can be
 * tested under the same rules.
 */
function productionCsp(): string {
  const nginx = readFileSync(new URL("../../deploy/nginx.conf", import.meta.url), "utf8");
  const match = /add_header Content-Security-Policy "([^"]+)"/.exec(nginx);
  if (!match?.[1]) {
    throw new Error("No Content-Security-Policy found in deploy/nginx.conf");
  }
  return match[1];
}

export default defineConfig(({ isPreview }) => ({
  plugins: [react()],
  // sqlite-wasm loads its .wasm file relative to itself; pre-bundling breaks that.
  optimizeDeps: {
    exclude: ["@sqlite.org/sqlite-wasm"],
  },
  // Read only for `vite preview`: the Docker build has no deploy/ folder.
  ...(isPreview
    ? { preview: { headers: { "Content-Security-Policy": productionCsp() } } }
    : {}),
  build: {
    rolldownOptions: {
      output: {
        // Some dependencies ship worker files as .mjs, which many servers
        // (including our nginx) send as application/octet-stream; with nosniff
        // the browser then refuses to run them. A .js name gets a JavaScript
        // type anywhere.
        assetFileNames: (asset) =>
          asset.names.some((name) => name.endsWith(".mjs"))
            ? "assets/[name]-[hash].js"
            : "assets/[name]-[hash][extname]",
      },
    },
  },
  worker: {
    format: "es",
  },
}));
