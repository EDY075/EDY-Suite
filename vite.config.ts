import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig(({ mode }) => ({
  resolve: {
    alias:
      mode === "showcase"
        ? { "csv-parse/sync": "csv-parse/browser/esm/sync" }
        : undefined,
  },
  plugins: [react()],
  build: { target: "es2022", outDir: mode === "showcase" ? "site" : "dist" },
  server: { host: "127.0.0.1" },
}));
