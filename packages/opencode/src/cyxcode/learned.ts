/**
 * CyxCode Pattern Learning System
 *
 * "We automate the AI that automates us."
 *
 * Captures unmatched errors + AI fixes, generates patterns,
 * so the same error never costs tokens again.
 */

import fs from "fs/promises"
import path from "path"
import { randomUUID } from "node:crypto"
import { Lock } from "../util/lock"
import { BaseSkill } from "./base-skill"
import { Diagnosis } from "./diagnose"
import type { Pattern, Fix } from "./types"
import { Log } from "@/util/log"
import { CyxPaths } from "./paths"
import { Secrets } from "./secrets"

const log = Log.create({ service: "cyxcode-learned" })

const MAX_PENDING = 100
const MAX_APPROVED = 500
const MAX_CAPTURE_BUFFER = 50
const MIN_PATTERN_LENGTH = 15

// --- In-memory capture buffer ---

type CaptureEntry = {
  errorOutput: string
  failedCommand: string
  exitCode: number
}

// Use globalThis to share buffer across module instances (Bun --conditions=browser)
const g = globalThis as any
if (!g.__cyxcode_capture_buffer) g.__cyxcode_capture_buffer = new Map<string, CaptureEntry[]>()
if (!g.__cyxcode_capture_order) g.__cyxcode_capture_order = [] as string[]

const buffer: Map<string, CaptureEntry[]> = g.__cyxcode_capture_buffer
const bufferOrder: string[] = g.__cyxcode_capture_order

export namespace PendingCapture {
  export function record(messageID: string, errorOutput: string, failedCommand: string, exitCode: number) {
    if (!buffer.has(messageID)) {
      bufferOrder.push(messageID)
      // FIFO eviction
      while (bufferOrder.length > MAX_CAPTURE_BUFFER) {
        const oldest = bufferOrder.shift()!
        buffer.delete(oldest)
      }
    }
    const entries = buffer.get(messageID) || []
    // Learned patterns are saved to disk and may be shared, so keep secrets out from the start.
    entries.push({
      errorOutput: Secrets.redact(errorOutput).content.slice(0, 2000),
      failedCommand: Secrets.redact(failedCommand).content,
      exitCode,
    })
    buffer.set(messageID, entries)
  }

  export function drain(messageID: string): CaptureEntry[] {
    const entries = buffer.get(messageID) || []
    buffer.delete(messageID)
    const idx = bufferOrder.indexOf(messageID)
    if (idx >= 0) bufferOrder.splice(idx, 1)
    return entries
  }

  export function drainAll(): CaptureEntry[] {
    const all: CaptureEntry[] = []
    for (const entries of buffer.values()) {
      all.push(...entries)
    }
    buffer.clear()
    bufferOrder.length = 0
    return all
  }
}

// --- JSON file schema ---

type SerializedPattern = {
  id: string
  regex: string
  category: "learned"
  description: string
  fixes: Fix[]
}

type PendingEntry = {
  id: string
  errorOutput: string
  aiFixText: string
  failedCommand: string
  exitCode: number
  timestamp: string
  generatedPattern: SerializedPattern
}

type LearnedFile = {
  version: 1
  pending: PendingEntry[]
  approved: SerializedPattern[]
}

// --- File-based storage ---

async function load(file: string): Promise<LearnedFile> {
  try {
    return JSON.parse(await fs.readFile(file, "utf-8")) as LearnedFile
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") {
      return { version: 1, pending: [], approved: [] }
    }
    throw err
  }
}

