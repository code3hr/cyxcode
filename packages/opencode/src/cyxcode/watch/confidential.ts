/**
 * Keeps a project's confidential files and names away from models the owner has not trusted.
 *
 * Tools refuse protected paths, and everything sent to a model passes through `gate`, which also
 * catches text that arrived another way: shell output, attachments, memory, or an earlier model.
 */
import { createHmac, randomBytes } from "crypto"
import fs from "fs/promises"
import fss from "fs"
import path from "path"
import { text as read } from "node:stream/consumers"
import ignore from "ignore"
import type { Provider } from "../../provider/provider"
import type { SessionID } from "../../session/schema"
import { Ripgrep } from "../../file/ripgrep"
import { Process } from "../../util/process"
import { Wildcard } from "../../util/wildcard"
import { MemoryCrypto } from "../memory/crypto"
import { CyxPaths } from "../paths"
import { quote } from "../quote"
import { HELD, Secrets } from "../secrets"
import { CyxWatch } from "../watch"
import { prepare } from "./dir"
import { hostname } from "./host"
import { WatchPolicy } from "./policy"

type Ref = Pick<Provider.Model, "providerID" | "id" | "api">
type File = { stamp: string; rows: bigint[]; hash: string }

const MAX = 20 * 1024 * 1024
const removed = /\[confidential: \d+ lines? removed\]/
const masked = /\[REDACTED:\w+:\d+\]/g
const writes = ["write", "edit", "multiedit", "apply_patch"]
// The one in the notes below.
const EXAMPLE = "0123456789"
const network = ["webfetch", "websearch", "codesearch", "task", "list_mcp_resources", "read_mcp_resource"]

const files = new Map<string, File>()
// What the user typed as a password or key in a session, and its stand-in.
const vaults = new Map<string, Map<string, string>>()
// Stand-ins in what the AI wrote in a session: the ones it believes to work.
const used = new Map<string, Set<string>>()
const seen = new Set<string>()
// For a project folder that cannot be written to: the stand-ins then change when CyxCode restarts.
const spare = randomBytes(32).toString("base64url")

export class ConfidentialError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ConfidentialError"
  }
}

const digest = (data: string | Uint8Array) => new Bun.CryptoHasher("sha256").update(data).digest("hex")
const posix = (file: string) => file.replaceAll("\\", "/")

/** A line as compared: without line numbers, diff signs or spacing. */
function norm(row: string) {
  return row
    .replace(/^\s*(?:Line )?\d+[:|]\s?/, "")
    .replace(/^[+-]/, "")
    .replace(/\s+/g, " ")
    .trim()
}

