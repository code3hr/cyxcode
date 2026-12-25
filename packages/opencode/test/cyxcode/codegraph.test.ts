import { describe, expect, test, beforeEach, afterEach } from "bun:test"
import fs from "fs/promises"
import path from "path"
import { Codegraph } from "../../src/cyxcode/codegraph"
import { CyxPaths } from "../../src/cyxcode/paths"
import { CyxWatch } from "../../src/cyxcode/watch"

describe("Codegraph", () => {
  let dir: string
  let cwd: string

  beforeEach(async () => {
    cwd = process.cwd()
    const base = path.join(cwd, ".tmp")
    await fs.mkdir(base, { recursive: true })
    dir = await fs.mkdtemp(path.join(base, "cyxgraph-test-"))
    await fs.mkdir(path.join(dir, ".opencode"), { recursive: true })
    await fs.mkdir(path.join(dir, ".git"), { recursive: true })
    await fs.mkdir(path.join(dir, "src"), { recursive: true })
    process.chdir(dir)
    CyxPaths.invalidateCache()
  })

  afterEach(async () => {
    process.chdir(cwd)
    CyxPaths.invalidateCache()
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
  })

  test("rebuild indexes imports and symbols", async () => {
    await fs.writeFile(
      path.join(dir, "src", "lib.ts"),
      [
        "export function foo() { return 1 }",
        "export const bar = 2",
        "export default function run() { return foo() }",
        "",
      ].join("\n"),
    )

    await fs.writeFile(
      path.join(dir, "src", "app.ts"),
      [
        'import { foo } from "@/lib"',
        'import run from "./lib"',
        "export function main() {",
        "  return foo() + run()",
        "}",
        "",
      ].join("\n"),
    )

    const stats = await Codegraph.rebuild()
    expect(stats.files).toBe(2)
    expect(stats.symbols).toBeGreaterThanOrEqual(3)

    const idx = await Codegraph.readIndex()
    const lib = idx.files.find((item) => item.id === "src/lib")
    const app = idx.files.find((item) => item.id === "src/app")

    expect(lib?.exports).toContain("foo")
    expect(lib?.exports).toContain("default")
    expect(app?.imports).toContain("src/lib")
    expect(app?.uses).toContain("src/lib#foo")
    expect(app?.uses).toContain("src/lib#default")

    const graph = Codegraph.graph(idx)
    expect(graph.edges).toEqual(
      expect.arrayContaining([
        { from: "src/app", to: "src/lib", type: "import" },
        { from: "src/app", to: "src/lib#foo", type: "uses" },
        { from: "src/app", to: "src/lib#default", type: "uses" },
        { from: "src/lib", to: "src/lib#foo", type: "declares" },
      ]),
    )

    const query = Codegraph.query(["foo"], idx.files)
    expect(query[0]?.id).toBe("src/lib")

    const hot = Codegraph.hotspots(idx.files, 1)
    expect(hot[0]?.id).toBe("src/app")

    const page = await Codegraph.page("src/app")
    expect(page?.content).toContain('import { foo } from "@/lib"')
  })

  const put = async (file: string, text: string) => {
    await fs.mkdir(path.dirname(path.join(dir, file)), { recursive: true })
    await fs.writeFile(path.join(dir, file), text)
  }
  const files = async () => new Map((await Codegraph.readIndex()).files.map((file) => [file.path, file]))

  test("refresh reads only what changed and follows moved files", async () => {
    await put("src/app.ts", 'import { foo } from "./lib"\nexport const app = foo\n')
    await put("src/lib.ts", "export const foo = 1\n")
    expect((await Codegraph.refresh())?.changed).toBe(2)
    expect((await Codegraph.refresh())?.changed).toBe(0)

    await put("src/lib.ts", "export const foo = 1\nexport const bar = 2\n")
    expect((await Codegraph.refresh())?.changed).toBe(1)
    expect((await files()).get("src/lib.ts")?.exports).toEqual(["foo", "bar"])

    // app.ts did not change, but its import now leads somewhere else.
    await fs.rename(path.join(dir, "src/lib.ts"), path.join(dir, "src/gone.ts"))
    await put("src/lib/index.ts", "export const foo = 3\n")
    await Codegraph.refresh()
    expect((await files()).get("src/app.ts")?.imports).toEqual(["src/lib/index"])
    await fs.rm(path.join(dir, "src/gone.ts"))
    await Codegraph.refresh()
    expect((await files()).has("src/gone.ts")).toBe(false)
  })

  test("leaves a project without saved state alone", async () => {
    await fs.rm(path.join(dir, ".opencode"), { recursive: true })
    CyxPaths.invalidateCache()
    expect(await Codegraph.refresh()).toBeUndefined()
    expect(await fs.stat(path.join(dir, ".opencode")).then(() => true, () => false)).toBe(false)
  })

  test("indexes structure, not variables inside functions", async () => {
    await put(
      "src/a.ts",
      [
        "const hidden = 1",
        "const run = async () => {",
        "  const inner = hidden",
        "  return inner",
        "}",
        "export namespace Tool {",
        "  const secret = 1",
        "  export async function start() { return run() + secret }",
        "}",
        "export default class Main {}",
        "",
      ].join("\n"),
    )
    await Codegraph.rebuild()
    expect((await files()).get("src/a.ts")?.symbols.toSorted()).toEqual(["Main", "Tool", "run", "start"])
  })

  test("resolves tsconfig paths, nested packages, compiled names and dynamic imports", async () => {
    await put("packages/one/tsconfig.json", '{ // comment\n "compilerOptions": { "paths": { "~ui/*": ["./src/ui/*"] } } }')
    await put("packages/one/src/ui/button.tsx", "export function Button() {}\n")
    await put("packages/one/src/core.ts", "export function core() {}\n")
    await put("packages/one/src/lazy.ts", "export const lazy = 1\n")
    await put(
      "packages/one/src/app.ts",
      'export async function app() {}\nimport { Button as B, type Props } from "~ui/button"\nimport { core } from "@/core"\nconst x = () => import("./lazy.js")\n',
    )
    await Codegraph.rebuild()
    const app = (await files()).get("packages/one/src/app.ts")
    expect(app?.imports.toSorted()).toEqual(["packages/one/src/core", "packages/one/src/lazy", "packages/one/src/ui/button"])
    expect(app?.uses).toContain("packages/one/src/ui/button#Button")
  })

  test("tells files with the same name apart", async () => {
    await put("src/x.ts", "export const a = 1\n")
    await put("src/x.js", "export const b = 1\n")
    await Codegraph.rebuild()
    expect((await Codegraph.readIndex()).files.map((file) => file.id).toSorted()).toEqual(["src/x.js", "src/x.ts"])
  })

  test("leaves confidential files out", async () => {
    await put("src/engine/secret.ts", "export function falcon() {}\n")
    await put("src/open.ts", "export function open() {}\n")
    await CyxWatch.savePolicy({ version: 2, rules: [], confidential: { paths: ["src/engine"], terms: [] } })
    await Codegraph.rebuild()
    expect([...(await files()).keys()]).toEqual(["src/open.ts"])
  })
})
