import fs from "fs"
import path from "path"

const base = ["node_modules", "package.json", "bun.lock", ".gitignore"]
const rules = [...base, "package-lock.json", "recall.db*", "cyxcode-stats.json", "*.json.lock", "wiki/index.json"]

/** Keep CyxCode's generated files in `dir` out of git. A .gitignore that the user wrote is left alone. */
export function ignore(dir: string) {
  const file = path.join(dir, ".gitignore")
  if (fs.existsSync(file) && fs.readFileSync(file, "utf-8").trim() !== base.join("\n")) return
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(file, rules.join("\n") + "\n")
}
