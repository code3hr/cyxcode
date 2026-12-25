/**
 * CyxCode Indexed Project Memory
 *
 * Small indexed memory files that load selectively based on relevance.
 * Auto-captured from sessions, auto-pruned when stale.
 *
 * "I can remember what I ate on Sunday but AI can't."
 */

import fs from "fs/promises"
import path from "path"
import { Flag } from "@/flag/flag"
import { Log } from "@/util/log"
import { CyxPaths } from "./paths"
import type { MessageV2 } from "@/session/message-v2"
import { Codegraph } from "./codegraph"
import { Wiki } from "./wiki"
import { CyxWatch } from "./watch"
import { MemoryPrivacy, type MemoryApproval, type Privacy } from "./memory/privacy"
import { MemoryCrypto } from "./memory/crypto"
import { randomUUID } from "node:crypto"
import { Lock } from "../util/lock"

const log = Log.create({ service: "cyxcode-memory" })

const MAX_ENTRIES = 200
const MAX_LOAD_CHARS = 2000
const PRUNE_DAYS = 30
const PRUNE_MIN_ACCESS = 3
const presetIDs = ["balanced", "strict", "public"] as const
const terms = [
  "auth",
  "bearer",
  "client",
  "credential",
  "jwt",
  "key",
  "oauth",
  "password",
  "private",
  "secret",
  "security",
  "token",
]

// --- Types ---

export type MemoryEntry = {
  id: string
  file: string
  tags: string[]
  summary: string
  created: string
  accessed: string
  accessCount: number
  privacy?: Privacy
}

export type MemoryIndex = {
  version: 1
  entries: MemoryEntry[]
}

export type MemoryPreset = {
  id: (typeof presetIDs)[number]
  name: string
  description: string
}

function norm(entry: MemoryEntry): MemoryEntry {
  return {
    ...entry,
    privacy: MemoryPrivacy.classify(entry),
  }
}

function safe(entries: MemoryEntry[], source: string): MemoryEntry[] {
  const blocked = entries.filter((entry) => norm(entry).privacy === "never_send")
  if (blocked.length > 0) {
    void CyxWatch.memory({
      action: "redact",
      source,
      count: blocked.length,
      redactions: ["never_send_memory"],
    }).catch(() => {})
  }
  return entries.map(norm).filter((entry) => entry.privacy !== "never_send")
}

function risky(entry: MemoryEntry): boolean {
  const text = `${entry.id} ${entry.file} ${entry.summary} ${entry.tags.join(" ")}`.toLowerCase()
  return terms.some((term) => text.includes(term))
}

function preset(entry: MemoryEntry, id: MemoryPreset["id"]): MemoryEntry {
  const item = norm(entry)
  if (item.privacy === "never_send") return item
  if (id === "strict") {
    return { ...item, privacy: risky(item) ? "never_send" : "sensitive" }
  }
  if (id === "public") {
    if (item.privacy === "sensitive") return item
    return { ...item, privacy: "public" }
  }
  return { ...item, privacy: risky(item) ? "sensitive" : "private" }
}

function approval(source: string, dir: string, entries: MemoryEntry[]): MemoryApproval {
  return {
    source,
    entries: entries.map((entry) => ({
      id: entry.id,
      path: path.join(dir, entry.file),
      privacy: norm(entry).privacy,
      summary: entry.summary,
    })),
  }
}

async function readContent(file: string): Promise<string> {
  return await MemoryCrypto.open(await fs.readFile(file, "utf-8"))
}

async function storeContent(file: string, content: string, privacy?: Privacy): Promise<void> {
  await fs.writeFile(file, await MemoryCrypto.store(content, privacy))
}

async function syncContent(dir: string, entries: MemoryEntry[]): Promise<void> {
  await Promise.all(entries.map(async (entry) => {
    const file = path.join(dir, entry.file)
    const text = await fs.readFile(file, "utf-8").catch(() => undefined)
    if (text === undefined) return
    await storeContent(file, text, norm(entry).privacy)
  }))
}

// --- File path resolution (centralized in CyxPaths) ---

function basePath(): string {
  return CyxPaths.memoryDir()
}

// --- Index I/O ---

/** Index files come with the repository, so an entry may only name a note inside its own directory. */
function valid(entry: Partial<MemoryEntry> | null): entry is MemoryEntry {
  return (
    typeof entry?.id === "string" &&
    typeof entry.file === "string" &&
    /^[^\\/:]+\.md$/i.test(entry.file) &&
    Array.isArray(entry.tags) &&
    typeof entry.summary === "string"
  )
}

