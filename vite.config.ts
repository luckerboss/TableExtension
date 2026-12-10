import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

export default defineConfig({
  base: "./",
  plugins: [
    react(),
    tailwind(),
    {
      name: "local-html-preview",
      apply: "build",
      transformIndexHtml: {
        order: "post",
        // Classic scripts and stylesheets load when opening the extracted file in Chrome.
        handler: (html) =>
          html
            .replace('<script type="module" crossorigin', "<script defer")
            .replace(
              '<link rel="stylesheet" crossorigin',
              '<link rel="stylesheet"',
            ),
      },
    },
  ],
  build: {
    outDir: "build/dist",
    modulePreload: false,
    cssCodeSplit: false,
    assetsInlineLimit: (name) => name.endsWith(".woff2") || undefined,
    rollupOptions: {
      output: {
        format: "iife",
        inlineDynamicImports: true,
        // public/newtab.html loads these files directly. index.html is for local preview.
        entryFileNames: "tablo.js",
        assetFileNames: ({ names }) =>
          names.some((name) => name.endsWith(".css"))
            ? "tablo.css"
            : "assets/[name]-[hash][extname]",
      },
    },
  },
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
});
