import { realpathSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { defineConfig } from "astro/config"
import tailwind from "@astrojs/tailwind"

// GitHub Pages tells the build where the site lives, so a custom domain needs no change here.
const site = process.env.SITE_ORIGIN || "https://code3hr.github.io"
const base = process.env.SITE_BASE ?? (process.env.GITHUB_ACTIONS === "true" ? "/cyxcode" : "/")

export default defineConfig({
  // Keep page and asset identifiers consistent when Windows path casing differs.
  root: realpathSync.native(fileURLToPath(new URL(".", import.meta.url))),
  site,
  base: base || "/",
  cacheDir: ".astro",
  integrations: [tailwind()],
  outDir: "./dist",
  vite: {
    cacheDir: ".astro-vite-cache",
    optimizeDeps: {
      entries: [],
    },
  },
})