function parse(raw: string): MemoryIndex | undefined {
  try {
    const idx = JSON.parse(raw) as Partial<MemoryIndex> | null
    if (!Array.isArray(idx?.entries)) return
    return { version: 1, entries: idx.entries.filter(valid).map(norm) }
  } catch {}
}

async function open(dir: string): Promise<MemoryIndex> {
  const raw = await fs.readFile(path.join(dir, "index.json"), "utf-8").catch(() => undefined)
  if (raw === undefined) return { version: 1, entries: [] }
  const idx = parse(raw)
  if (!idx) log.warn("Memory index is not readable", { dir })
  return idx ?? { version: 1, entries: [] }
}

/** Serialize the complete read/modify/write operation so concurrent saves keep every entry. */
async function change<T>(dir: string, fn: (data: MemoryIndex) => T | Promise<T>): Promise<T> {
  const file = path.join(dir, "index.json")
  await using _ = await Lock.file(file)
  const raw = await fs.readFile(file, "utf-8").catch((err: NodeJS.ErrnoException) => {
    if (err.code === "ENOENT") return undefined
    throw err
  })
  const idx = raw === undefined ? undefined : parse(raw)
  if (raw !== undefined && !idx) {
    // Keep a damaged index for recovery instead of replacing it with an empty one.
    const kept = path.join(dir, `index.damaged-${Date.now()}.json`)
    await fs.rename(file, kept)
    log.warn("Memory index was damaged and has been set aside", { kept })
  }
  const data = idx ?? { version: 1, entries: [] }
  const before = JSON.stringify(data)
  const result = await fn(data)
  if (JSON.stringify(data) !== before) await put(dir, data)
  return result
}

async function put(dir: string, data: MemoryIndex) {
  await fs.mkdir(dir, { recursive: true })
  const file = path.join(dir, "index.json")
  const tmp = `${file}.${randomUUID()}.tmp`
  try {
    await fs.writeFile(tmp, JSON.stringify(data, null, 2))
    await fs.rename(tmp, file)
  } finally {
    await fs.rm(tmp, { force: true })
  }
}

export namespace Memory {
  export function presets(): MemoryPreset[] {
    return [
      {
        id: "balanced",
        name: "Balanced",
        description: "Private by default; auth, secret, token, client, and security memories become sensitive.",
      },
      {
        id: "strict",
        name: "Strict",
        description: "Sensitive by default; auth, secret, token, client, and security memories become never_send.",
      },
      {
        id: "public",
        name: "Public",
        description: "Marks ordinary memories public while preserving sensitive and never_send entries.",
      },
    ]
  }

  export async function applyPreset(id: MemoryPreset["id"]) {
    if (!presetIDs.includes(id)) return undefined
    return edit(async (idx) => {
      const entries = idx.entries.map((entry) => preset(entry, id))
      const updated = entries.filter((entry, i) => entry.privacy !== norm(idx.entries[i]!).privacy).length
      await syncContent(basePath(), entries)
      idx.entries = entries
      return {
        preset: presets().find((item) => item.id === id)!,
        updated,
        entries,
      }
    })
  }

  export async function readIndex(): Promise<MemoryIndex> {
    return open(basePath())
  }

  /** Change the project index while holding its lock. Do not call other index writers from the callback. */
  export async function edit<T>(fn: (data: MemoryIndex) => T | Promise<T>): Promise<T> {
    return change(basePath(), fn)
  }

  /** Read one note's text. */
  export async function body(entry: MemoryEntry) {
    return readContent(path.join(basePath(), entry.file))
  }

  export function getBasePath(): string {
    return basePath()
  }

  export async function writeIndex(data: MemoryIndex): Promise<void> {
    await using _ = await Lock.file(path.join(basePath(), "index.json"))
    await put(basePath(), data)
  }

