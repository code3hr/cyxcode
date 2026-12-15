import { afterEach, describe, expect, test } from "bun:test"
import fs from "node:fs/promises"
import path from "node:path"
import { redactSecrets } from "../../src/cyxcode/audit"
import { Dream } from "../../src/cyxcode/dream"
import { PendingCapture } from "../../src/cyxcode/learned"
import { Memory } from "../../src/cyxcode/memory"
import { initialize } from "../../src/cyxcode/patterns"
import { getRouter } from "../../src/cyxcode/router"
import { Secrets } from "../../src/cyxcode/secrets"
import { Corrections } from "../../src/cyxcode/versioning/corrections"
import { CyxWatch } from "../../src/cyxcode/watch"
import { WatchPolicy } from "../../src/cyxcode/watch/policy"
import { disable } from "../../src/cyxcode/recall/embedder"
import { Wiki } from "../../src/cyxcode/wiki"
import { GovernanceMatcher } from "../../src/governance/matcher"
import { GovernancePolicy } from "../../src/governance/policy"
import { Instance } from "../../src/project/instance"
import { tmpdir } from "../fixture/fixture"

disable("storage tests")

afterEach(async () => {
  await Instance.disposeAll()
  CyxWatch.close()
})

const project = async (fn: (dir: string) => Promise<void>) => {
  await using root = await tmpdir({ git: true })
  const dir = path.join(root.path, "app")
  await fs.mkdir(path.join(dir, ".git"), { recursive: true })
  await fs.mkdir(path.join(dir, ".cyxcode"), { recursive: true })
  await Instance.provide({ directory: dir, fn: () => fn(dir) })
  await Instance.disposeAll()
  CyxWatch.close()
}

const note = (id: string, extra: object = {}) => ({
  id,
  file: `${id}.md`,
  tags: ["auth", "token"],
  summary: id,
  created: "2020-01-01",
  accessed: "2020-01-01",
  accessCount: 0,
  privacy: "public",
  ...extra,
})

describe("memory", () => {
  test("ignores index entries that point outside the memory directory", () =>
    project(async (dir) => {
      const outside = path.join(dir, "..", "victim.txt")
      await Bun.write(outside, "keep me")
      const base = path.join(dir, ".cyxcode", "memory")
      const files = ["../../../victim.txt", "..\\..\\..\\victim.txt", outside, "../x.md"]
      await Bun.write(
        path.join(base, "index.json"),
        JSON.stringify({ version: 1, entries: files.map((file, index) => note(`bad${index}`, { file })) }),
      )
      expect((await Memory.readIndex()).entries).toEqual([])
      await Memory.prune()
      await Dream.deduplicateMemories()
      expect(await Bun.file(outside).text()).toBe("keep me")
    }))

  test("keeps every concurrent save", () =>
    project(async () => {
      const ids = Array.from({ length: 12 }, (_, index) => `note-${index}`)
      await Promise.all(ids.map((id) => Memory.save(id, [id], `summary ${id}`, `body ${id}`)))
      expect((await Memory.readIndex()).entries.map((entry) => entry.id).sort()).toEqual(ids.sort())
    }))

  test("sets a damaged index aside instead of overwriting it", () =>
    project(async (dir) => {
      const base = path.join(dir, ".cyxcode", "memory")
      const broken = '{"version":1,"entries":[{"id":"one"'
      await Bun.write(path.join(base, "index.json"), broken)
      await Memory.save("new", ["new"], "new", "new body")
      const kept = (await fs.readdir(base)).find((file) => file.startsWith("index.damaged-"))
      expect(await Bun.file(path.join(base, kept!)).text()).toBe(broken)
      expect((await Memory.readIndex()).entries.map((entry) => entry.id)).toEqual(["new"])
    }))

  test("consolidation merges identical notes and keeps different ones with the same tags", () =>
    project(async () => {
      await Memory.save("rotation", ["auth", "token"], "key rotation", "Rotate signing keys every 90 days.")
      await Memory.save("skew", ["auth", "token"], "clock skew", "Sessions allow 30 seconds of clock skew.")
      await Memory.save("copy", ["auth", "extra"], "rotation again", "Rotate signing keys  every 90 days.\n")
      expect((await Dream.deduplicateMemories()).merged).toBe(1)
      const entries = (await Memory.readIndex()).entries
      const bodies = await Promise.all(entries.map(Memory.body))
      expect(bodies.some((body) => body.includes("clock skew"))).toBe(true)
      expect(bodies.some((body) => body.includes("signing keys"))).toBe(true)
    }))
})

