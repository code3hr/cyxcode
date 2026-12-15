import fs from "fs"
import fsp from "fs/promises"
import path from "path"
import z from "zod"
import { CyxPaths } from "../paths"
import { hostname } from "./host"
import { Wildcard } from "../../util/wildcard"

const Decision = z.enum(["allow", "warn", "require-approval", "block"])

const List = z.array(z.string().trim().min(1)).min(1)

const Rule = z.object({
  id: z.string().trim().min(1).optional(),
  description: z.string().trim().min(1).optional(),
  enabled: z.boolean().optional(),
  permission: List.optional(),
  pattern: List.optional(),
  path: List.optional(),
  host: List.optional(),
  cmd: List.optional(),
  method: List.optional(),
  bytes_gt: z.number().int().min(0).optional(),
  bytes_gte: z.number().int().min(0).optional(),
  bytes_lt: z.number().int().min(0).optional(),
  bytes_lte: z.number().int().min(0).optional(),
  decision: Decision,
  risk: z.number().int().min(0).max(100).optional(),
  flags: List.optional(),
}).superRefine((rule, ctx) => {
  const has = [
    rule.permission,
    rule.pattern,
    rule.path,
    rule.host,
    rule.cmd,
    rule.method,
    rule.bytes_gt,
    rule.bytes_gte,
    rule.bytes_lt,
    rule.bytes_lte,
  ].some((item) => item !== undefined)

  if (!has) {
    ctx.addIssue({
      code: "custom",
      message: "rule must include at least one matcher",
    })
  }

  const min = Math.max(rule.bytes_gt === undefined ? 0 : rule.bytes_gt + 1, rule.bytes_gte ?? 0)
  const max = Math.min(rule.bytes_lt === undefined ? Number.MAX_SAFE_INTEGER : rule.bytes_lt - 1, rule.bytes_lte ?? Number.MAX_SAFE_INTEGER)
  if (min > max) {
    ctx.addIssue({
      code: "custom",
      message: "byte thresholds cannot overlap to an impossible range",
      path: ["bytes_gt"],
    })
  }
})

const Secret = z.strictObject({
  /** Files never shared with untrusted models, written like .gitignore entries. */
  paths: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .refine((item) => !/^(?:[A-Za-z]:|~|\.\.?[\\/])|\\/.test(item), {
          message: "use forward slashes and a path relative to the project",
        }),
    )
    .default([]),
  /** Names replaced by placeholders, such as a product or customer name. */
  terms: z.array(z.string().trim().min(3)).default([]),
  /** Models that may see confidential material: "provider/model" patterns, or "local" for this computer. */
  trusted: z.array(z.string().trim().min(1)).optional(),
  /** When set, the only models this project may use at all. */
  models: z.array(z.string().trim().min(1)).optional(),
})

const Config = z.object({
  version: z.literal(2).default(2),
  confidential: Secret.optional(),
  rules: z.array(Rule).default([]),
})

const Starter: z.infer<typeof Config> = {
  version: 2,
  rules: [
    {
      id: "default-private-key-block",
      description: "Block direct reads and writes of private key material",
      permission: ["read", "write", "edit"],
      path: ["*/.ssh/id_*", "*/*_rsa", "*/*_dsa", "*/*_ecdsa", "*/*_ed25519", "*.p12", "*.pfx"],
      decision: "block",
      risk: 95,
      flags: ["private_key", "starter_policy"],
    },
    {
      id: "default-browser-credential-block",
      description: "Block browser credential store access",
      permission: ["read", "write", "edit"],
      path: [
        "*/Google/Chrome/User Data/*/Login Data",
        "*/Microsoft/Edge/User Data/*/Login Data",
        "*/Mozilla/Firefox/Profiles/*/logins.json",
        "*/Mozilla/Firefox/Profiles/*/key4.db",
        "*/.config/google-chrome/*/Login Data",
        "*/.mozilla/firefox/*/logins.json",
        "*/.mozilla/firefox/*/key4.db",
        "*/Library/Application Support/Google/Chrome/*/Login Data",
        "*/Library/Application Support/Firefox/Profiles/*/logins.json",
      ],
      decision: "block",
      risk: 95,
      flags: ["credential_store", "starter_policy"],
    },
    {
      id: "default-metadata-service-block",
      description: "Block cloud instance metadata endpoints",
      permission: ["webfetch", "websocket"],
      host: ["169.254.169.254", "metadata.google.internal"],
      decision: "block",
      risk: 90,
      flags: ["metadata_service", "starter_policy"],
    },
    {
      id: "default-large-upload-approval",
      description: "Require approval before large outbound uploads",
      permission: ["webfetch"],
      method: ["POST", "PUT", "PATCH"],
      bytes_gt: 5242880,
      decision: "require-approval",
      risk: 60,
      flags: ["large_upload", "starter_policy"],
    },
  ],
}