  export async function save(id: string, tags: string[], summary: string, content: string, scope: "project" | "global" = "project"): Promise<void> {
    const dir = scope === "global" ? CyxPaths.globalMemoryDir() : basePath()
    // Ids become file names.
    const file = id.replace(/[^\w.-]+/g, "-") + ".md"
    const saved = await change(dir, async (data) => {
      // Dedup by id, or by similar content (check summary overlap)
      if (data.entries.some((item) => item.id === id || item.summary === summary || item.file === file)) return false

      const entry = norm({
        id,
        file,
        tags,
        summary,
        created: new Date().toISOString().slice(0, 10),
        accessed: new Date().toISOString().slice(0, 10),
        accessCount: 0,
        privacy: "private",
      })

      // Write memory file
      await fs.mkdir(dir, { recursive: true })
      await storeContent(path.join(dir, file), content, entry.privacy)
      data.entries.push(entry)

      // Cap entries
      for (const oldest of data.entries.splice(0, Math.max(0, data.entries.length - MAX_ENTRIES))) {
        await fs.unlink(path.join(dir, oldest.file)).catch(() => {})
      }
      return true
    })
    if (!saved) return

    void CyxWatch.memory({
      action: "write",
      source: path.join(dir, file),
      bytes: Buffer.byteLength(content),
      count: 1,
    }).catch(() => {})

    log.debug("Saved memory", { id, tags, scope })
  }

  export function query(keywords: string[], entries: MemoryEntry[]): MemoryEntry[] {
    if (keywords.length === 0) return []

    const lower = keywords.map(k => k.toLowerCase())

    const scored = entries.map(entry => {
      let score = 0
      for (const tag of entry.tags) {
        const t = tag.toLowerCase()
        for (const kw of lower) {
          if (t === kw) score += 3
          else if (t.includes(kw) || kw.includes(t)) score += 1
        }
      }
      return { entry, score }
    })

    return scored
      .filter(s => s.score > 0)
      .sort((a, b) => b.score - a.score || b.entry.accessCount - a.entry.accessCount)
      .map(s => s.entry)
  }

  export async function load(entries: MemoryEntry[]): Promise<string> {
    let total = 0
    const parts: string[] = []

    for (const entry of safe(entries, "memory:project")) {
      if (total >= MAX_LOAD_CHARS) break
      try {
        const content = await readContent(path.join(basePath(), entry.file))
        const trimmed = content.trim()
        if (total + trimmed.length > MAX_LOAD_CHARS) {
          parts.push(trimmed.slice(0, MAX_LOAD_CHARS - total))
          total = MAX_LOAD_CHARS
        } else {
          parts.push(trimmed)
          total += trimmed.length
        }
        void CyxWatch.memory({
          action: "read",
          source: path.join(basePath(), entry.file),
          bytes: trimmed.length,
        }).catch(() => {})
      } catch {}
    }

    return parts.join("\n\n")
  }

  export async function get(id: string): Promise<{ entry: MemoryEntry; content: string } | undefined> {
    const idx = await readIndex()
    const entry = idx.entries.find((item) => item.id === id)
    if (!entry) return undefined
    const content = await readContent(path.join(basePath(), entry.file)).catch(() => "")
    return { entry, content }
  }

  export async function update(id: string, input: { privacy?: MemoryEntry["privacy"]; tags?: string[]; summary?: string }) {
    const next = await edit(async (idx) => {
      const pos = idx.entries.findIndex((entry) => entry.id === id)
      if (pos < 0) return undefined
      const entry = idx.entries[pos]!
      const next: MemoryEntry = {
        ...entry,
        privacy: MemoryPrivacy.classify({ ...entry, ...input }),
        tags: input.tags ?? entry.tags,
        summary: input.summary ?? entry.summary,
      }
      idx.entries[pos] = next
      await syncContent(basePath(), [next])
      return next
    })
    if (!next) return undefined
    void CyxWatch.memory({
      action: "write",
      source: path.join(basePath(), next.file),
      bytes: Buffer.byteLength(JSON.stringify(next)),
      count: 1,
    }).catch(() => {})
    return next
  }

  export async function remove(id: string) {
    const idx = await readIndex()
    const entry = idx.entries.find((item) => item.id === id)
    if (!entry) return false
    await edit(async (data) => {
      data.entries = data.entries.filter((item) => item.id !== id)
      await fs.unlink(path.join(basePath(), entry.file)).catch(() => {})
    })
    void CyxWatch.memory({
      action: "write",
      source: path.join(basePath(), entry.file),
      bytes: 0,
      count: 1,
    }).catch(() => {})
    return true
  }

  /** Load entries from a specific memory directory */
  async function loadFromDir(dir: string): Promise<{ index: MemoryIndex; dir: string }> {
    return { index: await open(dir), dir }
  }

