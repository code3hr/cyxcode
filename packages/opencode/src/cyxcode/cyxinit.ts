/**
 * Creates CyxCode's folder: `.cyxcode/` in a project, `~/.cyxcode/` for every project.
 *
 * Used by `cyxcode init` and by `/cyxinit` in the TUI.
 */

import fs from "fs/promises"
import path from "path"
import { CyxPaths } from "./paths"
import { DefaultSkills } from "./default-skills"
import { CyxMigration } from "./migration"
import { Filesystem } from "../util/filesystem"

/** Local state that must not be committed: history, telemetry with prompts, the memory key, and recall text. */
export const PRIVATE = ["history/", "stats.json", "recall.db*", "cyxwatch/*", "!cyxwatch/policy.json", ""].join("\n")

const KINDS = {
  node: ["package.json"],
  rust: ["Cargo.toml"],
  go: ["go.mod"],
  python: ["pyproject.toml", "requirements.txt"],
  java: ["build.gradle", "pom.xml"],
}

export async function kind(dir: string) {
  for (const [name, files] of Object.entries(KINDS)) {
    const found = await Promise.all(files.map((file) => Filesystem.exists(path.join(dir, file))))
    if (found.includes(true)) return name
  }
  return "unknown"
}

/** Makes the folders that are not there yet, and returns those. */
async function folders(base: string, names: string[]) {
  const made = await Promise.all(
    names.map(async (name) => {
      if (await Filesystem.exists(path.join(base, name))) return
      await fs.mkdir(path.join(base, name), { recursive: true })
      return name
    }),
  )
  return made.filter((name) => name !== undefined)
}

async function ignore(file: string, entry: string) {
  const text = (await Filesystem.exists(file)) ? await fs.readFile(file, "utf-8") : ""
  if (text.split("\n").some((line) => line.trim() === entry)) return
  await fs.writeFile(file, text + (text === "" || text.endsWith("\n") ? "" : "\n") + entry + "\n")
}

/** Creates `.cyxcode/` in a project. Returns nothing if it is already there. */
export async function create(dir: string, migrate = true) {
  const root = path.join(dir, ".cyxcode")
  if (await Filesystem.exists(root)) return

  const made = await folders(root, [
    "history/commits",
    "history/corrections",
    "memory",
    "wiki",
    "codegraph",
    "patterns",
    "skills",
    "agent",
    "command",
  ])
  const type = await kind(dir)
  await fs.writeFile(
    path.join(root, "config.json"),
    JSON.stringify({ version: 1, projectType: type, created: new Date().toISOString() }, null, 2) + "\n",
  )
  await fs.writeFile(path.join(root, ".gitignore"), PRIVATE)
  await ignore(path.join(dir, ".gitignore"), ".cyxcode/history/")
  const skills = await DefaultSkills.seed(root)
  const report = migrate && (await CyxMigration.needsMigration(dir)) ? await CyxMigration.migrate(dir) : undefined

  CyxPaths.invalidateCache()
  return { root, made, type, skills, report }
}

/** Creates `~/.cyxcode/`, which holds what applies to every project. */
export async function createGlobal() {
  const root = CyxPaths.globalDir()
  const made = await folders(root, ["corrections", "memory", "patterns", "community", "skills"])
  const skills = await DefaultSkills.seed(root)
  const file = CyxPaths.globalConfigPath()
  if (!(await Filesystem.exists(file)))
    await fs.writeFile(file, JSON.stringify({ version: 1, created: new Date().toISOString() }, null, 2) + "\n")
  return { root, made, skills }
}
