import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// base "./" keeps every asset URL relative, so the built site works
// from a GitHub Pages project subpath (/battame-shigemi/) as well as
// from a domain root or a local preview server.
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
});
