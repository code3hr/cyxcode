/**
 * @fileoverview CyxWatch runtime observability layer.
 *
 * Phase 1:
 * - record shell commands and file access
 * - persist local JSONL events
 * - provide a small CLI summary
 */

import fs from "fs/promises"
import fss from "fs"
import path from "path"
import { Context } from "../util/context"
import { Filesystem } from "../util/filesystem"
import { Global } from "../global"
import { CyxPaths } from "./paths"
import { Secrets } from "./secrets"
import { WatchPolicy } from "./watch/policy"
import { prepare } from "./watch/dir"
import { hostname } from "./watch/host"
import { WatchStore, type WatchQuery } from "./watch/store"

type Scope = {
  sessionID?: string
  messageID?: string
  prompt?: string
  /** Targets the user approved for the tool call that is running. */
  approved?: Set<string>
}

export type WatchKind =
  | "file.read"
  | "file.write"
  | "shell.command"
  | "network.outbound"
  | "network.websocket"
  | "prompt.turn"
  | "output.secret"
  | "memory.read"
  | "memory.write"
  | "memory.retrieve"
  | "memory.embed"
  | "memory.send"
  | "memory.redact"

export type WatchAlertKind =
  | "policy_violation"
  | "sensitive_access"
  | "network_exfil"
  | "prompt_drift"
  | "repeated_sensitive"

export type WatchAlert = {
  id: string
  ts: number
  kind: WatchAlertKind
  title: string
  summary: string
  risk: number
  flags: string[]
  decision: WatchDecision
  eventID: string
  project?: string
  sessionID?: string
  messageID?: string
  prompt?: string
  path?: string
  cmd?: string
  host?: string
}

export type WatchDecision = "allow" | "warn" | "require-approval" | "block"

export type WatchGuard = {
  decision: WatchDecision
  risk: number
  flags: string[]
  reason?: string
}

export class WatchBlockedError extends Error {
  readonly guard: WatchGuard

  constructor(guard: WatchGuard) {
    super(`CyxWatch blocked operation: ${guard.reason ?? (guard.flags.join(", ") || guard.decision)}`)
    this.name = "CyxWatchBlockedError"
    this.guard = guard
  }
}

export type WatchEntry = {
  id: string
  ts: number
  kind: WatchKind
  project?: string
  sessionID?: string
  messageID?: string
  prompt?: string
  text?: string
  summary?: string
  path?: string
  host?: string
  method?: string
  cmd?: string
  bytes?: number
  risk: number
  flags: string[]
  decision?: WatchDecision
}

export type WatchReport = {
  period: {
    name: "1h" | "1d" | "7d" | "30d" | "all"
    start: string
    end: string
  }
  total: number
  prompt: number
  shell: number
  read: number
  write: number
  network: number
  risky: number
  risk: number
  alerts: number
  decisions: {
    allow: number
    warn: number
    requireApproval: number
    block: number
  }
  flags: Array<{ name: string; count: number }>
  top: Array<{ path: string; count: number }>
  /** Events that came from a chat or were flagged. The rest is CyxCode's own housekeeping. */
  active: number
  series: Array<{ ts: number; total: number; active: number; risky: number; alerts: number }>
}

const ctx = Context.create<Scope>("cyxwatch")

const g = globalThis as typeof globalThis & {
  __cyxwatch_entries?: WatchEntry[]
  __cyxwatch_alerts?: WatchAlert[]
}

if (!g.__cyxwatch_entries) g.__cyxwatch_entries = []
if (!g.__cyxwatch_alerts) g.__cyxwatch_alerts = []
const buf = g.__cyxwatch_entries
const alert = g.__cyxwatch_alerts

function now() {
  const ts = Date.now()
  const id = ts.toString(36) + Math.random().toString(36).slice(2, 8)
  return { ts, id: `watch_${id}` }
}

function data() {
  return path.join(CyxPaths.projectDir(), "cyxwatch")
}

function file() {
  return path.join(data(), "events.jsonl")
}

function alertFile() {
  return path.join(data(), "alerts.jsonl")
}

function current() {
  try {
    return ctx.use()
  } catch {
    return undefined
  }
}

async function project() {
  try {
    const { Instance } = await import("../project/instance")
    return Instance.project.id
  } catch {
    return undefined
  }
}

async function warn(message: string, extra?: Record<string, unknown>) {
  const { Log } = await import("../util/log")
  Log.create({ service: "cyxwatch" }).warn(message, extra)
}

async function debug(message: string, extra?: Record<string, unknown>) {
  const { Log } = await import("../util/log")
  Log.create({ service: "cyxwatch" }).debug(message, extra)
}

function parse(raw: string): WatchEntry[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as WatchEntry]
      } catch {
        return []
      }
    })
}

function parseAlert(raw: string): WatchAlert[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as WatchAlert]
      } catch {
        return []
      }
    })
}