describe("wiki", () => {
  test("rebuilding leaves the user's notes exactly as written", () =>
    project(async (dir) => {
      const file = path.join(dir, ".cyxcode", "wiki", "deploy.md")
      const text = [
        "---",
        "title: Deploy",
        "owner: ops",
        "aliases: [ship]",
        "---",
        "# Deploy",
        "",
        "Intro.",
        "",
        "---",
        "",
        "Rollback steps",
        "",
        "---",
        "",
        "a | b",
        "--- | ---",
        "1 | 2",
        "",
      ].join("\n")
      await Bun.write(file, text)
      await Wiki.rebuild({ force: true })
      await Wiki.writeIndex(await Wiki.readIndex())
      expect(await Bun.file(file).text()).toBe(text)
    }))

  test("a note that cannot be decrypted is left for when its key returns", () =>
    project(async (dir) => {
      const file = path.join(dir, ".cyxcode", "wiki", "vault.md")
      await Bun.write(file, "---\ntitle: Vault\ntags: [secret]\nprivacy: sensitive\n---\n# Vault\n\nprivate body\n")
      await Wiki.rebuild({ force: true })
      const idx = await Wiki.readIndex()
      await Wiki.writeIndex({ version: 1, pages: idx.pages.map((page) => ({ ...page, privacy: "sensitive" })) })
      const sealed = await Bun.file(file).text()
      expect(sealed).not.toContain("private body")
      const key = path.join(dir, ".cyxcode", "cyxwatch", "memory.key")
      const old = await Bun.file(key).text()
      await fs.rm(key)
      await Wiki.rebuild({ force: true })
      expect(await Bun.file(file).text()).toBe(sealed)
      await Bun.write(key, old)
      await Wiki.writeIndex({ version: 1, pages: idx.pages.map((page) => ({ ...page, privacy: "public" })) })
      expect(await Bun.file(file).text()).toContain("private body")
    }))
})

describe("policy", () => {
  test("one invalid rule does not disable the others, and saving keeps a copy", () =>
    project(async (dir) => {
      const file = path.join(dir, ".cyxcode", "cyxwatch", "policy.json")
      const text = JSON.stringify({
        version: 2,
        rules: [
          { cmd: ["git push*"], decision: "block" },
          { cmd: ["npm publish*"], decision: "deny" },
        ],
      })
      await Bun.write(file, text)
      expect(CyxWatch.classify({ permission: "bash", patterns: ["git push"] }).decision).toBe("block")
      await WatchPolicy.save({ version: 2, rules: [] })
      const kept = (await fs.readdir(path.dirname(file))).find((name) => name.startsWith("policy.invalid-"))
      expect(await Bun.file(path.join(path.dirname(file), kept!)).text()).toBe(text)
    }))
})

