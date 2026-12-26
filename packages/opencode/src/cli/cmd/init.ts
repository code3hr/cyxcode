/** `cyxcode init`: creates the folder where CyxCode keeps what it learns about a project. */

import type { Argv } from "yargs"
import { cmd } from "./cmd"
import { create, createGlobal } from "../../cyxcode/cyxinit"

export const InitCommand = cmd({
  command: "init",
  describe: "initialize .cyxcode/ directory for AI state tracking",
  builder: (yargs: Argv) => {
    return yargs
      .option("global", {
        type: "boolean",
        describe: "initialize global ~/.cyxcode/ directory",
        default: false,
      })
      .option("migrate", {
        type: "boolean",
        describe: "migrate existing .opencode/ data to .cyxcode/",
        default: true,
      })
  },
  handler: async (args) => {
    if (args.global) return global()
    return project(process.cwd(), args.migrate)
  },
})

async function project(dir: string, migrate: boolean) {
  const result = await create(dir, migrate)
  if (!result) {
    console.log("\n  .cyxcode/ already exists. Already initialized.\n")
    return
  }

  console.log("\nInitializing CyxCode...\n")
  console.log("  Created .cyxcode/config.json")
  for (const name of result.made) console.log(`  Created .cyxcode/${name}/`)
  if (result.skills > 0) console.log("  Added default lean-software-guardrails skill")
  console.log("  Added .cyxcode/history/ to .gitignore")

  if (result.report && result.report.totalFiles > 0) {
    console.log(`\n  Copied ${result.report.totalFiles} files from .opencode/`)
    const counts = {
      patterns: result.report.patterns,
      memories: result.report.memories,
      history: result.report.history,
      stats: result.report.stats,
      commands: result.report.commands,
      agents: result.report.agents,
      "security rules": result.report.security,
    }
    for (const [name, count] of Object.entries(counts)) if (count > 0) console.log(`    ${name}: ${count}`)
  }

  if (result.type !== "unknown") console.log(`\n  Detected project type: ${result.type}`)
  console.log("\nCyxCode initialized. Ready to track AI state.\n")
  console.log("Tips:")
  console.log("  /correct <rule>     \u2014 Save a rule for how CyxCode should work")
  console.log("  /remember <info>    \u2014 Save a project memory")
  console.log("  /dream              \u2014 Consolidate memories and patterns")
  console.log("  /resume             \u2014 Show latest recovery state")
  console.log("  /history            \u2014 Show versioning commit log")
  console.log("  cyxcode --continue  \u2014 Continue the last stored session")
  console.log("")
}

async function global() {
  const result = await createGlobal()
  console.log(`\nCyxCode's folder for every project: ${result.root}\n`)
  for (const name of result.made) console.log(`  Created ${name}/`)
  if (result.skills > 0) console.log("  Added default lean-software-guardrails skill")
  console.log("\nTips:")
  console.log("  /correct --global <rule>   \u2014 Save a rule for every project")
  console.log("  /remember --global <info>  \u2014 Save a memory for every project")
  console.log("")
}
