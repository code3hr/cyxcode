import { createHash } from "node:crypto"
import changelog from "./commands/changelog.md" with { type: "text" }
import commit from "./commands/commit.md" with { type: "text" }
import correct from "./commands/correct.md" with { type: "text" }
import diagnose from "./commands/diagnose.md" with { type: "text" }
import dream from "./commands/dream.md" with { type: "text" }
import issues from "./commands/issues.md" with { type: "text" }
import patterns from "./commands/learn-patterns.md" with { type: "text" }
import learn from "./commands/learn.md" with { type: "text" }
import remember from "./commands/remember.md" with { type: "text" }
import rmslop from "./commands/rmslop.md" with { type: "text" }
import spellcheck from "./commands/spellcheck.md" with { type: "text" }

export const CyxCommands = [
  { name: "changelog", template: changelog },
  { name: "commit", template: commit },
  { name: "correct", template: correct },
  { name: "diagnose", template: diagnose },
  { name: "dream", template: dream },
  { name: "issues", template: issues },
  { name: "learn-patterns", template: patterns },
  { name: "learn", template: learn },
  { name: "remember", template: remember },
  { name: "memory", template: remember },
  { name: "knowledge", template: remember },
  { name: "rmslop", template: rmslop },
  { name: "spellcheck", template: spellcheck },
] as const

/**
 * Until v3.4.0, `cyxcode init` copied some of these commands into the project, where they hid later versions.
 * These are the texts of every version it copied.
 */
const COPIED = new Set([
  "87cd7b288e3cc182",
  "d93f4c07c159c560",
  "d65f43b35be65d40",
  "701f6172297378ea",
  "50ce36bae4ba29b3",
  "aedcdf2388ad70d6",
  "42f2a71094651b9c",
  "098ea1f4ae77f730",
  "3b0d831171bbbab9",
  "97013bae4f476960",
  "63b83d97e8a54030",
  "a0765e02fce4b7d5",
  "f76f053caa8bd2e5",
  "88a93f43e17c2cee",
  "32dbb59e263b5a71",
])
const MODELS = ["anthropic/claude-3-5-haiku-latest", "opencode/kimi-k2.5", "opencode/glm-4.7"]

/** An unchanged copy of a built-in command. A copy the user edited, or gave another model, stays theirs. */
export function copied(name: string, command: { template: string; model?: string }) {
  if (!CyxCommands.some((item) => item.name === name)) return false
  if (command.model && !MODELS.includes(command.model)) return false
  const text = command.template.replaceAll("\r\n", "\n").trim()
  return COPIED.has(createHash("sha256").update(text).digest("hex").slice(0, 16))
}
