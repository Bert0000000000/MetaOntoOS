import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  root: "apps/web",
  server: {
    proxy: {
      "/api": {
        target: process.env.METAPLATFORM_API_ORIGIN || "http://127.0.0.1:8080",
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: "../../dist/metaplatform-frontend",
  },
});
