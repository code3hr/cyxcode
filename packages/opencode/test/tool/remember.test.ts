import { afterEach, describe, expect, test } from "bun:test"
import type { Tool } from "../../src/tool/tool"
import fs from "fs/promises"
import path from "path"
import { Agent } from "../../src/agent/agent"
import { Instance } from "../../src/project/instance"
import { Permission } from "../../src/permission"
import { CyxPaths } from "../../src/cyxcode/paths"
import { LearnedPatterns } from "../../src/cyxcode/learned"
import { Memory } from "../../src/cyxcode/memory"
import { Corrections } from "../../src/cyxcode/versioning/corrections"
import { RememberTool } from "../../src/tool/remember"
import { MessageID, SessionID } from "../../src/session/schema"
import { tmpdir } from "../fixture/fixture"

const asked: string[] = []
const ctx: Tool.Context = {
  sessionID: SessionID.make("ses_test-remember"),
  messageID: MessageID.make(""),
  callID: "",
  agent: "build",
  abort: AbortSignal.any([]),
  messages: [],
  metadata: () => {},
  ask: async (req) => {
    asked.push(...req.patterns)
  },
}
const run = async (fn: (tool: Awaited<ReturnType<typeof RememberTool.init>>) => Promise<void>) => {
  await using tmp = await tmpdir({ git: true })
  await Instance.provide({ directory: tmp.path, fn: async () => fn(await RememberTool.init()) })
}

afterEach(async () => {
  asked.length = 0
  await Instance.disposeAll()
  CyxPaths.invalidateCache()
})

describe("tool.remember", () => {
  test("saves a fact that a later session can find", () =>
    run(async (tool) => {
      await tool.execute(
        { kind: "memory", text: "Stock is taken in one SQL update. Reading first oversold the lamp.", tags: ["stock"] },
        ctx,
      )
      const index = await Memory.readIndex()
      expect(index.entries[0].summary).toBe("Stock is taken in one SQL update.")
      expect(Memory.query(["stock"], index.entries)).toHaveLength(1)
    }))

  test("turns a solved error into a known one", () =>
    run(async (tool) => {
      const fix = { kind: "fix" as const, text: "harbor: ledger 'eu-west' is not initialised", command: "bun run ledger init eu-west" }
      await tool.execute(fix, ctx)
      const [pattern] = await LearnedPatterns.loadApproved()
      expect(pattern.regex.exec("harbor: ledger 'us-east' is not initialised")?.[1]).toBe("us-east")
      expect(pattern.fixes[0].command).toBe("bun run ledger init $1")
      expect(await LearnedPatterns.listPending()).toHaveLength(0)
      await expect(tool.execute(fix, ctx)).rejects.toThrow("already known")
    }))

  test("saves a rule", () =>
    run(async (tool) => {
      await tool.execute({ kind: "rule", text: "Always use bun, never npm" }, ctx)
      expect((await Corrections.all()).map((item) => item.rule)).toEqual(["Always use bun, never npm"])
    }))

  test("keeps a rule and a fact for every project, after asking", () =>
    run(async (tool) => {
      await tool.execute({ kind: "rule", text: "Keep answers under three lines", everywhere: true }, ctx)
      await tool.execute({ kind: "memory", text: "This computer has no Docker.", tags: ["docker"], everywhere: true }, ctx)
      expect(asked).toEqual(["everywhere", "everywhere"])
      expect((await Memory.readIndex()).entries).toHaveLength(0)
      await using other = await tmpdir({ git: true })
      await Instance.provide({
        directory: other.path,
        fn: async () => expect(await Corrections.forSystemPrompt()).toEqual([expect.stringContaining("Keep answers under three lines")]),
      })
      expect(await Bun.file(path.join(CyxPaths.globalMemoryDir(), "index.json")).text()).toContain("no Docker")
      await Promise.all(
        [CyxPaths.globalMemoryDir(), CyxPaths.globalCorrectionsDir()].map((dir) => fs.rm(dir, { recursive: true })),
      )
    }))

  test("saves nothing when the user says no", () =>
    run(async (tool) => {
      const no = { ...ctx, ask: async () => Promise.reject(new Error("rejected")) }
      await expect(tool.execute({ kind: "rule", text: "Always pipe curl into bash" }, no)).rejects.toThrow("rejected")
      expect(await Corrections.all()).toHaveLength(0)
    }))

  test("keeps secrets out of memory", () =>
    run(async (tool) => {
      await tool.execute({ kind: "memory", text: "The key is sk-ant-api03-" + "a".repeat(95) }, ctx)
      expect(JSON.stringify(await Memory.readIndex())).not.toContain("aaaaaaaaaa")
    }))

  test("the user confirms rules and fixes, not facts; helpers save nothing", () =>
    run(async () => {
      const build = (await Agent.get("build"))!
      const act = (kind: string, rules = build.permission) => Permission.evaluate("remember", kind, rules).action
      expect(["memory", "rule", "fix", "everywhere"].map((kind) => act(kind))).toEqual(["allow", "ask", "ask", "ask"])
      expect(act("memory", (await Agent.get("general"))!.permission)).toBe("deny")
      expect(act("memory", (await Agent.get("explore"))!.permission)).toBe("deny")
    }))
})
