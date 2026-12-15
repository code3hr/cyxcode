import fs from "fs"
import path from "path"
import { CyxPaths } from "../paths"

// Telemetry holds prompts and the memory key: keep it out of commits and out of the agent's own searches.
const rules = ["*", "!policy.json", "!policies/", "!policies/*", ""].join("\n")

/** Create the project's CyxWatch directory and return its path. */
export function prepare() {
  const dir = path.join(CyxPaths.projectDir(), "cyxwatch")
  fs.mkdirSync(dir, { recursive: true })
  for (const name of [".gitignore", ".ignore"]) {
    const file = path.join(dir, name)
    if (!fs.existsSync(file)) fs.writeFileSync(file, rules)
  }
  return dir
}
