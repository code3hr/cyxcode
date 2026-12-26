import { afterEach, expect, test } from "bun:test"
import path from "path"
import { Instance } from "../../src/project/instance"
import { ModelID, ProviderID } from "../../src/provider/schema"
import { MessageID, SessionID } from "../../src/session/schema"
import { ToolRegistry } from "../../src/tool/registry"
import { tmpdir } from "../fixture/fixture"

afterEach(() => Instance.disposeAll())

const names = ["list_mcp_resources", "read_mcp_resource"]
const server = (...args: string[]) => ({
  type: "local" as const,
  command: [process.execPath, path.resolve(import.meta.dir, "../fixture/mcp-resources.ts"), ...args],
})

async function open(mcp: Record<string, ReturnType<typeof server>>, run: (tools: Awaited<ReturnType<typeof load>>) => Promise<void>) {
  await using tmp = await tmpdir({ config: { mcp } })
  await Instance.provide({ directory: tmp.path, fn: async () => run(await load()) })
}

const load = async () =>
  (await ToolRegistry.tools({ providerID: ProviderID.make("test"), modelID: ModelID.make("test") })).filter((tool) =>
    names.includes(tool.id),
  )

test("offers MCP resources only when a server has some", async () => {
  await open({ bare: server("bare") }, async (tools) => expect(tools).toEqual([]))
  await open({}, async (tools) => expect(tools).toEqual([]))
}, 60000)

test("lists and reads MCP resources", async () => {
  await open({ docs: server(), bare: server("bare") }, async (tools) => {
    expect(tools.map((tool) => tool.id)).toEqual(names)
    const asked: Array<{ permission: string; patterns: string[] }> = []
    const call = (id: string, args: object) =>
      tools
        .find((tool) => tool.id === id)!
        .execute(args as never, {
          sessionID: SessionID.make("ses_test"),
          messageID: MessageID.make(""),
          agent: "build",
          abort: AbortSignal.any([]),
          messages: [],
          metadata: () => {},
          ask: async (req) => void asked.push({ permission: req.permission, patterns: req.patterns }),
        })
    const read = (uri: string) => call("read_mcp_resource", { server: "docs", uri })

    const all = await call("list_mcp_resources", {})
    expect(all.output.split("\n").map((row) => (row.startsWith("{") ? JSON.parse(row) : row))).toEqual([
      "Resources (2):",
      { server: "docs", uri: "doc://one", name: "One", mimeType: "text/plain" },
      { server: "docs", uri: "doc://two", name: "Two" },
      "Templates (1):",
      { server: "docs", uriTemplate: "doc://order/{id}", name: "Order" },
    ])
    expect((await read("doc://order/7")).output).toBe("order 7 has shipped")
    expect(asked).toEqual([
      { permission: "list_mcp_resources", patterns: ["docs"] },
      { permission: "read_mcp_resource", patterns: ["docs:doc://order/7"] },
    ])

    const picture = await read("doc://picture")
    expect(picture.attachments).toEqual([
      { type: "file", mime: "image/png", url: "data:image/png;base64,aGk=", filename: "doc://picture" },
    ])
    const archive = await read("doc://archive")
    expect(archive.attachments).toEqual([])
    expect(archive.output).toContain("application/zip, cannot be shown")

    const key = await read("doc://key")
    expect(key.output).toContain("REDACTED")
    expect(key.output).not.toContain("ghp_")

    expect(read("doc://missing")).rejects.toThrow("no such document")
    expect(call("read_mcp_resource", { server: "gone", uri: "x" })).rejects.toThrow('"gone" is not connected')
    expect(call("list_mcp_resources", { server: "bare" })).rejects.toThrow("These do: docs")
  })
}, 60000)