  /** Load content from a specific directory */
  async function loadContent(entries: MemoryEntry[], dir: string): Promise<string> {
    let total = 0
    const parts: string[] = []
    for (const entry of safe(entries, dir === basePath() ? "memory:project" : "memory:global")) {
      if (total >= MAX_LOAD_CHARS) break
      try {
        const content = await readContent(path.join(dir, entry.file))
        const trimmed = content.trim()
        if (total + trimmed.length > MAX_LOAD_CHARS) {
          parts.push(trimmed.slice(0, MAX_LOAD_CHARS - total))
          total = MAX_LOAD_CHARS
        } else {
          parts.push(trimmed)
          total += trimmed.length
        }
        void CyxWatch.memory({
          action: "read",
          source: path.join(dir, entry.file),
          bytes: trimmed.length,
        }).catch(() => {})
      } catch {}
    }
    return parts.join("\n\n")
  }

  export async function relevant(msgs: MessageV2.WithParts[], opts: { approve?: (input: MemoryApproval) => Promise<void> } = {}): Promise<string[]> {
    try {
      const keywords = extractKeywords(msgs)
      if (keywords.length === 0) return []

      const results: string[] = []

      // Load global memories (lower priority)
      const globalDir = CyxPaths.globalMemoryDir()
      const globalData = await loadFromDir(globalDir)
      const globalMatches = query(keywords, globalData.index.entries)
      if (globalMatches.length > 0) {
        await opts.approve?.(approval("memory:global", globalDir, globalMatches))
        const globalContent = await loadContent(globalMatches, globalDir)
        if (globalContent.trim()) {
          results.push(`<global-memory>\n${globalContent}\n</global-memory>`)
          void CyxWatch.memory({
            action: "retrieve",
            source: "memory:global",
            bytes: globalContent.length,
            count: globalMatches.length,
          }).catch(() => {})
        }
      }

      // Load project memories (higher priority)
      const data = await readIndex()
      if (data.entries.length > 0) {
        const matches = query(keywords, data.entries)
        if (matches.length > 0) {
          await opts.approve?.(approval("memory:project", basePath(), matches))
          const content = await load(matches)
          if (content.trim()) {
            results.push(`<project-memory>\n${content}\n</project-memory>`)
            void CyxWatch.memory({
              action: "retrieve",
              source: "memory:project",
              bytes: content.length,
              count: matches.length,
            }).catch(() => {})

            // Update accessed timestamps for project memories. The index is part of the repository,
            // so on GitHub a mere question would end in a commit.
            const now = new Date().toISOString().slice(0, 10)
            const used = new Set(matches.map((match) => match.id))
            if (Flag.CYXCODE_CLIENT !== "github") await edit((idx) => {
              for (const entry of idx.entries.filter((item) => used.has(item.id))) {
                entry.accessed = now
                entry.accessCount++
              }
            }).catch((error) => log.warn("Failed to record memory access", { error }))
          }
        }
      }

      if (results.length > 0) {
        log.debug("Loaded memories", { keywords: keywords.slice(0, 5) })

        // Emit audit event for each loaded memory
        const totalChars = results.reduce((sum, r) => sum + r.length, 0)
        void CyxWatch.memory({
          action: "send",
          source: "memory:prompt-context",
          text: results.join("\n\n"),
          bytes: totalChars,
          count: results.length,
        }).catch(() => {})
        import("./audit")
          .then(({ CyxAudit }) => CyxAudit.record("cyxcode.memory.loaded", {
            memoryId: keywords.slice(0, 3).join("-"),
            tags: keywords.slice(0, 5),
            chars: totalChars,
          }))
          .catch(() => {})
      }

      return results
    } catch {
      return []
    }
  }

  export async function prune(): Promise<void> {
    const cutoff = Date.now() - PRUNE_DAYS * 24 * 60 * 60 * 1000
    const stale = (entry: MemoryEntry) =>
      new Date(entry.accessed).getTime() < cutoff && entry.accessCount < PRUNE_MIN_ACCESS
    const index = await readIndex()
    if (!index.entries.some(stale)) return
    await edit(async (data) => {
      const old = data.entries.filter(stale)
      data.entries = data.entries.filter((entry) => !stale(entry))
      await Promise.all(old.map((entry) => fs.unlink(path.join(basePath(), entry.file)).catch(() => {})))
      log.debug("Pruned memories", { removed: old.length })
    })
  }
}

