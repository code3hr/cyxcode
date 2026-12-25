import { describe, expect, test } from "bun:test"
import fs from "fs/promises"
import os from "os"
import path from "path"
import { Instance } from "../../src/project/instance"
import { devopsSkill, recoverySkill, securitySkill } from "../../src/cyxcode"
import { CommunityPatterns } from "../../src/cyxcode/community"
import { builtinPacks } from "../../src/cyxcode/community-packs"
import { generatePattern, LearnedSkill } from "../../src/cyxcode/learned"
import { CyxPaths } from "../../src/cyxcode/paths"
import { SkillRouterImpl } from "../../src/cyxcode/router"
import type { Pattern } from "../../src/cyxcode/types"
import { MessageID, SessionID } from "../../src/session/schema"
import { BashTool } from "../../src/tool/bash"
import { tmpdir } from "../fixture/fixture"
import { errors } from "./fixture/errors"

const packs: Pattern[] = Object.values(builtinPacks).flatMap((pack) =>
  pack.patterns.map((item) => ({ ...item, id: `community-${pack.name}-${item.id}`, regex: new RegExp(item.regex, "i") })),
)
const community = new LearnedSkill(packs)
community.name = "community"
const skills = [recoverySkill, securitySkill, devopsSkill, community]

function router(...extra: LearnedSkill[]) {
  const result = new SkillRouterImpl()
  for (const skill of [...skills, ...extra]) result.register(skill)
  return result
}

describe("diagnosis", () => {
  for (const item of errors)
    test(`${item.cmd.replace(/\u001b\[\d*m/g, "")}: ${JSON.stringify(item.out.slice(0, 70))}`, () => {
      const found = router().diagnose(item.out, item.cmd, "linux")
      expect(found?.final ? found.id : null).toBe(item.id)
      if (item.fix === undefined) return
      expect(found?.fixes.find((fix) => fix.command && fix.complete)?.command ?? null).toBe(item.fix)
    })

  test("no diagnosis offers a command with parts missing as if it were ready", () => {
    for (const platform of ["linux", "darwin", "win32"] as const)
      for (const item of errors)
        for (const fix of router().diagnose(item.out, item.cmd, platform)?.fixes ?? [])
          if (fix.command && fix.complete) expect(fix.command).not.toMatch(/<[\w.-]+>|\$\d/)
  })

  test("Windows is not offered Linux package managers", () => {
    const found = router().diagnose("bash: line 1: foo: command not found", "foo", "win32")
    expect(found?.final).toBe(true)
    expect(found?.text).toContain("Check the spelling of foo")
    expect(found?.text).not.toMatch(/apt|brew/)
  })

  test("shell syntax from command output never lands in a suggested command", () => {
    const skill = new LearnedSkill([
      { id: "x", regex: /missing '([^']+)'/, category: "learned", description: "x", fixes: [{ id: "x", description: "Get it", command: "get $1", priority: 1 }] },
    ])
    for (const value of ["a; rm -rf ~", "$(id)", "`id`", "a|b", "-rf", "a b"]) {
      const found = router(skill).diagnose(`missing '${value}'`, "x", "linux")
      expect(found?.final).toBe(false)
      expect(found?.text).toContain("get <value>")
    }
    expect(router(skill).diagnose("missing '@a/b-c@1.2'", "x", "linux")?.text).toContain("get @a/b-c@1.2")
  })

  test("what the project learned beats a built-in pattern", () => {
    const skill = new LearnedSkill([
      { id: "ours", regex: /Cannot find module 'gen'/, category: "learned", description: "Generated", fixes: [{ id: "x", description: "Generate", command: "npm run gen", priority: 1 }] },
    ])
    expect(router(skill).diagnose("Error: Cannot find module 'gen'", "node a.js", "linux")?.id).toBe("ours")
  })

  test("stays fast on large output", () => {
    for (const text of ["at foo (bar.ts:1:2)\n".repeat(100_000), "Could not find ".repeat(100_000), "x package '".repeat(100_000)]) {
      const start = performance.now()
      router().diagnose(text, "npm test")
      expect(performance.now() - start).toBeLessThan(1000)
    }
  })
})

describe("pattern data", () => {
  const all = skills.flatMap((skill) => skill.patterns)

  test("ids are unique", () => {
    expect(all.map((item) => item.id).filter((id, i, ids) => ids.indexOf(id) !== i)).toEqual([])
  })

  test("commands use only captures the regex has, and spell blanks as <name>", () => {
    for (const item of all) {
      const count = new RegExp(item.regex.source + "|").exec("")!.length - 1
      for (const fix of item.fixes) {
        expect(fix.command || fix.instructions).toBeTruthy()
        for (const [, index] of `${fix.command ?? ""} ${fix.instructions ?? ""}`.matchAll(/\$(\d+)/g))
          expect([item.id, Number(index) <= count]).toEqual([item.id, true])
        expect([item.id, /\$[a-z]{2,}|user@host|\/path\/to/.test(fix.command ?? "")]).toEqual([item.id, false])
      }
    }
  })
})