type Input = {
  permission: string
  patterns: string[]
  metadata?: Record<string, unknown>
}

export namespace WatchPolicy {
  export type Decision = z.infer<typeof Decision>
  export type Rule = z.infer<typeof Rule>
  export type Config = z.infer<typeof Config>

  export function file() {
    return path.join(CyxPaths.projectDir(), "cyxwatch", "policy.json")
  }

  export function defaultFile() {
    return path.join(CyxPaths.projectDir(), "cyxwatch", "policies", "default.json")
  }

  export function blank(): Config {
    return {
      version: 2,
      rules: [],
    }
  }

  export function starter(): Config {
    return Starter
  }

  export function parse(cfg: unknown): Config {
    const out = check(cfg)
    if (out.ok) return out.policy
    throw new Error(out.error)
  }

  export function check(cfg: unknown): { ok: true; policy: Config } | { ok: false; error: string } {
    const out = Config.safeParse(cfg)
    if (out.success) {
      return {
        ok: true,
        policy: out.data,
      }
    }
    const text = out.error.issues
      .map((issue) => `${issue.path.join(".") || "policy"}: ${issue.message}`)
      .join("; ")
    return {
      ok: false,
      error: `Invalid CyxWatch policy: ${text}`,
    }
  }

  function read(p: string): Config {
    if (!fs.existsSync(p)) return blank()
    return parse(JSON.parse(fs.readFileSync(p, "utf-8")))
  }

  const warned = new Set<string>()

  function warn(file: string, text: string) {
    if (warned.has(file + text)) return
    warned.add(file + text)
    void import("../../util/log").then(({ Log }) => Log.create({ service: "cyxwatch" }).warn(text, { file }))
  }

  /** One mistyped rule must not switch off the others: keep every valid rule and report the rest. */
  function optional(p: string): Config {
    if (!fs.existsSync(p)) return blank()
    try {
      return read(p)
    } catch {}
    try {
      const raw: unknown = JSON.parse(fs.readFileSync(p, "utf-8"))
      const list = raw && typeof raw === "object" && "rules" in raw && Array.isArray(raw.rules) ? raw.rules : []
      const rules = list.flatMap((item: unknown) => {
        const out = Rule.safeParse(item)
        return out.success ? [out.data] : []
      })
      const secret = raw && typeof raw === "object" && "confidential" in raw ? Secret.safeParse(raw.confidential) : undefined
      warn(p, `Ignored ${list.length - rules.length} invalid policy rule(s)`)
      return { version: 2, ...(secret?.success && { confidential: secret.data }), rules }
    } catch {
      warn(p, "Policy file is not valid JSON; only the built-in rules apply")
      return blank()
    }
  }

  /** Protection must not switch off quietly, so an unreadable section is an error instead of a default. */
  export function confidential() {
    // Rules written before "cyxcode init" stay valid until the new folder has its own policy.
    const old = path.join(CyxPaths.projectRoot(), ".opencode", "cyxwatch", "policy.json")
    const all = [defaultFile(), fs.existsSync(file()) ? file() : old].flatMap((item) => {
      if (!fs.existsSync(item)) return []
      const text = fs.readFileSync(item, "utf-8")
      if (!text.includes('"confidential"')) return []
      const fail = (reason: string) =>
        new Error(`The confidential section of ${item} is not valid, so nothing was shared with the model. ${reason}`)
      const raw = (() => {
        try {
          return JSON.parse(text)
        } catch (error) {
          throw fail(String(error))
        }
      })()
      if (raw?.confidential === undefined) return []
      const out = Secret.safeParse(raw.confidential)
      if (out.success) return [out.data]
      throw fail(out.error.issues.map((issue) => `${issue.path.join(".") || "confidential"}: ${issue.message}`).join("; "))
    })
    if (all.length === 0) return
    return {
      paths: all.flatMap((item) => item.paths),
      terms: all.flatMap((item) => item.terms),
      trusted: all.findLast((item) => item.trusted)?.trusted ?? ["local"],
      models: all.findLast((item) => item.models)?.models,
    }
  }

