import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  server: { port: 1450, strictPort: true, watch: { ignored: ["**/src-tauri/**", "**/crates/**", "**/target/**"] } },
  // What macOS 13.3, WebView2 and WebKitGTK 2.40 can read.
  build: { target: ["es2022", "safari16.4", "chrome111"] },
  test: { environment: "jsdom", include: ["tests/{ui,release}/**/*.test.{ts,tsx}"] },
});
