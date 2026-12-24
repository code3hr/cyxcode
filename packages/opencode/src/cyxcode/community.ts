/**
 * CyxCode Community Pattern Loading
 *
 * Loads community-contributed pattern packs from ~/.cyxcode/community/
 * Each pack is a JSON file with name, version, and patterns array.
 */

import fs from "fs/promises"
import path from "path"
import { createHash, randomUUID } from "node:crypto"
import { Log } from "@/util/log"
import { CyxPaths } from "./paths"
import { builtinPacks, shipped } from "./community-packs"
import type { Pattern, Fix } from "./types"

const log = Log.create({ service: "cyxcode-community" })

// --- Community pack format ---

type CommunityPack = {
  name: string
  version: string
  author?: string
  patterns: Array<{
    id: string
    regex: string
    category: string
    description: string
    fixes: Fix[]
    hint?: boolean
  }>
}

// --- Public API ---

export namespace CommunityPatterns {
  /** Load all community pattern packs from ~/.cyxcode/community/ */
  export async function loadAll(): Promise<Pattern[]> {
    const dir = CyxPaths.globalCommunityDir()
    const patterns: Pattern[] = []

    let files: string[]
    try {
      files = await fs.readdir(dir)
    } catch {
      return patterns // directory doesn't exist, that's fine
    }

    for (const file of files) {
      if (!file.endsWith(".json")) continue

      try {
        const content = await fs.readFile(`${dir}/${file}`, "utf-8")
        const pack = JSON.parse(content)

        if (!isValidPack(pack)) {
          log.warn("Invalid community pack, skipping", { file })
          continue
        }

        for (const p of pack.patterns) {
          try {
            patterns.push({
              id: `community-${pack.name}-${p.id}`,
              regex: new RegExp(p.regex, "i"),
              category: p.category || "community",
              description: p.description,
              fixes: p.fixes,
              hint: p.hint === true,
            })
          } catch (regexErr) {
            log.warn("Invalid regex in community pattern, skipping", { pack: pack.name, id: p.id })
          }
        }

        log.info("Loaded community pack", { name: pack.name, patterns: pack.patterns.length })
      } catch (e) {
        log.warn("Failed to load community pack", { file, error: e })
      }
    }

    return patterns
  }

  /**
   * Install the bundled packs when the user has none, and update installed copies
   * that were never edited. Edited and removed packs stay as the user left them.
   */
  export async function ensureBuiltinPacks(): Promise<void> {
    const dir = CyxPaths.globalCommunityDir()
    await fs.mkdir(dir, { recursive: true })
    const empty = !(await fs.readdir(dir)).some((file) => file.endsWith(".json"))

    for (const [name, pack] of Object.entries(builtinPacks)) {
      const file = path.join(dir, `${name}.json`)
      if (!empty) {
        const old = await fs.readFile(file, "utf-8").then(JSON.parse).catch(() => undefined)
        if (!old || !shipped.has(createHash("sha256").update(JSON.stringify(old)).digest("hex"))) continue
      }
      // Rename so that another CyxCode process never reads half a pack
      const tmp = `${file}.${randomUUID()}.tmp`
      try {
        await fs.writeFile(tmp, JSON.stringify(pack, null, 2) + "\n")
        await fs.rename(tmp, file)
        log.info("Installed builtin community pack", { name })
      } catch (e) {
        log.warn("Failed to install builtin pack", { name, error: e })
      } finally {
        await fs.rm(tmp, { force: true })
      }
    }
  }

  /** Validate a community pack file */
  export function isValidPack(data: any): data is CommunityPack {
    return (
      data &&
      typeof data.name === "string" &&
      typeof data.version === "string" &&
      Array.isArray(data.patterns) &&
      data.patterns.every((p: any) =>
        typeof p.id === "string" &&
        typeof p.regex === "string" &&
        typeof p.description === "string" &&
        Array.isArray(p.fixes)
      )
    )
  }
}
