import { realpathSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { defineConfig } from "astro/config"
import tailwind from "@astrojs/tailwind"

// GitHub Pages tells the build where the site lives, so a custom domain needs no change here.
const site = process.env.SITE_ORIGIN || "https://code3hr.github.io"
const base = process.env.SITE_BASE ?? (process.env.GITHUB_ACTIONS === "true" ? "/cyxcode" : "/")

// Pages in src/content link to "/docs/models"; the site may live in a subfolder.
const prefix = (base || "").replace(/\/$/, "")
const links = () => function walk(node) {
  const props = node.properties ?? {}
  for (const key of ["href", "src"]) if (/^\/(?!\/)/.test(props[key] ?? "")) props[key] = prefix + props[key]
  if (/^https?:/.test(props.href ?? "")) Object.assign(props, { target: "_blank", rel: "noreferrer noopener" })
  if (node.tagName === "img") Object.assign(props, { width: 1440, height: 1200, loading: "lazy" })
  if (node.tagName === "pre") props.tabindex = 0
  node.children?.forEach(walk)
}

export default defineConfig({
  // Keep page and asset identifiers consistent when Windows path casing differs.
  root: realpathSync.native(fileURLToPath(new URL(".", import.meta.url))),
  site,
  base: base || "/",
  cacheDir: ".astro",
  integrations: [tailwind()],
  markdown: {
    rehypePlugins: [links],
    shikiConfig: { theme: "github-dark-default" },
  },
  outDir: "./dist",
  vite: {
    cacheDir: ".astro-vite-cache",
    optimizeDeps: {
      entries: [],
    },
  },
})
