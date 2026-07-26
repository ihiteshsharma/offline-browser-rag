import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    VitePWA({
      registerType: "autoUpdate",
      manifest: {
        name: "Offline Browser RAG",
        short_name: "Offline RAG",
        display: "standalone",
        start_url: ".",
        theme_color: "#10231b",
        background_color: "#f4f1e8",
      },
      workbox: {
        globPatterns: ["**/*.{html,js,mjs,css,wasm}"],
        maximumFileSizeToCacheInBytes: 32 * 1024 * 1024,
      },
    }),
  ],
});
