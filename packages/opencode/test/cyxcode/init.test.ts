import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import fs from "fs/promises"
import path from "path"
import { CyxPaths } from "../../src/cyxcode/paths"
import { create, createGlobal, kind } from "../../src/cyxcode/cyxinit"
import { tmpdir } from "../fixture/fixture"

const read = (...parts: string[]) => fs.readFile(path.join(...parts), "utf-8")

describe("cyxcode init", () => {
  let home: Awaited<ReturnType<typeof tmpdir>>
  const before = process.env.CYXWIZ_TEST_HOME

  beforeEach(async () => {
    home = await tmpdir()
    process.env.CYXWIZ_TEST_HOME = home.path
    CyxPaths.invalidateCache()
  })

  afterEach(async () => {
    if (before === undefined) delete process.env.CYXWIZ_TEST_HOME
    if (before !== undefined) process.env.CYXWIZ_TEST_HOME = before
    CyxPaths.invalidateCache()
    await home[Symbol.asyncDispose]()
  })

  test("creates the project's folder", async () => {
    await using tmp = await tmpdir({ git: true })
    await fs.writeFile(path.join(tmp.path, "package.json"), "{}")
    const result = await create(tmp.path)
    const root = path.join(tmp.path, ".cyxcode")

    expect(result?.type).toBe("node")
    expect((await fs.readdir(root)).sort()).toEqual(
      [".gitignore", "agent", "codegraph", "command", "config.json", "history", "memory", "patterns", "skills", "wiki"].sort(),
    )
    expect((await fs.readdir(path.join(root, "history"))).sort()).toEqual(["commits", "corrections"])
    expect(await fs.readdir(path.join(root, "command"))).toEqual([])
    expect(JSON.parse(await read(root, "config.json"))).toMatchObject({ version: 1, projectType: "node" })
    expect(await read(root, "skills", "lean-software-guardrails", "SKILL.md")).toContain("name: lean-software-guardrails")
  })

  test("keeps history, activity and the recall index out of git", async () => {
    await using tmp = await tmpdir({ git: true })
    await create(tmp.path)
    const lines = (await read(tmp.path, ".cyxcode", ".gitignore")).split("\n")
    expect(lines).toEqual(expect.arrayContaining(["history/", "stats.json", "recall.db*", "cyxwatch/*"]))
  })

  test("adds to an existing .gitignore, once", async () => {
    await using tmp = await tmpdir({ git: true })
    await fs.writeFile(path.join(tmp.path, ".gitignore"), "node_modules/\n.env")
    await create(tmp.path)
    await fs.rm(path.join(tmp.path, ".cyxcode"), { recursive: true })
    await create(tmp.path)
    expect(await read(tmp.path, ".gitignore")).toBe("node_modules/\n.env\n.cyxcode/history/\n")
  })

  test("leaves an existing folder alone", async () => {
    await using tmp = await tmpdir({ git: true })
    await fs.mkdir(path.join(tmp.path, ".cyxcode"))
    expect(await create(tmp.path)).toBeUndefined()
    expect(await fs.readdir(path.join(tmp.path, ".cyxcode"))).toEqual([])
  })

  test("copies what CyxCode kept in .opencode, unless told not to", async () => {
    await using tmp = await tmpdir({ git: true })
    await fs.mkdir(path.join(tmp.path, ".opencode", "memory"), { recursive: true })
    await fs.writeFile(path.join(tmp.path, ".opencode", "memory", "note.md"), "a note")

    expect((await create(tmp.path, false))?.report).toBeUndefined()
    await fs.rm(path.join(tmp.path, ".cyxcode"), { recursive: true })
    expect((await create(tmp.path))?.report?.memories).toBe(1)
    expect(await read(tmp.path, ".cyxcode", "memory", "note.md")).toBe("a note")
  })

  // A copy would live on in the project after the rule is changed or removed for every project.
  test("does not copy the rules for every project into this one", async () => {
    await createGlobal()
    await fs.writeFile(path.join(home.path, ".cyxcode", "corrections", "use-bun.json"), "{}")
    await using tmp = await tmpdir({ git: true })
    await create(tmp.path)
    expect(await fs.readdir(path.join(tmp.path, ".cyxcode", "history", "corrections"))).toEqual([])
  })

  test("creates the folder for every project, and keeps what is in it", async () => {
    expect((await createGlobal()).root).toBe(path.join(home.path, ".cyxcode"))
    const file = path.join(home.path, ".cyxcode", "config.json")
    await fs.writeFile(file, "mine")
    expect((await createGlobal()).made).toEqual([])
    expect(await read(file)).toBe("mine")
    expect(await fs.readdir(path.join(home.path, ".cyxcode"))).toEqual(
      expect.arrayContaining(["community", "corrections", "memory", "patterns", "skills"]),
    )
  })

  test.each([
    ["package.json", "node"],
    ["Cargo.toml", "rust"],
    ["go.mod", "go"],
    ["pyproject.toml", "python"],
    ["requirements.txt", "python"],
    ["build.gradle", "java"],
    ["pom.xml", "java"],
    ["notes.txt", "unknown"],
  ])("recognises a project with %s as %s", async (file, type) => {
    await using tmp = await tmpdir()
    await fs.writeFile(path.join(tmp.path, file), "")
    expect(await kind(tmp.path)).toBe(type)
  })
})