const source =
  /\.(?:[cm]?[jt]sx?|vue|svelte|astro|html?|s?css|less|mdx?|py|rb|go|rs|java|kts?|cs|fs|php|swift|dart|exs?|erl|lua|c|cc|cpp|h|hpp|sql|sh|ps1)$/

function sensitive(target?: string) {
  if (!target) return false
  const text = target.toLowerCase().replaceAll("\\", "/")
  const name = path.basename(text)
  return (
    // Editing the policy could switch off the rules that are guarding the project.
    /(^|\/)cyxwatch\/(policy\.json|policies\/)/.test(text) ||
    text.includes("/.ssh/") ||
    text.includes("/.gnupg/") ||
    text.includes("/.aws/credentials") ||
    text.includes("/.aws/config") ||
    text.includes("/library/application support/google/chrome/") ||
    text.includes("/appdata/local/google/chrome/user data/") ||
    // Match the file itself, not its folder, and leave code such as ResetPassword.tsx alone.
    (/cookies|login data|keychain|password/.test(name) && !source.test(name)) ||
    name === ".env" ||
    name.startsWith(".env.") ||
    name === "id_rsa" ||
    name === "id_ed25519" ||
    name.endsWith(".pem") ||
    name.endsWith(".key")
  )
}

// Listing the whole environment, at the start of a command or of a script passed to a shell.
const lists =
  /(?:^|[;&|(`\n]|\s-\w*c\s|\s\/c\s)\s*["']?(?:(?:env|printenv)(?:\s+-\S+)*|set|export(?:\s+-p)?)\s*(?:$|[;&|)`"'\n>])|(?:^|[;&|(`\n]\s*)printenv\s/

function program(cmd: string) {
  return path
    .basename(cmd.trim().split(/\s+/)[0].replaceAll("\\", "/"))
    .replace(/\.(exe|cmd|bat)$/i, "")
    .toLowerCase()
}

function destructive(cmd: string, argv?: boolean) {
  const text = cmd.toLowerCase()
  const wipes = [...text.matchAll(/\brm((?:\s+-\S+)+)/g)].some((hit) => {
    const opts = hit[1].trim().split(/\s+/)
    const has = (short: string, long: string) =>
      opts.some((opt) => (opt.startsWith("--") ? opt === long : opt.includes(short)))
    return has("r", "--recursive") && has("f", "--force")
  })
  if (argv) return wipes && program(cmd) === "rm"
  return wipes || text.includes("del /s") || /(?:^|[;&|(]|\s\/c\s)\s*["']?format(?:\.com)?\s+[a-z]:/.test(text)
}

function score(input: { kind: WatchKind; path?: string; cmd?: string; bytes?: number; argv?: boolean }) {
  const flags: string[] = []
  let risk = 0

  if (input.path && sensitive(input.path)) {
    flags.push("sensitive_path")
    risk += 40
  }

  if (input.bytes && input.bytes > 5 * 1024 * 1024) {
    flags.push("large_payload")
    risk += 20
  }

  if (input.kind === "output.secret") {
    flags.push("secret_in_output")
    risk += 50
  }

  if (input.kind.startsWith("memory.")) {
    flags.push("memory_access")
    if (input.kind === "memory.send") {
      flags.push("memory_disclosure")
      risk += 15
    }
    if (input.kind === "memory.embed") {
      flags.push("memory_embedding")
      risk += 10
    }
    if (input.kind === "memory.redact") {
      flags.push("memory_redacted")
      risk += 5
    }
  }

  if (input.kind === "shell.command" && input.cmd && input.argv) {
    // These arguments never reach a shell, so only the program that runs matters.
    const name = program(input.cmd)
    if (["rm", "curl", "wget", "ssh"].includes(name)) {
      flags.push("risky_shell")
      risk += 25
    }
    if (["env", "printenv"].includes(name)) {
      flags.push("env_access")
      risk += 35
    }
  }

  if (input.kind === "shell.command" && input.cmd && !input.argv) {
    const cmd = input.cmd.toLowerCase()
    if (cmd.includes("rm -rf") || cmd.includes("curl ") || cmd.includes("wget ") || cmd.includes("ssh ")) {
      flags.push("risky_shell")
      risk += 25
    }
    if (
      lists.test(cmd) ||
      cmd.includes("get-childitem env:") ||
      /(\$env:|\$[a-z0-9_]*(token|secret|key|password)|%[a-z0-9_]*(token|secret|key|password)%)/i.test(input.cmd)
    ) {
      flags.push("env_access")
      risk += 35
    }
  }

  return { risk, flags }
}

function decide(
  input: { kind: WatchKind; path?: string; cmd?: string; bytes?: number; argv?: boolean },
  flags: string[],
  risk: number,
): WatchDecision {
  if (input.kind === "shell.command") {
    if (destructive(input.cmd ?? "", input.argv)) return "block"
    if (flags.includes("env_access")) return "require-approval"
    if (flags.includes("risky_shell")) return "require-approval"
  }

  if (input.kind === "file.write" || input.kind === "file.read") {
    if (flags.includes("sensitive_path")) return "require-approval"
  }

  if (input.kind === "network.outbound" || input.kind === "network.websocket") {
    if (input.bytes && input.bytes > 5 * 1024 * 1024) return "require-approval"
    if (risk > 0) return "warn"
  }

  if (input.kind === "prompt.turn") return "allow"
  if (input.kind.startsWith("memory.")) return risk > 0 ? "warn" : "allow"
  return risk > 0 ? "warn" : "allow"
}

function privateHost(url: string) {
  try {
    const host = hostname(url)
    if (host === "localhost" || host.endsWith(".localhost") || host === "0.0.0.0") return true
    if (host === "::1" || host === "::" || host.startsWith("::ffff:")) return true
    if (/^f[cd][0-9a-f]{2}:/.test(host) || /^fe[89ab][0-9a-f]:/.test(host)) return true
    if (host.startsWith("127.") || host.startsWith("169.254.") || host === "metadata.google.internal") return true
    if (host.startsWith("10.")) return true
    if (host.startsWith("192.168.")) return true
    if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return true
    return false
  } catch {
    return false
  }
}

function alertTitle(kind: WatchAlertKind) {
  if (kind === "policy_violation") return "Policy violation"
  if (kind === "sensitive_access") return "Sensitive access"
  if (kind === "network_exfil") return "Network exfiltration risk"
  if (kind === "prompt_drift") return "Prompt drift"
  return "Repeated sensitive access"
}

function alertSummary(kind: WatchAlertKind, entry: WatchEntry) {
  if (kind === "policy_violation") return `Policy decision ${entry.decision ?? "warn"} on ${entry.kind}`
  if (kind === "sensitive_access") return entry.path ?? entry.cmd ?? "Sensitive target"
  if (kind === "network_exfil") return entry.host ?? entry.path ?? "Outbound request"
  if (kind === "prompt_drift") return "Multiple risky actions occurred within the same prompt turn"
  return entry.path ?? "Repeated sensitive path access"
}

function alertKey(entry: WatchEntry, kind: WatchAlertKind) {
  return `${entry.sessionID ?? ""}:${entry.messageID ?? ""}:${kind}:${entry.path ?? entry.cmd ?? entry.host ?? ""}`
}

function detect(entry: WatchEntry, list: WatchEntry[]) {
  const out: Array<Omit<WatchAlert, "id" | "ts" | "project" | "sessionID" | "messageID" | "prompt">> = []
  const add = (kind: WatchAlertKind, risk: number, flags: string[]) => {
    out.push({
      kind,
      title: alertTitle(kind),
      summary: alertSummary(kind, entry),
      risk,
      flags,
      decision: entry.decision ?? "warn",
      eventID: entry.id,
      path: entry.path,
      cmd: entry.cmd,
      host: entry.host,
    })
  }

  if (entry.decision === "block" || entry.decision === "require-approval") {
    add("policy_violation", Math.max(entry.risk, 20), [...entry.flags])
  }

  if (entry.flags.includes("sensitive_path")) {
    add("sensitive_access", Math.max(entry.risk, 40), [...entry.flags])
  }

  if (entry.kind === "network.outbound" || entry.kind === "network.websocket") {
    const privateNet = entry.host ? privateHost(entry.host) : false
    if ((entry.bytes ?? 0) > 5 * 1024 * 1024 || privateNet) {
      add("network_exfil", Math.max(entry.risk, 30), [...entry.flags, privateNet ? "private_network" : "large_payload"])
    }
  }

  const same = list.filter(
    (row) => row.sessionID && row.sessionID === entry.sessionID && row.messageID && row.messageID === entry.messageID,
  )
  const risky = same.filter((row) => row.risk > 0)
  const kinds = new Set(risky.map((row) => row.kind))
  const first = same[0]
  if (
    entry.sessionID &&
    entry.messageID &&
    risky.length >= 3 &&
    kinds.size >= 2 &&
    first &&
    entry.ts - first.ts <= 10 * 60 * 1000
  ) {
    add("prompt_drift", Math.max(entry.risk, 25), ["prompt_mismatch", "multi_action"])
  }

  const recent = list.filter((row) => row.path && row.path === entry.path && row.flags.includes("sensitive_path"))
  if (entry.path && entry.flags.includes("sensitive_path") && recent.length >= 2) {
    add("repeated_sensitive", Math.max(entry.risk, 35), [...entry.flags])
  }

  return out.filter(
    (row, i, all) => i === all.findIndex((next) => alertKey(entry, row.kind) === alertKey(entry, next.kind)),
  )
}

type Request = { permission: string; patterns: string[]; metadata?: Record<string, unknown> }

const rank: Record<WatchDecision, number> = { allow: 0, warn: 1, "require-approval": 2, block: 3 }

/** Classify every command or file in a request and keep the strictest result. */
function guard(input: Request): WatchGuard {
  const each = (key: string) =>
    input.patterns.map((item) => ({ ...input, patterns: [item], metadata: { ...input.metadata, [key]: item } }))
  const parts = (() => {
    if (input.permission === "bash") {
      if (typeof input.metadata?.command !== "string") return each("command")
      return input.patterns.length > 1 ? [input, ...each("command")] : [input]
    }
    if (input.patterns.length < 2) return [input]
    if (["edit", "write", "read"].includes(input.permission)) return each("filepath")
    return [input]
  })()
  return (parts.length > 0 ? parts : [input]).map(inspect).reduce((a, b) => (rank[b.decision] > rank[a.decision] ? b : a))
}

function approval(input: Request) {
  const meta = input.metadata ?? {}
  if (input.permission === "webfetch" || input.permission === "websocket") {
    const url = typeof meta.url === "string" ? meta.url : input.patterns[0]
    return URL.canParse(url) ? `url:${new URL(url).origin}` : undefined
  }
  if (!["edit", "write", "read"].includes(input.permission)) return
  const file = typeof meta.filepath === "string" ? meta.filepath : input.patterns[0]
  if (!file || !path.isAbsolute(file)) return
  const full = path.resolve(file)
  return `${input.permission === "read" ? "read" : "write"}:${process.platform === "win32" ? full.toLowerCase() : full}`
}

function permitted(input: Request) {
  const approved = current()?.approved
  const key = approval(input)
  if (!approved || !key) return false
  // An approved edit also covers reading that file; an approved read never allows writing.
  return approved.has(key) || (key.startsWith("read:") && approved.has(key.replace("read:", "write:")))
}

function inspect(input: Request): WatchGuard {
  const meta = input.metadata ?? {}
  const pick = (key: string) => {
    const value = meta[key]
    return typeof value === "string" ? value : undefined
  }
  const apply = (base: WatchGuard): WatchGuard => {
    if (base.decision === "block") return base
    const rule = WatchPolicy.match(input)
    if (!rule) return base
    return {
      decision: rule.decision,
      risk: Math.max(base.risk, rule.risk ?? 0),
      flags: [...new Set([...base.flags, ...(rule.flags ?? []), rule.id ? `policy_${rule.id}` : "policy_match"])],
      reason: rule.description ?? rule.id ?? base.reason,
    }
  }

  if (input.permission === "bash") {
    const cmd = pick("command") ?? input.patterns[0]
    const argv = meta.argv === true
    const out = score({ kind: "shell.command", cmd, argv })
    const decision = decide({ kind: "shell.command", cmd, argv }, out.flags, out.risk)
    return apply({
      decision,
      risk: out.risk,
      flags: out.flags,
      reason:
        decision === "block"
          ? "destructive shell command"
          : out.flags.includes("risky_shell")
            ? "risky shell command"
            : undefined,
    })
  }

  if (input.permission === "edit" || input.permission === "write" || input.permission === "read") {
    const file = pick("filepath") ?? input.patterns[0]
    const kind = input.permission === "read" ? "file.read" : "file.write"
    const out = score({ kind, path: file })
    const decision = decide({ kind, path: file }, out.flags, out.risk)
    return apply({
      decision,
      risk: out.risk,
      flags: out.flags,
      reason: out.flags.includes("sensitive_path") ? "sensitive file path" : undefined,
    })
  }

  if (input.permission === "webfetch" || input.permission === "websocket") {
    const url = pick("url") ?? input.patterns[0]
    const bytes = typeof meta.bytes === "number" ? meta.bytes : undefined
    const kind = input.permission === "websocket" ? "network.websocket" : "network.outbound"
    const out = score({ kind, bytes })
    const privateNet = url ? privateHost(url) : false
    if (privateNet) {
      return apply({
        decision: "require-approval",
        risk: Math.max(out.risk, 20),
        flags: [...out.flags, "private_network"],
        reason: "private or local network target",
      })
    }
    const decision = decide({ kind, bytes }, out.flags, out.risk)
    return apply({
      decision,
      risk: out.risk,
      flags: out.flags,
      reason: out.flags.length > 0 ? out.flags[0] : undefined,
    })
  }

  if (
    input.permission === "websearch" ||
    input.permission === "codesearch" ||
    input.permission === "external_directory"
  ) {
    const decision: WatchDecision = "require-approval"
    return apply({
      decision,
      risk: 10,
      flags: ["external_access"],
      reason: input.permission,
    })
  }

  // The user is asked by default. Only their own settings can change that, so their "allow" has to count here.
  if (input.permission === "sandbox")
    return apply({ decision: "allow", risk: 10, flags: ["external_access"], reason: input.permission })

  const out = score({ kind: "prompt.turn" })
  return apply({
    decision: "allow",
    risk: out.risk,
    flags: out.flags,
  })
}

function entry(
  input: { permission: string; patterns: string[]; metadata?: Record<string, unknown> },
  out: WatchGuard,
): Omit<WatchEntry, "id" | "ts" | "project" | "sessionID" | "messageID" | "prompt"> {
  const meta = input.metadata ?? {}
  const str = (key: string) => {
    const value = meta[key]
    return typeof value === "string" ? value : undefined
  }
  if (input.permission === "bash" || input.permission === "sandbox") {
    return {
      kind: "shell.command",
      cmd: str("command") ?? input.patterns[0],
      risk: out.risk,
      flags: out.flags,
      decision: out.decision,
    }
  }
  if (input.permission === "edit" || input.permission === "write" || input.permission === "read") {
    return {
      kind: input.permission === "read" ? "file.read" : "file.write",
      path: str("filepath") ?? input.patterns[0],
      risk: out.risk,
      flags: out.flags,
      decision: out.decision,
    }
  }
  if (input.permission === "webfetch" || input.permission === "websocket") {
    const url = str("url") ?? input.patterns[0]
    return {
      kind: input.permission === "websocket" ? "network.websocket" : "network.outbound",
      path: url,
      host: (() => {
        try {
          return new URL(url).host
        } catch {
          return url
        }
      })(),
      method: str("method") ?? "GET",
      bytes: typeof meta.bytes === "number" ? meta.bytes : undefined,
      risk: out.risk,
      flags: out.flags,
      decision: out.decision,
    }
  }
  return {
    kind: "prompt.turn",
    risk: out.risk,
    flags: out.flags,
    decision: out.decision,
  }
}

/** The log is a file like any other: what the user typed as a password stays out of it. */
function veil(entry: WatchEntry): WatchEntry {
  const text = (value?: string) => value && Secrets.veil(value)
  return { ...entry, prompt: text(entry.prompt), text: text(entry.text), cmd: text(entry.cmd), path: text(entry.path) }
}

function persistSync(raw: WatchEntry) {
  const entry = veil(raw)
  buf.push(entry)
  if (buf.length > 1000) buf.shift()

  prepare()
  fss.appendFileSync(file(), `${JSON.stringify(entry)}\n`)
  WatchStore.insert(entry)

  for (const row of detect(entry, buf)) {
    const { ts, id } = now()
    const next: WatchAlert = {
      id,
      ts,
      kind: row.kind,
      title: row.title,
      summary: row.summary,
      risk: row.risk,
      flags: row.flags,
      decision: row.decision,
      eventID: row.eventID,
      project: entry.project,
      sessionID: entry.sessionID,
      messageID: entry.messageID,
      prompt: entry.prompt,
      path: entry.path,
      cmd: entry.cmd,
      host: entry.host,
    }
    alert.push(next)
    if (alert.length > 1000) alert.shift()
    fss.appendFileSync(alertFile(), `${JSON.stringify(next)}\n`)
    WatchStore.insertAlert(next)
    void warn("watch alert", {
      kind: next.kind,
      risk: next.risk,
      title: next.title,
      path: next.path,
      host: next.host,
    })
  }

  void debug("watch event", {
    kind: entry.kind,
    risk: entry.risk,
    path: entry.path,
    cmd: entry.cmd,
  })

  return entry
}

function denied(
  input: { permission: string; patterns: string[]; metadata?: Record<string, unknown> },
  out: WatchGuard,
) {
  const scope = current()
  const { ts, id } = now()
  persistSync({
    id,
    ts,
    ...entry(input, out),
    sessionID: scope?.sessionID,
    messageID: scope?.messageID,
    prompt: scope?.prompt,
  })
}

/** Recording must never fail the work it describes, for example in a read-only or deleted project. */
async function persist(entry: WatchEntry) {
  return store(entry).catch(async (error) => {
    await warn("watch event not stored", { kind: entry.kind, error })
    return entry
  })
}

async function store(raw: WatchEntry) {
  const entry = veil(raw)
  buf.push(entry)
  if (buf.length > 1000) buf.shift()

  prepare()
  await fs.appendFile(file(), `${JSON.stringify(entry)}\n`)
  WatchStore.insert(entry)

  for (const row of detect(entry, buf)) {
    const { ts, id } = now()
    const next: WatchAlert = {
      id,
      ts,
      kind: row.kind,
      title: row.title,
      summary: row.summary,
      risk: row.risk,
      flags: row.flags,
      decision: row.decision,
      eventID: row.eventID,
      project: entry.project,
      sessionID: entry.sessionID,
      messageID: entry.messageID,
      prompt: entry.prompt,
      path: entry.path,
      cmd: entry.cmd,
      host: entry.host,
    }
    alert.push(next)
    if (alert.length > 1000) alert.shift()
    await fs.appendFile(alertFile(), `${JSON.stringify(next)}\n`)
    WatchStore.insertAlert(next)
    await warn("watch alert", {
      kind: next.kind,
      risk: next.risk,
      title: next.title,
      path: next.path,
      host: next.host,
    })
  }

  await debug("watch event", {
    kind: entry.kind,
    risk: entry.risk,
    path: entry.path,
    cmd: entry.cmd,
  })

  return entry
}

function period(raw: WatchReport["period"]["name"]) {
  const now = Date.now()
  switch (raw) {
    case "1h":
      return now - 60 * 60 * 1000
    case "1d":
      return now - 24 * 60 * 60 * 1000
    case "7d":
      return now - 7 * 24 * 60 * 60 * 1000
    case "30d":
      return now - 30 * 24 * 60 * 60 * 1000
    case "all":
      return 0
  }
}

function item<T>(entries: T[], q: (entry: T) => string | undefined) {
  const map = new Map<string, number>()
  for (const entry of entries) {
    const key = q(entry)
    if (!key) continue
    map.set(key, (map.get(key) ?? 0) + 1)
  }
  return Array.from(map.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
}

function match(entry: WatchEntry, input: WatchQuery) {
  if (input.sessionID && entry.sessionID !== input.sessionID) return false
  if (input.kind && entry.kind !== input.kind) return false
  if (input.decision && entry.decision !== input.decision) return false
  if (input.path && !entry.path?.includes(input.path)) return false
  if (input.host && !entry.host?.includes(input.host)) return false
  if (input.flag && !entry.flags.includes(input.flag)) return false
  if (input.text && ![entry.path, entry.cmd, entry.host].some((item) => item?.includes(input.text!))) return false
  if (input.active && !entry.sessionID && entry.risk === 0) return false
  return true
}

async function read() {
  const list = [...buf]
  const raw = await fs.readFile(file(), "utf-8").catch(() => "")
  if (!raw) return list
  return parse(raw)
}

async function readAlert() {
  const list = [...alert]
  const raw = await fs.readFile(alertFile(), "utf-8").catch(() => "")
  if (!raw) return list
  return parseAlert(raw)
}

export namespace CyxWatch {
  export function clear() {
    buf.length = 0
    alert.length = 0
    WatchStore.clear()
  }

  export function close() {
    WatchStore.close()
  }

  export function set(input: Partial<Scope>) {
    const scope = current()
    if (!scope) return
    if (input.sessionID !== undefined) scope.sessionID = input.sessionID
    if (input.messageID !== undefined) scope.messageID = input.messageID
    if (input.prompt !== undefined) scope.prompt = input.prompt
  }

  export async function scope<T>(input: Scope & { fn: () => Promise<T> }) {
    return await ctx.provide(
      {
        sessionID: input.sessionID,
        messageID: input.messageID,
        prompt: input.prompt,
        approved: current()?.approved,
      },
      input.fn,
    )
  }

  /** Run one tool call. Approvals given while it runs end with it. */
  export function call<T>(fn: () => T) {
    return ctx.provide({ ...current(), approved: new Set() }, fn)
  }

  /** Remember an approval so the wrappers below the tool do not refuse the same target. */
  export function approve(input: Request) {
    const key = approval(input)
    if (key) current()?.approved?.add(key)
  }

  export async function note(input: { kind: WatchKind; path?: string; cmd?: string; bytes?: number; argv?: boolean }) {
    const scope = current()
    // Outside a chat, CyxCode reading its own records is not activity: opening the dashboard alone adds hundreds.
    if (!scope?.sessionID && input.path && Filesystem.contains(path.join(Global.Path.data, "storage"), input.path)) return
    const proj = await project()
    const { ts, id } = now()
    const out = score(input)
    const decision = decide(input, out.flags, out.risk)
    return await persist({
      id,
      ts,
      kind: input.kind,
      project: proj,
      sessionID: scope?.sessionID,
      messageID: scope?.messageID,
      prompt: scope?.prompt,
      path: input.path,
      cmd: input.cmd,
      bytes: input.bytes,
      risk: out.risk,
      flags: out.flags,
      decision,
    })
  }

  export async function turn(input: { text: string; sessionID?: string; messageID?: string }) {
    const { ts, id } = now()
    return await persist({
      id,
      ts,
      kind: "prompt.turn",
      project: await project(),
      sessionID: input.sessionID ?? current()?.sessionID,
      messageID: input.messageID ?? current()?.messageID,
      prompt: input.text,
      text: input.text,
      risk: 0,
      flags: [],
      decision: "allow",
    })
  }

  export async function request(input: {
    url: string
    method?: string
    bytes?: number
    sessionID?: string
    messageID?: string
    guard?: WatchGuard
  }) {
    const out = score({
      kind: "network.outbound",
      bytes: input.bytes,
    })
    const flags = input.guard?.flags ?? out.flags
    const risk = input.guard?.risk ?? out.risk
    const decision =
      input.guard?.decision ??
      decide(
        {
          kind: "network.outbound",
          bytes: input.bytes,
        },
        flags,
        risk,
      )
    const { ts, id } = now()
    return await persist({
      id,
      ts,
      kind: "network.outbound",
      project: await project(),
      sessionID: input.sessionID ?? current()?.sessionID,
      messageID: input.messageID ?? current()?.messageID,
      prompt: current()?.prompt,
      path: input.url,
      host: (() => {
        try {
          return new URL(input.url).host
        } catch {
          return input.url
        }
      })(),
      method: input.method ?? "GET",
      bytes: input.bytes,
      risk,
      flags,
      decision,
    })
  }

  export async function socket(input: { url: string; sessionID?: string; messageID?: string; guard?: WatchGuard }) {
    const out = score({
      kind: "network.websocket",
    })
    const flags = input.guard?.flags ?? out.flags
    const risk = input.guard?.risk ?? out.risk
    const decision =
      input.guard?.decision ??
      decide(
        {
          kind: "network.websocket",
        },
        flags,
        risk,
      )
    const { ts, id } = now()
    return await persist({
      id,
      ts,
      kind: "network.websocket",
      project: await project(),
      sessionID: input.sessionID ?? current()?.sessionID,
      messageID: input.messageID ?? current()?.messageID,
      prompt: current()?.prompt,
      path: input.url,
      host: (() => {
        try {
          return new URL(input.url).host
        } catch {
          return input.url
        }
      })(),
      method: "WEBSOCKET",
      risk,
      flags,
      decision,
    })
  }

  export function classify(input: {
    permission: string
    patterns: string[]
    metadata?: Record<string, unknown>
  }): WatchGuard {
    return guard(input)
  }

  /**
   * Guard work below the permission prompt. Nothing here can ask, so a target that needs approval is
   * refused unless the user already approved or configured it. Block decisions always apply.
   */
  export function enforce(input: Request, opts?: { configured?: boolean }): WatchGuard {
    const out = guard(input)
    // A rule the user wrote outranks the endpoint they configured; built-in caution does not.
    const own = out.flags.some((flag) => flag.startsWith("policy_")) && !out.flags.includes("starter_policy")
    if (out.decision === "require-approval" && ((opts?.configured && !own) || permitted(input))) {
      return { ...out, decision: "warn" }
    }
    if (out.decision === "block" || out.decision === "require-approval") {
      denied(input, out)
      throw new WatchBlockedError(out)
    }
    return out
  }

  export async function recent(limit = 50) {
    const rows = WatchStore.recent(limit)
    if (rows.length > 0) return rows
    const list = await read()
    return list.slice(-limit)
  }

  export async function alerts(limit = 50) {
    const rows = WatchStore.alerts(limit)
    if (rows.length > 0) return rows
    const list = await readAlert()
    return list.slice(-limit)
  }

  export async function query(input: WatchQuery) {
    const limit = Math.max(1, Math.min(input.limit ?? 50, 500))
    const rows = WatchStore.query({ ...input, limit })
    if (rows.length > 0 || WatchStore.recent(1).length > 0) return rows
    const list = await read()
    return list.filter((entry) => match(entry, input)).slice(-limit)
  }

  export function policy() {
    return WatchPolicy.user()
  }

  export function effectivePolicy() {
    return WatchPolicy.load()
  }

  export async function savePolicy(cfg: WatchPolicy.Config) {
    return await WatchPolicy.save(cfg)
  }

  export async function report(periodName: WatchReport["period"]["name"] = "7d"): Promise<WatchReport> {
    const list = await read()
    const start = period(periodName)
    const end = Date.now()
    const rows = list.filter((entry) => entry.ts >= start)
    const notes = await readAlert()
    const marks = notes.filter((entry) => entry.ts >= start)
    const prompt = rows.filter((entry) => entry.kind === "prompt.turn").length
    const shell = rows.filter((entry) => entry.kind === "shell.command").length
    const readCount = rows.filter((entry) => entry.kind === "file.read").length
    const write = rows.filter((entry) => entry.kind === "file.write").length
    const network = rows.filter((entry) => entry.kind.startsWith("network.")).length
    const risky = rows.filter((entry) => entry.risk > 0).length
    const risk = rows.reduce((sum, entry) => sum + entry.risk, 0)
    const decisions = {
      allow: rows.filter((entry) => entry.decision === "allow").length,
      warn: rows.filter((entry) => entry.decision === "warn").length,
      requireApproval: rows.filter((entry) => entry.decision === "require-approval").length,
      block: rows.filter((entry) => entry.decision === "block").length,
    }
    const flags = item(
      rows.flatMap((entry) => entry.flags),
      (flag) => flag,
    )
    const top = item(rows, (entry) => entry.path)
      .map((row) => ({ path: row.name, count: row.count }))
      .slice(0, 10)

    return {
      period: {
        name: periodName,
        start: new Date(periodName === "all" ? 0 : start).toISOString(),
        end: new Date(end).toISOString(),
      },
      total: rows.length,
      prompt,
      shell,
      read: readCount,
      write,
      network,
      risky,
      risk,
      alerts: marks.length,
      decisions,
      flags,
      top,
      active: rows.filter((entry) => entry.sessionID || entry.risk > 0).length,
      series: series(rows, marks, periodName, end),
    }
  }

  const buckets = { "1h": [300_000, 12], "1d": [3_600_000, 24], "7d": [21_600_000, 28], "30d": [86_400_000, 30] } as const

  /** Activity over time, oldest first, in evenly sized steps that end now. */
  function series(rows: WatchEntry[], marks: { ts: number }[], name: WatchReport["period"]["name"], end: number) {
    const first = rows.reduce((min, entry) => Math.min(min, entry.ts), end)
    const [step, count] = name === "all" ? [Math.max(3_600_000, Math.ceil((end - first + 1) / 40)), 40] : buckets[name]
    const from = end - step * count
    const out = Array.from({ length: count }, (_, i) => ({ ts: from + i * step, total: 0, active: 0, risky: 0, alerts: 0 }))
    const at = (ts: number) => out[Math.min(count - 1, Math.floor((ts - from) / step))]
    for (const entry of rows) {
      const slot = at(entry.ts)
      if (!slot) continue
      slot.total++
      if (entry.risk > 0) slot.risky++
      if (entry.sessionID || entry.risk > 0) slot.active++
    }
    for (const entry of marks) {
      const slot = at(entry.ts)
      if (slot) slot.alerts++
    }
    return out
  }

  export async function secret(input: { source: string; detectors: string[]; count: number; bytes?: number }) {
    const scope = current()
    const { ts, id } = now()
    return await persist({
      id,
      ts,
      kind: "output.secret",
      project: await project(),
      sessionID: scope?.sessionID,
      messageID: scope?.messageID,
      prompt: scope?.prompt,
      path: input.source,
      bytes: input.bytes,
      risk: 50,
      flags: ["secret_in_output", ...input.detectors.map((item) => `secret_${item}`)],
      decision: "warn",
    })
  }

  export async function memory(input: {
    action: "read" | "write" | "retrieve" | "embed" | "send" | "redact"
    source: string
    text?: string
    summary?: string
    sessionID?: string
    messageID?: string
    bytes?: number
    count?: number
    redactions?: string[]
  }) {
    const kind = `memory.${input.action}` as WatchKind
    const scope = current()
    const out = score({ kind, path: input.source, bytes: input.bytes })
    const flags = [
      ...out.flags,
      ...(input.count && input.count > 0 ? [`memory_count_${input.count}`] : []),
      ...(input.redactions ?? []).map((item) => `redacted_${item}`),
    ]
    const { ts, id } = now()
    return await persist({
      id,
      ts,
      kind,
      project: await project(),
      sessionID: input.sessionID ?? scope?.sessionID,
      messageID: input.messageID ?? scope?.messageID,
      prompt: scope?.prompt,
      text: input.text,
      summary: input.summary,
      path: input.source,
      bytes: input.bytes,
      risk: out.risk,
      flags,
      decision: decide({ kind, path: input.source, bytes: input.bytes }, flags, out.risk),
    })
  }

  export async function context(input: { limit?: number; sessionID?: string; source?: string } = {}) {
    return await query({
      kind: "memory.send",
      limit: input.limit,
      sessionID: input.sessionID,
      path: input.source,
    })
  }

  export function formatText(report: WatchReport) {
    const lines: string[] = []
    lines.push(`CyxWatch Report: ${report.period.name}`)
    lines.push(`Period: ${report.period.start.slice(0, 10)} to ${report.period.end.slice(0, 10)}`)
    lines.push("")
    lines.push("ACTIVITY")
    lines.push(`  Events: ${report.total}`)
    lines.push(`  Prompts: ${report.prompt}`)
    lines.push(`  Shell:  ${report.shell}`)
    lines.push(`  Reads:  ${report.read}`)
    lines.push(`  Writes: ${report.write}`)
    lines.push(`  Network: ${report.network}`)
    lines.push("")
    lines.push("RISK")
    lines.push(`  Risky events: ${report.risky}`)
    lines.push(`  Risk score:   ${report.risk}`)
    lines.push(`  Alerts:       ${report.alerts}`)
    lines.push(`  Allow:        ${report.decisions.allow}`)
    lines.push(`  Warn:         ${report.decisions.warn}`)
    lines.push(`  Require:      ${report.decisions.requireApproval}`)
    lines.push(`  Block:        ${report.decisions.block}`)
    if (report.flags.length > 0) {
      lines.push("  Flags:")
      for (const flag of report.flags.slice(0, 5)) {
        lines.push(`    - ${flag.name}: ${flag.count}`)
      }
    }
    if (report.top.length > 0) {
      lines.push("")
      lines.push("TOP PATHS")
      for (const row of report.top.slice(0, 5)) {
        lines.push(`  - ${row.path}: ${row.count}`)
      }
    }
    return lines.join("\n")
  }
}