// --- Keyword extraction ---

function extractKeywords(msgs: MessageV2.WithParts[]): string[] {
  const keywords = new Set<string>()

  // Extract from recent messages (last 5)
  const recent = msgs.slice(-5)
  for (const msg of recent) {
    for (const part of msg.parts) {
      // Text parts — extract words
      if (part.type === "text" && !part.synthetic) {
        const words = part.text
          .split(/[\s,;:(){}[\]'"]+/)
          .filter(w => w.length > 2 && w.length < 50)
          .filter(w => /^[a-zA-Z]/.test(w))
        for (const w of words) keywords.add(w.toLowerCase())
      }

      // Tool parts — extract file paths
      if (part.type === "tool" && part.state.status === "completed") {
        const input = part.state.input
        if (input?.filePath ?? input?.file_path) {
          const fp = String(input.filePath ?? input.file_path)
          keywords.add(path.basename(fp).toLowerCase())
          keywords.add(path.basename(fp, path.extname(fp)).toLowerCase())
        }
        if (input?.pattern) {
          keywords.add(String(input.pattern).toLowerCase())
        }
        if (input?.command) {
          const cmd = String(input.command)
          const parts = cmd.split(/\s+/).slice(0, 3)
          for (const p of parts) {
            if (p.length > 2) keywords.add(p.toLowerCase())
          }
        }
      }
    }
  }

  // Remove common stop words
  const stop = new Set(["the", "and", "for", "are", "but", "not", "you", "all", "can", "has", "her",
    "was", "one", "our", "out", "this", "that", "with", "have", "from", "they", "been",
    "said", "each", "which", "their", "will", "other", "about", "many", "then", "them",
    "let", "run", "use", "try", "also", "just", "how", "its", "may", "new", "now", "old",
    "see", "way", "who", "did", "get", "got", "had", "him", "his", "she", "too", "any"])

  return [...keywords].filter(k => !stop.has(k))
}

// --- Auto-capture from compaction ---

async function captureFromCompaction(sessionID: string) {
  try {
    // Memories are offered to every model, so they must not carry what only a trusted one may see.
    const { Confidential } = await import("./watch/confidential")
    if (await Confidential.marked(sessionID)) return
    const { MessageV2 } = await import("@/session/message-v2")
    const msgs: MessageV2.WithParts[] = []
    for await (const msg of MessageV2.stream(sessionID as any)) {
      msgs.push(msg)
    }

    // Find compaction summary message
    const summary = msgs.find(m => m.info.role === "assistant" && (m.info as any).summary === true)
    if (!summary) return

    const text = summary.parts
      .filter((p): p is MessageV2.TextPart => p.type === "text")
      .map(p => p.text)
      .join("\n")

    if (!text.trim()) return

    // Parse sections
    const discoveries = extractSection(text, "Discoveries")
    const files = extractSection(text, "Relevant files")

    // Save discoveries as memories
    if (discoveries) {
      const lines = discoveries.split("\n").filter(l => l.trim().length > 10)
      for (const line of lines.slice(0, 5)) {
        const clean = line.replace(/^[-*]\s*/, "").trim()
        if (clean.length < 10) continue
        const tags = extractTagsFromText(clean)
        const id = "discovery-" + hash(clean)
        await Memory.save(id, tags, clean.slice(0, 80), clean)
      }
    }

    // Save file knowledge as memories
    if (files) {
      const lines = files.split("\n").filter(l => l.trim().length > 5)
      for (const line of lines.slice(0, 10)) {
        const clean = line.replace(/^[-*]\s*/, "").trim()
        if (clean.length < 5) continue
        const tags = extractTagsFromText(clean)
        const id = "file-" + hash(clean)
        await Memory.save(id, tags, clean.slice(0, 80), clean)
      }
    }

    await captureWikiDiscoveries(sessionID, discoveries, files)

    log.debug("Captured memories from compaction", { sessionID })
  } catch (e) {
    log.warn("Failed to capture memories from compaction", { error: e })
  }
}

async function captureWikiDiscoveries(sessionID: string, discoveries: string | null, files: string | null) {
  const lines = discoveries
    ? discoveries.split("\n").map((line) => line.replace(/^[-*]\s*/, "").trim()).filter((line) => line.length > 10)
    : []
  const refs = files
    ? files.split("\n").map((line) => line.replace(/^[-*]\s*/, "").trim()).filter((line) => line.length > 3)
    : []
  if (lines.length === 0 && refs.length === 0) return

  const code = await Codegraph.readIndex()
  const keys = [...new Set([
    ...extractTagsFromText(`${lines.join(" ")} ${refs.join(" ")}`),
    ...refs.flatMap((ref) => [path.basename(ref).toLowerCase(), path.basename(ref, path.extname(ref)).toLowerCase()]),
  ])].slice(0, 12)
  const filesHit = Codegraph.query(keys, code.files).slice(0, 5)
  const hot = Codegraph.hotspots(code.files, 5)
  const wiki = await Wiki.readIndex()

  const text = [
    `# Session Discoveries`,
    "",
    `Captured from session: ${sessionID}`,
    "",
    lines.length > 0
      ? ["## Discoveries", ...lines.slice(0, 8).map((line) => `- ${line}`), ""].join("\n")
      : "",
    refs.length > 0
      ? ["## Relevant files", ...refs.slice(0, 10).map((line) => `- \`${line}\``), ""].join("\n")
      : "",
    filesHit.length > 0
      ? ["## Code matches", ...filesHit.map((file) => `- \`${file.path}\``), ""].join("\n")
      : "",
    hot.length > 0
      ? ["## Dense code areas", ...hot.map((file) => `- \`${file.path}\``), ""].join("\n")
      : "",
  ]
    .filter(Boolean)
    .join("\n")
    .trim()

  if (!text) return

  const tags = extractTagsFromText(`${lines.join(" ")} ${refs.join(" ")} ${filesHit.map((file) => file.title).join(" ")}`)
  const related = [
    ...Wiki.query(tags, wiki.pages),
    ...filesHit.flatMap((file) => Wiki.query([file.title, path.basename(file.path, path.extname(file.path)).replace(/[-_]+/g, " ")], wiki.pages)),
  ]
    .filter((page, i, arr) => arr.findIndex((item) => item.id === page.id) === i)
    .slice(0, 5)

  const body = [
    text,
    "",
    related.length > 0
      ? ["## Related notes", ...related.map((page) => `- [[${page.title}]]`), ""].join("\n")
      : "",
  ]
    .filter(Boolean)
    .join("\n")
    .trim()

  await Wiki.upsert({
    title: "Session Discoveries",
    body,
    tags: [...new Set(["discoveries", ...tags])].slice(0, 16),
  })
}

function extractSection(text: string, heading: string): string | null {
  const regex = new RegExp(`^##\\s*${heading}[\\s\\S]*?(?=^##\\s|(?![\\s\\S]))`, "mi")
  const match = text.match(regex)
  if (!match) return null
  // Remove the heading line itself
  return match[0].replace(/^##.*\n/, "").trim()
}

function extractTagsFromText(text: string): string[] {
  const tags = new Set<string>()

  // File paths
  const paths = text.match(/[\w./]+\.[a-z]{1,4}/gi) || []
  for (const p of paths) {
    tags.add(path.basename(p).toLowerCase())
    tags.add(path.basename(p, path.extname(p)).toLowerCase())
  }

  // Technology keywords
  const techWords = text.match(/\b(react|vue|angular|express|fastify|drizzle|prisma|sqlite|postgres|redis|docker|kubernetes|terraform|ansible|nginx|jwt|oauth|bcrypt|webpack|vite|bun|npm|yarn|pnpm|git|python|flask|django|rust|cargo|go|java|gradle|maven)\b/gi) || []
  for (const t of techWords) tags.add(t.toLowerCase())

  // Significant words (4+ chars, not common)
  const words = text.split(/[\s,;:(){}[\]'"]+/).filter(w => w.length >= 4 && /^[a-zA-Z]/.test(w))
  for (const w of words.slice(0, 5)) tags.add(w.toLowerCase())

  return [...tags]
}

function hash(str: string): string {
  let h = 0
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0
  }
  return Math.abs(h).toString(36)
}

// --- Init ---

export async function initMemoryCapture() {
  const [{ Bus }, { SessionCompaction }] = await Promise.all([import("@/bus"), import("@/session/compaction")])
  Bus.subscribe(SessionCompaction.Event.Compacted, async (event) => {
    await captureFromCompaction(event.properties.sessionID)
  })

  // Prune on startup
  await Memory.prune()
}