describe("learning", () => {
  const learn = (error: string, ai: string) => {
    const item = generatePattern(error, ai, "cmd")!
    const skill = new LearnedSkill([{ ...item, regex: new RegExp(item.regex, "i") }])
    return (text: string) => router(skill).diagnose(text, "cmd", "linux")
  }

  test("a learned fix follows the name in the new error", () => {
    const ask = learn("Error: gadget 'express' is absent", "Run `tool add express` to fix it.")
    expect(ask("Error: gadget 'express' is absent")?.text).toContain("tool add express")
    expect(ask("Error: gadget 'lodash' is absent")?.text).toContain("tool add lodash")
  })

  test("a fix that does not mention the name applies only to that name", () => {
    const ask = learn("Error: gadget 'alpha' is absent", "Run `tool enable beta` to fix it.")
    expect(ask("Error: gadget 'alpha' is absent")?.final).toBe(true)
    expect(ask("Error: gadget 'other' is absent")).toBeUndefined()
  })

  test("paths, versions, hashes and positions may differ", () => {
    const ask = learn(
      "Error: gadget failed in /home/me/app/a.ts:10:4 at 1.2.3 (abc1234def)",
      "Run `tool reset cache` to fix it.",
    )
    expect(ask("Error: gadget failed in /srv/x/y/b.ts:7:22 at 4.0.1 (99ff001122)")?.final).toBe(true)
  })

  test("a code block in another language is not saved as a command", () => {
    const item = generatePattern("Error: gadget failed badly", "Change it:\n```ts\nconst x = 1\n```", "cmd")
    expect(item?.fixes[0].command).toBeUndefined()
  })
})

describe("bundled packs", () => {
  test("untouched old packs are updated; edited and removed ones are left alone", async () => {
    const home = await fs.mkdtemp(path.join(os.tmpdir(), "cyxpacks-"))
    const prev = process.env.CYXWIZ_TEST_HOME
    process.env.CYXWIZ_TEST_HOME = home
    CyxPaths.invalidateCache()
    try {
      const dir = CyxPaths.globalCommunityDir()
      expect(dir.startsWith(home)).toBe(true)
      const old = await Bun.file(path.join(import.meta.dir, "fixture", "go-1.0.0.json")).json()
      await Bun.write(path.join(dir, "go.json"), JSON.stringify(old, null, 4))
      await Bun.write(path.join(dir, "bun.json"), JSON.stringify({ ...old, name: "mine" }))
      await CommunityPatterns.ensureBuiltinPacks()
      expect((await Bun.file(path.join(dir, "go.json")).json()).version).toBe(builtinPacks.go.version)
      expect((await Bun.file(path.join(dir, "bun.json")).json()).name).toBe("mine")
      expect((await fs.readdir(dir)).sort()).toEqual(["bun.json", "go.json"])
    } finally {
      if (prev === undefined) delete process.env.CYXWIZ_TEST_HOME
      else process.env.CYXWIZ_TEST_HOME = prev
      CyxPaths.invalidateCache()
      await fs.rm(home, { recursive: true, force: true })
    }
  })
})

test("the shell tool ends the turn only for a specific diagnosis", async () => {
  await using tmp = await tmpdir({
    init: async (dir) => {
      await Bun.write(path.join(dir, "exact.ts"), `console.error("Error: Cannot find module 'express'"); process.exit(1)`)
      await Bun.write(path.join(dir, "broad.ts"), `console.error("open x: Permission denied"); process.exit(1)`)
      await Bun.write(path.join(dir, "slow.ts"), `console.error("Error: Cannot find module 'express'"); await Bun.sleep(60000)`)
    },
  })
  await Instance.provide({
    directory: tmp.path,
    fn: async () => {
      const bash = await BashTool.init()
      const run = (file: string, timeout?: number) =>
        bash.execute(
          { command: `bun run ${file}`, description: "Fail on purpose", timeout },
          {
            sessionID: SessionID.make("ses_diagnose"),
            messageID: MessageID.make("msg_diagnose"),
            callID: "diagnose",
            agent: "build",
            abort: new AbortController().signal,
            messages: [],
            metadata: () => {},
            ask: async () => {},
          },
        )
      const exact = await run("exact.ts")
      expect(exact.metadata.cyxcodeMatched).toBe(true)
      expect(exact.output).toContain("finish the user's request")
      expect(exact.output).toContain("[CyxCode] Pattern matched:")
      const broad = await run("broad.ts")
      expect(broad.metadata.cyxcodeMatched).toBe(false)
      expect(broad.output).toContain("[CyxCode hint]")
      const slow = await run("slow.ts", 3000)
      expect(slow.metadata.cyxcodeMatched).toBe(false)
      expect(slow.output).not.toContain("[CyxCode")
    },
  })
})