  export function load(): Config {
    const base = optional(defaultFile())
    const user = optional(file())
    return {
      version: 2,
      ...((user.confidential ?? base.confidential) && { confidential: user.confidential ?? base.confidential }),
      rules: [...user.rules, ...base.rules, ...starter().rules],
    }
  }

  export function user(): Config {
    return optional(file())
  }

  export async function save(cfg: Config) {
    const out = parse(cfg)
    await fsp.mkdir(path.dirname(file()), { recursive: true })
    const old = await fsp.readFile(file(), "utf-8").catch(() => undefined)
    const lost = (() => {
      try {
        return old !== undefined && !check(JSON.parse(old)).ok
      } catch {
        return true
      }
    })()
    if (lost && old?.includes('"confidential"') && !out.confidential)
      throw new Error("The current policy has a confidential section that could not be read. Fix it before saving.")
    // Saving replaces the file, so keep a copy when it holds rules that could not be loaded.
    if (lost && old !== undefined) await fsp.writeFile(file().replace(/\.json$/, `.invalid-${Date.now()}.json`), old)
    await fsp.writeFile(file(), `${JSON.stringify(out, null, 2)}\n`)
    return out
  }

  export function match(input: Input) {
    const meta = input.metadata ?? {}
    const str = (key: string) => {
      const value = meta[key]
      return typeof value === "string" ? value : undefined
    }
    const num = (key: string) => {
      const value = meta[key]
      return typeof value === "number" && Number.isFinite(value) ? value : undefined
    }
    const url = str("url") ?? input.patterns[0]
    const method = str("method")
    const bytes = num("bytes")
    const host = (() => {
      if (!url) return undefined
      try {
        return new URL(url).host
      } catch {
        return undefined
      }
    })()
    const name = host && url ? hostname(url) : undefined
    const target = [
      ...input.patterns,
      str("filepath"),
      str("command"),
      url,
      host,
      method,
    ].filter((item): item is string => !!item)

    const cfg = (() => {
      try {
        return load()
      } catch {
        return blank()
      }
    })()

    return cfg.rules.find((rule) => {
      if (rule.enabled === false) return false
      if (rule.permission?.length && !rule.permission.some((item) => Wildcard.match(input.permission, item))) return false
      if (rule.pattern?.length && !target.some((item) => rule.pattern!.some((pat) => Wildcard.match(item, pat)))) return false
      if (rule.path?.length && !target.some((item) => rule.path!.some((pat) => Wildcard.match(item, pat)))) return false
      if (rule.cmd?.length && !str("command")) return false
      if (rule.cmd?.length && !rule.cmd.some((pat) => Wildcard.match(str("command") ?? "", pat))) return false
      if (rule.host?.length && !host) return false
      // A rule for a host covers every port; a rule that names a port covers only that one.
      if (rule.host?.length && !rule.host.some((pat) => Wildcard.match(name ?? "", pat) || Wildcard.match(host ?? "", pat)))
        return false
      if (rule.method?.length && !method) return false
      if (rule.method?.length && !rule.method.some((pat) => Wildcard.match(method ?? "", pat))) return false
      if (rule.bytes_gt !== undefined && (bytes === undefined || bytes <= rule.bytes_gt)) return false
      if (rule.bytes_gte !== undefined && (bytes === undefined || bytes < rule.bytes_gte)) return false
      if (rule.bytes_lt !== undefined && (bytes === undefined || bytes >= rule.bytes_lt)) return false
      if (rule.bytes_lte !== undefined && (bytes === undefined || bytes > rule.bytes_lte)) return false
      return true
    })
  }
}