/** Short lines and imports appear in every file, so they identify nothing. */
function telling(row: string) {
  if (row.length < 12 || row.replace(/[^\p{L}\p{N}]/gu, "").length < 8) return false
  return !/^(?:import|from|export \*|export \{|#include|using|use|package|require)\b/.test(row)
}

function matcher(paths: string[]) {
  const rules = ignore().add(paths)
  const root = CyxPaths.projectRoot()
  const inside = (base: string, file: string) => {
    const rel = posix(path.relative(base, file))
    if (!rel || rel.startsWith("../") || rel === ".." || path.isAbsolute(rel)) return false
    // "src/engine/**" protects the directory itself too.
    return rules.ignores(rel) || rules.ignores(`${rel}/_`)
  }
  return (file: string, cwd = root) => {
    const full = path.resolve(cwd, file.replace(/^\/([a-z])\//i, "$1:/"))
    if (inside(root, full)) return true
    if (!fss.existsSync(full)) return false
    // A link elsewhere may point at a protected file.
    return inside(fss.realpathSync(root), fss.realpathSync(full))
  }
}

async function index(paths: string[]): Promise<{ files: string[]; rows: Set<bigint>; hashes: Set<string> }> {
  if (paths.length === 0) return { files: [], rows: new Set<bigint>(), hashes: new Set<string>() }
  const root = CyxPaths.projectRoot()
  const globs = paths.flatMap((item) => [item, `${item.replace(/\/+$/, "")}/**`])
  const proc = Process.spawn(
    [
      await Ripgrep.filepath(),
      "--files",
      "--hidden",
      "--no-ignore",
      ...[...globs, "!.git", "!node_modules"].flatMap((item) => ["--glob", item]),
    ],
    { cwd: root, stdout: "pipe", stderr: "pipe" },
  )
  if (!proc.stdout) throw new ConfidentialError("Could not list the confidential files, so nothing was sent.")
  const out = (await read(proc.stdout)).split(/\r?\n/).filter(Boolean)
  // ripgrep exits with 1 when no file matches.
  if ((await proc.exited) > 1) throw new ConfidentialError("Could not list the confidential files, so nothing was sent.")
  const match = matcher(paths)
  const list = out.filter((file) => match(file)).map(posix)
  const all = await Promise.all(list.map((file) => load(path.join(root, file))))
  return {
    files: list.toSorted(),
    rows: new Set(all.flatMap((item) => item?.rows ?? [])),
    hashes: new Set(all.flatMap((item) => (item ? [item.hash] : []))),
  }
}

async function load(file: string) {
  const stat = await fs.stat(file).catch(() => undefined)
  if (!stat?.size || stat.size > MAX) return
  const stamp = `${stat.mtimeMs}:${stat.size}`
  const hit = files.get(file)
  if (hit?.stamp === stamp) return hit
  const data = await fs.readFile(file)
  const rows = data.includes(0)
    ? []
    : data
        .toString("utf-8")
        .split(/\r?\n/)
        .map(norm)
        .filter(telling)
        .map((row) => BigInt(Bun.hash(row)))
  const next = { stamp, rows, hash: digest(data) }
  files.set(file, next)
  return next
}

/** Every common spelling of a name: "Project Falcon", projectFalcon, project_falcon. */
function spelling(terms: string[]) {
  if (terms.length === 0) return
  const words = (term: string) =>
    term
      .split(/[\s_-]+/)
      .filter(Boolean)
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("[\\s_-]*")
  return new RegExp(terms.toSorted((a, b) => b.length - a.length).map(words).join("|"), "gi")
}

function marks() {
  return path.join(CyxPaths.projectDir(), "cyxwatch", "confidential-sessions.txt")
}

export namespace Confidential {
  export const NOTICE = [
    "Parts of this project are confidential and are withheld from you.",
    `Text such as "[confidential: 3 lines removed]" and names such as CONFIDENTIAL_${EXAMPLE} stand in for them.`,
    "Copy those names exactly where you need them, and do not try to recover what they hide.",
  ].join(" ")

  export const SECRETS = [
    `Passwords and keys that the user typed are withheld from you. Text such as SECRET_${EXAMPLE} stands in for each one.`,
    "In files you write and commands you run, use that text exactly: CyxCode puts the real value there, and quotes it in commands. In a script, put it in single quotes.",
    "It does not work in web requests, subagents or other tools. Do not try to find out or print the real value.",
    'When you talk to the user, say "your password" or "your key" instead.',
  ].join(" ")

  /** As after a restart. */
  export const forget = () => {
    Secrets.names.clear()
    vaults.clear()
    used.clear()
  }

  /** Local means this computer. Ollama also serves cloud models through its local address. */
  export async function local(model: Ref) {
    const { Provider } = await import("../../provider/provider")
    const provider = await Provider.getProvider(model.providerID as Provider.Model["providerID"])
    const url = provider?.options?.baseURL || model.api.url
    if (typeof url !== "string" || !URL.canParse(url)) return false
    if (/[:-]cloud$/i.test(model.id) || /[:-]cloud$/i.test(model.api.id)) return false
    const host = hostname(url)
    return host === "localhost" || host === "::1" || host.startsWith("127.")
  }

  async function listed(model: Ref, list: string[]) {
    const name = `${model.providerID}/${model.id}`
    if (list.some((item) => item !== "local" && Wildcard.match(name, item))) return true
    return list.includes("local") && (await local(model))
  }

  function same(sessionID: string) {
    return fss.existsSync(marks()) && fss.readFileSync(marks(), "utf-8").split("\n").includes(sessionID)
  }

  /** Remember that a trusted model saw confidential material in this session. */
  export function mark(sessionID: string) {
    if (same(sessionID)) return
    prepare()
    fss.appendFileSync(marks(), `${sessionID}\n`)
  }

  /** Whether this session, or one it was started from, holds confidential material. */
  export async function marked(sessionID: string): Promise<boolean> {
    if (!WatchPolicy.confidential()) return false
    if (same(sessionID)) return true
    const { Session } = await import("../../session")
    const info = await Session.get(sessionID as SessionID).catch(() => undefined)
    return info?.parentID ? marked(info.parentID) : false
  }

  /** Files the current rules protect, relative to the project. */
  export async function list() {
    return (await index(WatchPolicy.confidential()?.paths ?? [])).files
  }

  /** Leaves protected files out of a search, and says so: otherwise the model keeps looking for them. */
  export async function hidden(model?: Ref) {
    const cfg = WatchPolicy.confidential()
    const held = new Set<string>()
    if (!cfg?.paths.length || (model && (await listed(model, cfg.trusted)))) return { test: () => false, note: () => "", skipped: "" }
    const match = matcher(cfg.paths)
    return {
      test: (file: string) => {
        if (!match(file)) return false
        held.add(file)
        return true
      },
      note: () =>
        held.size
          ? `\n\n(${held.size} matching ${held.size === 1 ? "file is" : "files are"} confidential and not shared with this model. Do not look for ${held.size === 1 ? "it" : "them"}.)`
          : "",
      /** For content searches: the same text every time, since a count would confirm guesses about the content. */
      skipped: "\n\n(Confidential files were not searched.)",
    }
  }

  /** Check a tool call before it runs, and put real names back into its arguments. */
  export async function call<T>(
    tool: string,
    args: T,
    ctx: { sessionID: string; model?: Ref; cwd: () => string },
  ): Promise<T> {
    // Each call in a batch comes through here by itself, and only then it is known where a value goes.
    if (tool === "batch") return args
    const cfg = WatchPolicy.confidential()
    const input = JSON.stringify(args)
    if (writes.includes(tool) && removed.test(input))
      throw new ConfidentialError(
        "This change contains a placeholder for confidential lines and would overwrite them. Edit only the parts you can see.",
      )
    const str = (key: string) => {
      const value = (args as Record<string, unknown>)[key]
      return typeof value === "string" ? [value] : []
    }
    await Promise.all(
      (writes.includes(tool) ? str("filePath") : []).map(async (file) => {
        const held = input.match(masked)
        if (!held) return
        const old = await fs.readFile(path.resolve(ctx.cwd(), file), "utf-8").catch(() => undefined)
        if (old !== undefined && !held.every((item) => old.includes(item)))
          throw new ConfidentialError(
            "This change contains a placeholder for a hidden secret and would overwrite the real one. Edit only the parts you can see.",
          )
      }),
    )
    const command = str("command")[0]
    if ([...writes, "bash"].includes(tool)) {
      const held = used.get(ctx.sessionID)
      const lost = (input.match(HELD) ?? []).filter((id) => !id.endsWith(EXAMPLE) && !Secrets.names.has(id) && held?.has(id))
      const old = await Promise.all(
        [...str("filePath"), ...str("patchText").flatMap(patched)].map((file) =>
          fs.readFile(path.resolve(ctx.cwd(), file), "utf-8").catch(() => ""),
        ),
      )
      const gone = lost.find((id) => !old.some((text) => text.includes(id)))
      if (gone)
        throw new ConfidentialError(
          `CyxCode no longer knows the real value behind ${gone}, so nothing was changed. Ask the user to type it again.`,
        )
    }
    if (!network.includes(tool))
      args = walk(args, (text) => text.replace(HELD, (id) => Secrets.names.get(id) ?? id)) as T
    const ready = async () => {
      if (tool !== "bash" || command === undefined || str("command")[0] === command) return args
      return { ...args, command: await fill(command) }
    }
    if (!cfg?.paths.length) return ready()

    const dir = str("workdir")[0]
    const base = ctx.cwd()
    const cwd = dir ? path.resolve(base, dir) : base
    const match = matcher(cfg.paths)
    const targets = [
      ...["filePath", "path", "workdir"].flatMap(str),
      ...str("patchText").flatMap(patched),
    ]
    const words = str("command").flatMap((text) => [
      ...text.split(/[\s"'`;|&<>()=,]+/),
      ...text.split(/[\s"'`;|&<>()=,:]+/),
    ])
    const hit =
      targets.find((file) => match(file, base)) ??
      words.filter((word) => word && !word.startsWith("-")).find((word) => match(word, cwd))
    if (!hit) return ready()
    if (!ctx.model || !(await listed(ctx.model, cfg.trusted)))
      throw new ConfidentialError(
        `${hit} is confidential in this project and is not shared with this model. Continue without it, or ask the user to do this part.`,
      )
    mark(ctx.sessionID)
    return ready()
  }

  /** The command with real values, each quoted for its place. */
  async function fill(command: string) {
    const { Shell } = await import("../../shell/shell")
    const { parser } = await import("../../tool/bash")
    const tree = /(?:^|[\\/])(?:ba|z|da|k)?sh(?:\.exe)?$/i.test(Shell.acceptable())
      ? (await parser()).parse(command)
      : undefined
    const real = tree
      ? quote(tree, command, HELD, (id) => Secrets.names.get(id))
      : command.replace(HELD, (id) => Secrets.names.get(id) ?? id)
    const risky = !tree && (command.match(HELD) ?? []).some((id) => /[^\w@+=:,./-]/.test(Secrets.names.get(id) ?? ""))
    if (real !== undefined && !risky) return real
    throw new ConfidentialError(
      "The real value has signs that would change this command, so it was not run. Put the value in a file with the write tool and use that file.",
    )
  }

  /** A subagent's answer may describe what it saw, so it follows the same rule as the files. */
  export async function handoff(input: { from: string; to: string; model?: Ref }) {
    const cfg = WatchPolicy.confidential()
    if (!cfg || !(await marked(input.from))) return
    if (!input.model || !(await listed(input.model, cfg.trusted)))
      throw new ConfidentialError(
        "The subagent worked with confidential files, so its answer is not shared with this model.",
      )
    mark(input.to)
  }

  /** Prepare to send a session to a model. Throws when the owner's rules do not allow it. */
  export async function gate(model: Ref, sessionID?: string) {
    const cfg = WatchPolicy.confidential()
    const name = `${model.providerID}/${model.id}`
    const plain = {
      active: false,
      text: (text: string) => text,
      value: <T>(value: T) => value,
      holds: (_messages: unknown) => false,
    }
    if (cfg?.models && !(await listed(model, cfg.models)))
      throw new ConfidentialError(
        `This project does not allow ${name}. Allowed models: ${cfg.models.join(", ") || "none"} (CyxWatch policy).`,
      )
    const key = await MemoryCrypto.secret().catch(() => spare)
    const hold = (kind: string, value: string) => {
      const id = `${kind}_${createHmac("sha256", key).update(value).digest("hex").slice(0, 10)}`
      Secrets.names.set(id, value)
      return id
    }
    // A model on this computer sends nothing away, so it gets what the user typed.
    const open = cfg ? await listed(model, cfg.trusted) : await local(model)
    const vault = vaults.get(sessionID ?? "") ?? new Map<string, string>()
    const mine = used.get(sessionID ?? "") ?? new Set<string>()
    if (sessionID) used.set(sessionID, mine)
    const note = (input: string) => {
      input.match(HELD)?.forEach((id) => mine.add(id))
      return input
    }
    // The whole history is read more than once for each request.
    const memo = new Map<string, ReturnType<typeof Secrets.redact>>()
    const redact = (input: string, typed: boolean) => {
      const id = `${typed}:${input}`
      const out = memo.get(id) ?? Secrets.redact(input, (_name, _count, value) => hold("SECRET", value), typed)
      memo.set(id, out)
      return out
    }
    const learn = (input: string, typed = false) => {
      if (typed)
        Secrets.redact(
          input,
          (_name, _count, value) => {
            const id = hold("SECRET", value)
            vault.set(value, id)
            return id
          },
          true,
        )
      return input
    }
    const clean = (input: string, typed = false) => {
      if (open) return input
      const out = redact(input, typed)
      const count = Array.from(out.found.values()).reduce((sum, item) => sum + item, 0)
      const id = `${sessionID}:${name}:secret:${count}`
      const text = Secrets.cover(out.content, vault)
      if (count === 0 || seen.has(id)) return text
      seen.add(id)
      void CyxWatch.secret({ source: `model:${name}`, detectors: Array.from(out.found.keys()), count }).catch(() => {})
      return text
    }
    /** What the user typed is also read for sentences such as "my password is ...". */
    const each = <T>(value: T, text: Clean, attachment?: Attach) => {
      if (!Array.isArray(value)) return walk(value, text, attachment) as T
      const part = (item: Item) => {
        const typed = item?.role === "user" || item?.toolName === "question"
        return walk(item, (input) => text(input, typed), attachment)
      }
      return value.map((item: Item) =>
        item?.role === "tool" && Array.isArray(item.content) ? { ...item, content: item.content.map(part) } : part(item),
      ) as T
    }
    /** First collects what was typed: a password may be repeated before or after the sentence that names it. */
    const chat = <T>(value: T, text: Clean, attachment?: Attach) => {
      if (!open) each(value, learn)
      if (Array.isArray(value)) value.filter((item: Item) => item?.role === "assistant").forEach((item) => walk(item, note))
      return each(value, text, attachment)
    }
    const holds = (messages: unknown) => !open && /\bSECRET_[0-9a-f]{10}\b/.test(JSON.stringify(chat(messages, clean)))
    const words = spelling(cfg?.terms ?? [])
    if (!open && sessionID && !vaults.has(sessionID)) {
      // After a summary or a restart the request no longer has the message in which something was typed.
      await recall(sessionID, (input, typed, own) => {
        if (own) note(input)
        learn(input, typed)
        redact(input, typed)
        if (words) for (const hit of input.matchAll(words)) hold("CONFIDENTIAL", hit[0])
      })
      vaults.set(sessionID, vault)
    }
    if (!cfg || (cfg.paths.length === 0 && cfg.terms.length === 0))
      return { active: false, text: (text: string) => clean(text), value: <T>(value: T) => chat(value, clean, (part) => part), holds }
    const trusted = open
    if (!trusted && sessionID && (await marked(sessionID)))
      throw new ConfidentialError(
        `This session contains confidential material seen by a trusted model, so it cannot continue with ${name}. Start a new session, or switch back.`,
      )

    const data = await index(cfg.paths)
    const match = matcher(cfg.paths)
    const terms = spelling(cfg.terms)
    const found = (count: number) => {
      if (trusted) {
        if (sessionID) mark(sessionID)
        return
      }
      const id = `${sessionID}:${name}:${count}`
      if (seen.has(id)) return
      seen.add(id)
      void CyxWatch.secret({ source: `model:${name}`, detectors: ["confidential"], count }).catch(() => {})
    }

    const text = (input: string, typed = false) => {
      const lines = cfg.paths.length ? strip(input, data.rows, match) : { text: input, count: 0 }
      if (lines.count) found(lines.count)
      // A trusted model gets the original, but the session must not move to another model later.
      if (trusted) return input
      const base = clean(lines.text, typed)
      const out = terms ? base.replace(terms, (word) => hold("CONFIDENTIAL", word)) : base
      if (out !== base) found(1)
      return out
    }
    const attachment = (part: Record<string, unknown>) => {
      const raw = part.data
      const bytes =
        raw instanceof Uint8Array
          ? raw
          : typeof raw === "string"
            ? Buffer.from(raw.replace(/^data:[^,]*,/, ""), "base64")
            : undefined
      if (!bytes || !data.hashes.has(digest(bytes))) return part
      found(1)
      return trusted ? part : { type: "text", text: "[confidential: attachment removed]" }
    }
    return { active: !trusted, text: (input: string) => text(input), value: <T>(value: T) => chat(value, text, attachment), holds }
  }
}

type Attach = (part: Record<string, unknown>) => Record<string, unknown>
type Clean = (text: string, typed?: boolean) => string
type Item = { role?: string; toolName?: string; content?: unknown } | undefined

const patched = (text: string) =>
  Array.from(text.matchAll(/^\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+)$/gm), (hit) => hit[1].trim())

/** Reads everything stored for a session and the ones it was started from. */
async function recall(sessionID: string, text: (text: string, typed: boolean, own: boolean) => void): Promise<void> {
  const { Session } = await import("../../session")
  const info = await Session.get(sessionID as SessionID).catch(() => undefined)
  if (!info) return
  for (const msg of await Session.messages({ sessionID: info.id }))
    for (const part of msg.parts) {
      const typed = msg.info.role === "user" || (part.type === "tool" && part.tool === "question")
      const read = (value: unknown, own: boolean) =>
        walk(value, (input) => {
          if (!input.startsWith("data:")) text(input, typed, own)
          return input
        })
      if (part.type !== "tool") read(part, msg.info.role === "assistant")
      if (part.type === "tool") read(part.state.input, true)
      if (part.type === "tool" && part.state.status === "completed") read(part.state.output, false)
    }
  if (info.parentID) await recall(info.parentID, text)
}

function walk(value: unknown, text: (text: string) => string, attachment?: Attach): unknown {
  if (typeof value === "string") return text(value)
  if (Array.isArray(value)) return value.map((item) => walk(item, text, attachment))
  if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return value
  const part = value as Record<string, unknown>
  if (attachment && (part.type === "file" || part.type === "media" || part.type === "image-data" || part.type === "file-data"))
    return attachment(part)
  // Providers sign their own reasoning and reject it when it changes.
  if (attachment && part.type === "reasoning" && part.providerOptions) return part
  return Object.fromEntries(
    Object.entries(part).map(([key, item]) => [
      key,
      attachment && key === "input" ? walk(item, text) : attachment && ["type", "role", "toolCallId", "toolName", "providerOptions", "mediaType"].includes(key)
        ? item
        : walk(item, text, attachment),
    ]),
  )
}

/** Remove what can be traced to a protected file, and say how much was removed. */
function strip(input: string, rows: Set<bigint>, match: (file: string) => boolean) {
  const tally = { count: 0 }
  const drop = (note: string) => {
    tally.count++
    return note
  }
  const text = input
    // A diff also shows older versions, which are no longer in the files.
    .split(/^(?=diff --git )/m)
    .map((part) => {
      const head = part.match(/^diff --git "?a\/(.+?)"? "?b\/(.+?)"?\r?$/m)
      return part.startsWith("diff --git ") && head && (match(head[1]) || match(head[2]))
        ? drop("[confidential: diff removed]\n")
        : part
    })
    .join("")
    .replace(/<graph-node\b[^>]*>[\s\S]*?<\/graph-node>/g, (block) => {
      const file = block.match(/^Path: (.+)$/m)?.[1]
      return file && match(file.trim()) ? drop("[confidential: entry removed]") : block
    })
    .replace(/<(wiki-note|wiki-page)\b[^>]*?\bpath="([^"]+)"[\s\S]*?<\/\1>/g, (block, _tag, file: string) =>
      match(file) ? drop("[confidential: entry removed]") : block,
    )

  const lines = text.split("\n")
  const items = lines.map((raw) => {
    const row = norm(raw)
    const file = raw.match(/^((?:[A-Za-z]:)?[^\s:]+)[:-]\d+[:-]/)?.[1]
    if (file && match(file)) return { known: true, hit: true, size: 40 }
    const known = telling(row)
    return { known, hit: known && rows.has(BigInt(Bun.hash(row))), size: row.length }
  })
  const order = items.flatMap((item, i) => (item.known ? [i] : []))
  // One short matching line may be coincidence; a long one, or two in a row, is not.
  const out = new Set(
    order.filter((i, n) => {
      if (!items[i].hit) return false
      if (items[i].size >= 40) return true
      return [order[n - 1], order[n + 1]].some((near) => near !== undefined && Math.abs(near - i) <= 3 && items[near].hit)
    }),
  )
  if (out.size === 0) return { text, count: tally.count }
  // Closing brackets and blank lines between removed lines go with them.
  const hits = [...out]
  hits.slice(1).forEach((end, n) => {
    if (end - hits[n] > 4) return
    for (const i of Array.from({ length: end - hits[n] - 1 }, (_, k) => hits[n] + 1 + k)) if (!items[i].known) out.add(i)
  })
  const kept: string[] = []
  const run = { size: 0 }
  const flush = () => {
    if (run.size) kept.push(`[confidential: ${run.size} ${run.size === 1 ? "line" : "lines"} removed]`)
    run.size = 0
  }
  lines.forEach((line, i) => {
    if (out.has(i)) return void run.size++
    flush()
    kept.push(line)
  })
  flush()
  return { text: kept.join("\n"), count: tally.count + out.size }
}
