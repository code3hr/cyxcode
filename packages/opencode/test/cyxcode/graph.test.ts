import { describe, expect, test, beforeEach, afterEach } from "bun:test"
import fs from "fs/promises"
import os from "os"
import path from "path"
import { Graph } from "../../src/cyxcode/graph"
import { Wiki } from "../../src/cyxcode/wiki"
import { Codegraph } from "../../src/cyxcode/codegraph"
import { Memory } from "../../src/cyxcode/memory"
import { CyxPaths } from "../../src/cyxcode/paths"
import { CyxWatch } from "../../src/cyxcode/watch"
import { recordFact } from "../../src/cyxcode/recall/facts"
import { close as closeDb, setDbPathOverride } from "../../src/cyxcode/recall/db"

describe("Graph", () => {
  let dir: string
  let cwd: string
  let stub: ((texts: string[]) => Promise<Float32Array[]>) | undefined

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "cyxgraph-unified-"))
    cwd = process.cwd()
    await fs.mkdir(path.join(dir, ".opencode"), { recursive: true })
    await fs.mkdir(path.join(dir, ".git"), { recursive: true })
    await fs.mkdir(path.join(dir, "src"), { recursive: true })
    process.chdir(dir)
    CyxPaths.invalidateCache()
    setDbPathOverride(path.join(dir, "recall.sqlite"))
    CyxWatch.clear()
    stub = (globalThis as any).__cyxcode_recall_embedder_stub
    ;(globalThis as any).__cyxcode_recall_embedder_stub = async (texts: string[]) =>
      texts.map(() => Float32Array.from({ length: 384 }, () => 0))
  })

  afterEach(async () => {
    CyxWatch.clear()
    CyxWatch.close()
    closeDb()
    setDbPathOverride(null)
    process.chdir(cwd)
    CyxPaths.invalidateCache()
    ;(globalThis as any).__cyxcode_recall_embedder_stub = stub
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
  })

  test("builds a unified graph across wiki, code, memory, learned, and facts", async () => {
    await fs.writeFile(
      path.join(dir, "src", "core.ts"),
      ["export function core() {", "  return 1", "}", ""].join("\n"),
    )
    await fs.writeFile(
      path.join(dir, "src", "app.ts"),
      ['import { core } from "@/core"', "", "export function run() {", "  return core()", "}", ""].join("\n"),
    )

    await Wiki.create({
      title: "Core Notes",
      body: "See [[Lib Notes]] for the linked note.",
      tags: ["core", "graph"],
    })
    await Wiki.create({
      title: "Lib Notes",
      body: "This note exists so the wikilink resolves.",
      tags: ["library"],
    })

    await Codegraph.rebuild()

    await fs.mkdir(path.dirname(CyxPaths.learnedPath()), { recursive: true })
    await fs.writeFile(
      CyxPaths.learnedPath(),
      JSON.stringify(
        {
          version: 1,
          pending: [],
          approved: [
            {
              id: "learn-1",
              regex: "core",
              category: "shell",
              description: "Shell pattern",
              fixes: [
                {
                  id: "learn-1-fix",
                  description: "echo core",
                  command: "echo core",
                  priority: 1,
                },
              ],
            },
          ],
        },
        null,
        2,
      ),
    )

    await fs.mkdir(CyxPaths.memoryDir(), { recursive: true })
    await fs.writeFile(
      path.join(CyxPaths.memoryDir(), "index.json"),
      JSON.stringify(
        {
          version: 1,
          entries: [
            {
              id: "mem-1",
              file: "mem-1.md",
              tags: ["Core Notes"],
              summary: "Memory about the core notes",
              created: "2026-01-01",
              accessed: "2026-01-02",
              accessCount: 2,
            },
          ],
        },
        null,
        2,
      ),
    )

    await recordFact(
      {
        subject: "Core Notes",
        predicate: "relates_to",
        object: "utility",
      },
      {
        sourceEvent: "graph-test",
      },
    )
    CyxWatch.clear()

    const graph = await Graph.build()

    expect(graph.stats).toMatchObject({
      wiki: 2,
      code: 2,
      memory: 1,
      learned: 1,
      facts: 1,
    })

    expect(graph.nodes.some((node) => node.kind === "wiki" && node.title === "Core Notes")).toBe(true)
    expect(graph.nodes.some((node) => node.kind === "code" && node.id === "src/app")).toBe(true)
    expect(graph.nodes.some((node) => node.kind === "symbol" && node.id === "src/core#core")).toBe(true)
    expect(graph.nodes.some((node) => node.kind === "memory" && node.id === "mem-1")).toBe(true)
    expect(graph.nodes.some((node) => node.kind === "learned" && node.id === "learn-1")).toBe(true)
    expect(graph.nodes.some((node) => node.kind === "concept" && node.id === "concept:utility")).toBe(true)

    expect(graph.edges).toEqual(
      expect.arrayContaining([
        { from: "wiki/core-notes", to: "wiki/lib-notes", type: "wikilink" },
        { from: "src/app", to: "src/core", type: "import" },
        { from: "src/core", to: "src/core#core", type: "declares" },
        { from: "mem-1", to: "wiki/core-notes", type: "tag" },
        { from: "learn-1", to: "concept:shell", type: "category" },
        { from: "wiki/core-notes", to: "concept:utility", type: "relates_to" },
      ]),
    )
  })

  test("links CyxWatch incidents to prompts, sessions, files, and hosts", async () => {
    await fs.writeFile(
      path.join(dir, "src", "secret.ts"),
      ["export const secret = 1", ""].join("\n"),
    )
    await Codegraph.rebuild()

    await CyxWatch.turn({
      text: "Check the secret handling path.",
      sessionID: "ses_graph",
      messageID: "msg_graph",
    })

    await CyxWatch.scope({
      sessionID: "ses_graph",
      messageID: "msg_graph",
      prompt: "Check the secret handling path.",
      fn: async () => {
        await CyxWatch.note({ kind: "file.read", path: path.join(dir, "src", "secret.ts") })
        await CyxWatch.request({
          url: "https://api.example.test/upload",
          method: "POST",
          bytes: 8 * 1024 * 1024,
        })
      },
    })

    const graph = await Graph.build({ symbols: false })

    expect(graph.stats.cyxwatch).toBeGreaterThanOrEqual(3)
    expect(graph.nodes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "cyxwatch:session:ses_graph", kind: "cyxwatch" }),
        expect.objectContaining({ id: "cyxwatch:prompt:msg_graph", kind: "cyxwatch" }),
        expect.objectContaining({ id: "src/secret", kind: "code" }),
      ]),
    )
    expect(graph.nodes.some((node) => node.id.startsWith("cyxwatch:alert:") && node.kind === "cyxwatch")).toBe(true)
    expect(graph.nodes.some((node) => node.id.startsWith("cyxwatch:host:") && node.summary === "api.example.test")).toBe(true)

    expect(graph.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ to: "cyxwatch:session:ses_graph", type: "in_session" }),
        expect.objectContaining({ to: "cyxwatch:prompt:msg_graph", type: "from_prompt" }),
        expect.objectContaining({ to: "src/secret", type: "touches" }),
        expect.objectContaining({ type: "contacts" }),
        expect.objectContaining({ type: "raised_from" }),
      ]),
    )
  })

  const says = (text: string) => Graph.relevant([{ info: { role: "user" }, parts: [{ type: "text", text }] }] as any).then((list) => list.join("\n"))
  const remember = async (summary: string, privacy: string) => {
    await fs.mkdir(CyxPaths.memoryDir(), { recursive: true })
    await fs.writeFile(
      path.join(CyxPaths.memoryDir(), "index.json"),
      JSON.stringify({
        version: 1,
        entries: [{ id: "m1", file: "m1.md", tags: ["pilot"], summary, privacy, created: "2026-01-01", accessed: "2026-01-01", accessCount: 0 }],
      }),
    )
  }

  for (const privacy of ["sensitive", "never_send"]) {
    test(`keeps a ${privacy} memory out of the chat`, async () => {
      await remember("Pilot customers are ACME", privacy)
      expect(await says("tell me about the pilot customers")).toBe("")
      expect((await Graph.build()).nodes.some((node) => node.id === "m1")).toBe(true)
    })
  }

  test("does not answer one project with another's graph", async () => {
    const other = await fs.mkdtemp(path.join(os.tmpdir(), "cyxgraph-other-"))
    await fs.mkdir(path.join(other, ".opencode"))
    await fs.mkdir(path.join(other, ".git"))
    await remember("Pilot customers are ACME", "public")
    expect(await says("tell me about the pilot customers")).toContain("ACME")
    process.chdir(other)
    CyxPaths.invalidateCache()
    expect(await says("tell me about the pilot customers")).toBe("")
    process.chdir(dir)
    CyxPaths.invalidateCache()
    await fs.rm(other, { recursive: true, force: true }).catch(() => {})
  })

  test("offers code that fits the question, and nothing for small talk", async () => {
    await fs.mkdir(path.join(dir, "src", "orders"))
    await fs.writeFile(path.join(dir, "src", "orders", "total.ts"), "export function addTotals() {}\nexport function works() {}\n")
    await fs.writeFile(path.join(dir, "src", "mail.ts"), "export function sendMail() {}\n")
    await Codegraph.rebuild()
    const out = await says("the orders total is one cent off")
    expect(out).toContain("src/orders/total.ts")
    expect(out).not.toContain("mail")
    expect(await says("look at sendMail")).toContain("src/mail.ts")
    expect(await says("thanks, that works")).toBe("")
  })

  test("links notes that share a written tag, and no file when a name is ambiguous", async () => {
    await fs.mkdir(path.join(dir, "src", "a"))
    await fs.mkdir(path.join(dir, "src", "b"))
    await fs.writeFile(path.join(dir, "src", "a", "index.ts"), "export const one = 1\n")
    await fs.writeFile(path.join(dir, "src", "b", "index.ts"), "export const two = 2\n")
    await Codegraph.rebuild()
    await Wiki.create({ title: "Refunds", body: "See `index.ts` and `src/b/index.ts`.", tags: ["money", "alone"] })
    await Wiki.create({ title: "Invoices", body: "Sent monthly.", tags: ["money"] })
    Graph.forget()
    const graph = await Graph.build()
    const from = (id: string) => graph.edges.filter((edge) => edge.from === id)
    expect(from("wiki/refunds")).toContainEqual({ from: "wiki/refunds", to: "concept:money", type: "tag" })
    expect(from("wiki/invoices")).toContainEqual({ from: "wiki/invoices", to: "concept:money", type: "tag" })
    expect(graph.nodes.some((node) => node.id === "concept:alone")).toBe(false)
    expect(from("wiki/refunds").filter((edge) => edge.type === "references").map((edge) => edge.to)).toEqual(["src/b/index"])
  })

  test("begins at the best connected note", async () => {
    await Wiki.create({ title: "Alone", body: "Nothing here." })
    await Wiki.create({ title: "Hub", body: "[[left]] and [[right]]" })
    await Wiki.create({ title: "Left", body: "One." })
    await Wiki.create({ title: "Right", body: "Two." })
    const view = Graph.focus(await Graph.build(), { hop: 1 })
    expect(view.nodes.map((node) => node.id).toSorted()).toEqual(["wiki/hub", "wiki/left", "wiki/right"])
  })

  test("keeps a note out of the chat when its header or a tag asks for it", async () => {
    const wiki = path.join(CyxPaths.projectDir(), "wiki")
    await fs.mkdir(wiki, { recursive: true })
    const notes = ["---\ntitle: Falcon launch\nprivacy: sensitive\n---\nFalcon launch in May.\n", "---\ntitle: Falcon launch codes\ntags: [token]\n---\nFalcon launch.\n"]
    await Promise.all(notes.map((text, i) => fs.writeFile(path.join(wiki, `n${i}.md`), text)))
    await Wiki.rebuild()
    expect((await Graph.build()).nodes.filter((node) => node.kind === "wiki").length).toBe(2)
    expect(await says("when is the falcon launch")).toBe("")
    // Only an explicit choice encrypts a note, so the files stay as written.
    expect(await Promise.all(notes.map((_, i) => fs.readFile(path.join(wiki, `n${i}.md`), "utf-8")))).toEqual(notes)
  })

  test("a run on GitHub leaves the memory index as it is", async () => {
    await remember("Pilot customers are ACME", "public")
    await fs.writeFile(path.join(CyxPaths.memoryDir(), "m1.md"), "Pilot customers are ACME\n")
    const file = path.join(CyxPaths.memoryDir(), "index.json")
    const before = await fs.readFile(file, "utf-8")
    const ask = () => Memory.relevant([{ info: { role: "user" }, parts: [{ type: "text", text: "who are the pilot customers" }] }] as any)
    const old = process.env.CYXCODE_CLIENT
    process.env.CYXCODE_CLIENT = "github"
    expect((await ask()).join()).toContain("ACME")
    expect(await fs.readFile(file, "utf-8")).toBe(before)
    if (old === undefined) delete process.env.CYXCODE_CLIENT
    else process.env.CYXCODE_CLIENT = old
    expect((await ask()).join()).toContain("ACME")
    expect(JSON.parse(await fs.readFile(file, "utf-8")).entries[0].accessCount).toBe(1)
  })
})
