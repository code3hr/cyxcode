import { defineCollection, z } from "astro:content"
import { glob } from "astro/loaders"

// `more` is the page in the repository that goes deeper.
export const collections = {
  docs: defineCollection({
    loader: glob({ pattern: "*.md", base: "./src/content/docs" }),
    schema: z.object({ title: z.string(), short: z.string(), group: z.string(), order: z.number(), more: z.string() }),
  }),
}