async function save(file: string, data: LearnedFile): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${randomUUID()}.tmp`
  try {
    await fs.writeFile(tmp, JSON.stringify(data, null, 2))
    await fs.rename(tmp, file)
  } finally {
    await fs.rm(tmp, { force: true })
  }
}

export namespace LearnedPatterns {
  export function filePath(): string {
    return CyxPaths.learnedPath()
  }

  export async function read(): Promise<LearnedFile> {
    const file = filePath()
    using lock = await Lock.read(file)
    return await load(file)
  }

  export async function write(data: LearnedFile): Promise<void> {
    const file = filePath()
    await using lock = await Lock.file(file)
    await save(file, data)
  }

  /** Serialize the complete read/modify/write operation, also with other CyxCode processes. */
  export async function update<T>(fn: (data: LearnedFile) => T | Promise<T>): Promise<T> {
    const file = filePath()
    await using lock = await Lock.file(file)
    const data = await load(file)
    const before = JSON.stringify(data)
    const result = await fn(data)
    if (JSON.stringify(data) !== before) await save(file, data)
    return result
  }

  export async function addPending(entry: {
    errorOutput: string
    aiFixText: string
    failedCommand: string
    exitCode: number
  }): Promise<string | undefined> {
    const pattern = generatePattern(entry.errorOutput, entry.aiFixText, entry.failedCommand)
    if (!pattern) return

    const added = await update((data) => {
      // Deduplicate: skip if identical regex exists
      const regexStr = pattern.regex
      if (data.pending.some((p) => p.generatedPattern.regex === regexStr)) return
      if (data.approved.some((p) => ((p as any).generatedPattern || p).regex === regexStr)) return

      const pending: PendingEntry = {
        id: pattern.id,
        errorOutput: entry.errorOutput.slice(0, 2000),
        aiFixText: entry.aiFixText.slice(0, 2000),
        failedCommand: entry.failedCommand,
        exitCode: entry.exitCode,
        timestamp: new Date().toISOString(),
        generatedPattern: pattern,
      }

      data.pending.push(pending)

      // FIFO cap
      while (data.pending.length > MAX_PENDING) data.pending.shift()

      return true
    })
    if (!added) return
    log.info("Saved pending learned pattern", { id: pattern.id, regex: pattern.regex })
    return pattern.id
  }

  /** Load approved patterns. Optionally pass a custom file path (for global tier). */
  export async function loadApproved(customPath?: string): Promise<Pattern[]> {
    let data: LearnedFile
    if (customPath) {
      try {
        const content = await fs.readFile(customPath, "utf-8")
        data = JSON.parse(content) as LearnedFile
      } catch {
        return []
      }
    } else {
      data = await read()
    }
    const patterns: Pattern[] = []

    for (const entry of data.approved) {
      try {
        // Handle both formats: direct SerializedPattern or full PendingEntry with nested generatedPattern
        const sp = (entry as any).generatedPattern || entry
        if (!sp.regex || !sp.fixes) continue
        patterns.push({
          id: sp.id,
          regex: new RegExp(sp.regex, "i"),
          category: sp.category || "learned",
          description: sp.description || "",
          fixes: sp.fixes,
        })
      } catch (e) {
        log.warn("Invalid learned pattern, skipping", { id: (entry as any).id })
      }
    }

    return patterns
  }

  export async function approve(id: string): Promise<boolean> {
    const approved = await update((data) => {
      const idx = data.pending.findIndex((p) => p.id === id)
      if (idx < 0) return false

      const entry = data.pending.splice(idx, 1)[0]
      data.approved.push(entry.generatedPattern)

      while (data.approved.length > MAX_APPROVED) data.approved.shift()

      return true
    })
    if (!approved) return false
    log.info("Approved learned pattern", { id })

    // Emit audit event
    import("./audit")
      .then(({ CyxAudit }) =>
        CyxAudit.record("cyxcode.pattern.learned", {
          patternId: id,
          message: "Pattern approved",
        }),
      )
      .catch(() => {})

    return true
  }

  export async function reject(id: string): Promise<boolean> {
    const rejected = await update((data) => {
      const idx = data.pending.findIndex((p) => p.id === id)
      if (idx < 0) return false

      data.pending.splice(idx, 1)
      return true
    })
    if (!rejected) return false
    log.info("Rejected learned pattern", { id })
    return true
  }

  export async function listPending(): Promise<PendingEntry[]> {
    const data = await read()
    return data.pending
  }
}

// --- Pattern generation ---

const ERROR_SIGNALS = /error|err!|failed|not found|denied|cannot|unable|fatal|exception|traceback/i

function findKeyLine(output: string): string | null {
  const lines = output.split("\n").filter((l) => l.trim().length > 0)
  for (const line of lines) {
    if (ERROR_SIGNALS.test(line)) return line.trim()
  }
  // Fallback: last non-empty line
  return lines.length > 0 ? lines[lines.length - 1].trim() : null
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/** Parts of an error that change from one occurrence to the next, with the regex for "any such value". */
const parts: Array<[RegExp, string]> = [
  [/https?:\/\/[^\s'"`)]+/, "https?:\\/\\/\\S+"],
  [/'[^']+'/, "'([^']+)'"],
  [/"[^"]+"/, '"([^"]+)"'],
  [/`[^`]+`/, "`([^`]+)`"],
  [/(?<![\w.@/])(?:[a-z]:)?[\\/][\w.@~-]+(?:[\\/][\w.@~-]+)+/, "[^\\s'\"]+"],
  [/\d+(?:\.\d+)+/, "[\\d.]+"],
  [/\b(?=[a-f]*\d)[0-9a-f]{7,}\b/, "[0-9a-f]+"],
  [/:\d+:\d+/, ":\\d+:\\d+"],
]
const volatile = new RegExp(parts.map(([part]) => `(${part.source})`).join("|"), "gi")

/**
 * Turn one error line and its fix into a reusable pair. A quoted name is generalized only when
 * the fix mentions it, and then the fix refers to it as $1: `npm install express` must not be
 * the answer to a missing lodash.
 */
function generalize(line: string, fix: { command?: string; description: string }) {
  const names: string[] = []
  const uses = (name: string) =>
    new RegExp(`(?<![\\w@./-])${escapeRegex(name)}(?![\\w/-]|\\.\\w)`, "g")
  const text = fix.command ?? fix.description
  let last = 0
  let regex = ""
  for (const hit of line.matchAll(volatile)) {
    const index = hit.slice(1).findIndex((value) => value !== undefined)
    const quoted = /^['"`]/.test(hit[0])
    const name = quoted ? hit[0].slice(1, -1) : ""
    const known = quoted && uses(name).test(text)
    if (known) names.push(name)
    const path = /^(?:[a-z]:)?[\\/]/i.test(name)
    regex += escapeRegex(line.slice(last, hit.index))
    regex += !quoted || known ? parts[index][1] : path ? parts[index][1].replace(/[()]/g, "") : escapeRegex(hit[0])
    last = hit.index + hit[0].length
  }
  regex += escapeRegex(line.slice(last))
  const fill = (value: string) =>
    names.reduce((result, name, i) => result.replace(uses(name), () => `$${i + 1}`), value)
  return { regex, command: fix.command && fill(fix.command), description: fill(fix.description) }
}

function extractFix(aiText: string): { command?: string; description: string } {
  // Try fenced code blocks first — most likely to contain actual commands
  // A block in another language is code to write, not a command to run.
  const fenced = aiText.match(/```(?:bash|sh|shell|zsh|console|powershell|ps1|cmd)?[ \t]*\n([\s\S]*?)```/)
  if (fenced) {
    const cmd = fenced[1]
      .split("\n")
      .map((line) => line.trim().replace(/^[$>] /, ""))
      .find((line) => line && !line.startsWith("#"))
    if (cmd && cmd.length > 3 && cmd.length < 200 && cmd.includes(" ") && /^[\w./]/.test(cmd) && !/\$\d/.test(cmd)) {
      return { command: cmd, description: cmd }
    }
  }

  // Try inline backtick commands — must look like a command (contains space = has args)
  const inlineAll = [...aiText.replace(/```[\s\S]*?```/g, "").matchAll(/`([^`\n]{3,100})`/g)]
  for (const m of inlineAll) {
    const cmd = m[1].trim()
    if (cmd.includes(" ") && cmd.split(" ").length <= 8 && /^[a-z]/.test(cmd) && !/\$\d/.test(cmd)) {
      return { command: cmd, description: cmd }
    }
  }

  // Fallback: use first meaningful line as description (no command)
  const lines = aiText.split("\n").filter((l) => l.trim().length > 10)
  const desc = lines.length > 0 ? lines[0].trim().slice(0, 100) : "Fix suggested by AI"
  return { description: desc }
}

export function generatePattern(
  errorOutput: string,
  aiFixText: string,
  failedCommand: string,
): SerializedPattern | null {
  const keyLine = findKeyLine(Diagnosis.clean(errorOutput))
  if (!keyLine) return null

  const fix = generalize(keyLine, extractFix(aiFixText))
  const regex = fix.regex

  // Safety: reject overly broad patterns
  if (regex.length < MIN_PATTERN_LENGTH) return null

  const id = "learned-" + randomUUID()

  return {
    id,
    regex,
    category: "learned",
    description: keyLine.slice(0, 100),
    fixes: [
      {
        id: id + "-fix",
        description: fix.description,
        command: fix.command,
        priority: 1,
      },
    ],
  }
}

// --- LearnedSkill ---

export class LearnedSkill extends BaseSkill {
  protected override contextual = false
  name = "learned"
  description = "Patterns learned from AI-handled errors"
  version = "1.0.0"
  triggers = ["error", "failed"]
  patterns: Pattern[]

  constructor(patterns: Pattern[]) {
    super()
    this.patterns = patterns
  }
}