describe("secrets", () => {
  const body = "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8s9T0"
  const samples = [
    `sk-ant-api03-${body}`,
    `sk-proj-${body}`,
    `OPENAI_API_KEY=sk-${body}`,
    `AWS_SECRET_ACCESS_KEY=${body}`,
    `export DB_PASSWORD="hunter2!"`,
    `{"api_key": "${body}"}`,
    `github_pat_${body}`,
    `gho_${body}`,
    `AIza${body.slice(0, 35)}`,
    `xoxb-1234567890-${body}`,
    `postgres://app:s3cretpw@db.internal/app`,
    `-----BEGIN ENCRYPTED PRIVATE KEY-----\n${body}\n-----END ENCRYPTED PRIVATE KEY-----`,
  ]

  test("hides common key formats from models and from stored text", () => {
    for (const text of samples) {
      for (const out of [Secrets.redact(text).content, redactSecrets(text)]) {
        expect(out).toContain("[REDACTED:")
        for (const raw of [body.slice(0, 30), "hunter2!", "s3cretpw"]) expect(out).not.toContain(raw)
      }
    }
    for (const prefix of ["1: ", "<content>1: ", "  Line 3: ", ".env:3:", "C:\\app\\.env:3:", "+", "-"])
      expect(Secrets.redact(`${prefix}DB_PASSWORD=hunter2!`).content).toBe(`${prefix}DB_PASSWORD=[REDACTED:env_secret:1]`)
    expect(Secrets.redact("DB_PASSWORD=hunter2!").content).toBe("DB_PASSWORD=[REDACTED:env_secret:1]")
  })

  test("leaves ordinary source code alone so edits still match", () => {
    for (const text of [
      "const token = process.env.GITHUB_TOKEN_2",
      "password: z.string().min(8)",
      "API_KEY = os.environ['API_KEY']",
      "const apiKey = readConfiguration(path1)",
      "TOKEN_LIMIT = compute(values)",
      "token: accessTokenProvider",
      'class="sk-loading-spinner-container"',
      "https://example.com/a:b@c",
    ])
      expect(Secrets.redact(text).content).toBe(text)
  })

  test("captured errors are redacted before patterns are learned from them", () => {
    PendingCapture.record("msg_secret", `failed with sk-ant-${body}`, `curl -H 'Authorization: Bearer ${body}'`, 1)
    const [entry] = PendingCapture.drain("msg_secret")
    expect(JSON.stringify(entry)).not.toContain(body)
  })
})

describe("patterns", () => {
  test("tool patterns need a command that uses the tool", () =>
    project(async () => {
      initialize()
      await getRouter().ready
      const ids = (text: string, cmd: string) =>
        getRouter()
          .findMatching(text, cmd)
          .map((hit) => hit.match.pattern.id)
      for (const text of [
        "math.test.ts:429 expected 1",
        "import x from '../src/x'",
        "3 passing, 2 pending",
        "script exited with exit code 1",
        "(fail) returns 409 when the user already exists",
      ])
        expect([text, ids(text, "bun test")]).toEqual([text, []])
      expect(ids("pod/web 0/1 Pending", "kubectl get pods")).toContain("k8s-pod-pending")
      expect(ids("Error: resource already exists", "terraform apply")).toContain("tf-resource-exists")
      expect(ids("Cannot find module 'react'", "bun test").length).toBeGreaterThan(0)
    }))
})

describe("corrections", () => {
  test("repeating a correction renews it in the project's own stats", () =>
    project(async (dir) => {
      await Bun.write(path.join(dir, ".cyxcode", "stats.json"), JSON.stringify({ sessions: 40 }))
      await Corrections.add("prefer bun")
      expect((await Corrections.add("prefer bun")).decayBase).toBe(40)
    }))
})

describe("governance", () => {
  const run = (command: string, ip?: string) =>
    GovernancePolicy.evaluate(
      "bash",
      { command },
      ip ? GovernanceMatcher.extractTargets("bash", { command }) : [],
      [
        { action: "auto-approve", tools: ["bash"], commands: ["git status*", "ls*"] },
        { action: "blocked", tools: ["bash"], commands: ["rm -rf *"] },
      ],
      "require-approval",
    ).action

  test("approval covers only the approved command, blocking covers any part", () => {
    expect(run("ls -la 2>&1")).toBe("auto-approve")
    expect(run("git status && ls")).toBe("auto-approve")
    expect(run("ls; rm -rf /x")).toBe("blocked")
    expect(run("ls && curl http://x")).toBe("require-approval")
    expect(run("ls $(touch x)")).toBe("require-approval")
  })

  test("addresses inside URLs are treated as addresses", () => {
    expect(GovernanceMatcher.extractTargets("bash", { command: "curl http://10.0.0.5:80/x" })[0]?.type).toBe("ip")
    expect(GovernanceMatcher.classifyTarget("https://example.com/x").type).toBe("url")
  })
})
