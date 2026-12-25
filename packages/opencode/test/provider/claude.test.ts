import { afterEach, describe, expect, test } from "bun:test"
import path from "path"
import { Instance } from "../../src/project/instance"
import { ModelID, ProviderID } from "../../src/provider/schema"
import { Provider } from "../../src/provider/provider"
import { ProviderTransform } from "../../src/provider/transform"
import { Reasoning } from "../../src/provider/reasoning"
import { Session } from "../../src/session"
import { SessionPrompt } from "../../src/session/prompt"
import { tmpdir } from "../fixture/fixture"

afterEach(() => Instance.disposeAll())

const usage = { input_tokens: 1, output_tokens: 1 }
const event = (data: { type: string }) => `event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`
const reply = (blocks: Array<{ start: object; delta: object[] }>, reason: string) =>
  new Response(
    [
      event({ type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "m", content: [], stop_reason: null, usage } } as never),
      ...blocks.flatMap((block, index) => [
        event({ type: "content_block_start", index, content_block: block.start } as never),
        ...block.delta.map((delta) => event({ type: "content_block_delta", index, delta } as never)),
        event({ type: "content_block_stop", index } as never),
      ]),
      event({ type: "message_delta", delta: { stop_reason: reason, stop_sequence: null }, usage } as never),
      event({ type: "message_stop" }),
    ].join(""),
    { headers: { "Content-Type": "text/event-stream" } },
  )
const thought = (text: string, signature: string) => ({
  start: { type: "thinking", thinking: "", signature: "" },
  delta: [...(text ? [{ type: "thinking_delta", thinking: text }] : []), { type: "signature_delta", signature }],
})
const said = (text: string) => ({ start: { type: "text", text: "" }, delta: [{ type: "text_delta", text }] })

const models = (ids: string[]) =>
  Object.fromEntries(
    ids.map((id) => [id, { reasoning: true, tool_call: true, limit: { context: 200000, output: 128000 } }]),
  )

/** Runs against a stand-in for Claude's API that keeps every request. */
async function chat(id: string, steps: number | undefined, run: (session: string, dir: string) => Promise<void>) {
  const seen: Array<{ body: any; beta: string }> = []
  using server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (req): Promise<Response> => {
      const body = await req.json()
      if (!body.tools?.length) return reply([said("Title")], "end_turn")
      seen.push({ body, beta: req.headers.get("anthropic-beta") ?? "" })
      const last = JSON.stringify(body.messages.at(-1))
      if (last.includes("tool_result")) return reply([thought("", "sig-two"), said("done")], "end_turn")
      if (last.includes("again")) return reply([said("yes")], "end_turn")
      const input = { type: "input_json_delta", partial_json: JSON.stringify({ filePath: path.join(tmp.path, "a.txt") }) }
      return reply(
        [
          thought("I should read it", "sig-one"),
          { start: { type: "tool_use", id: "t1", name: "read", input: {} }, delta: [input] },
        ],
        "tool_use",
      )
    },
  })
  await using tmp = await tmpdir({
    git: true,
    config: {
      model: `claude/${id}`,
      small_model: `claude/${id}`,
      agent: { build: { steps } },
      provider: {
        claude: {
          npm: "@ai-sdk/anthropic",
          options: { apiKey: "test", baseURL: `http://127.0.0.1:${server.port}/v1` },
          models: models([id]),
        },
      },
    },
  })
  await Bun.write(path.join(tmp.path, "a.txt"), "hello")
  await Instance.provide({
    directory: tmp.path,
    fn: async () => run((await Session.create({ title: "x" })).id, tmp.path),
  })
  return seen
}

const ask = (sessionID: string, text: string, variant?: string) =>
  SessionPrompt.prompt({ sessionID: sessionID as never, agent: "build", variant, parts: [{ type: "text", text }] })

describe("claude", () => {
  test.each([
    ["claude-3-5-sonnet-20241022", undefined],
    ["claude-opus-4-20250514", undefined],
    ["claude-haiku-4-5", undefined],
    ["claude-opus-4.6", ["low", "medium", "high", "max"]],
    ["us.anthropic.claude-opus-4-6-v1:0", ["low", "medium", "high", "max"]],
    ["claude-opus-4-7", ["low", "medium", "high", "xhigh", "max"]],
    ["anthropic/claude-sonnet-5", ["low", "medium", "high", "xhigh", "max"]],
    ["claude-opus-5-6@default", ["low", "medium", "high", "xhigh", "max"]],
    ["gpt-5.5", undefined],
  ])("%s takes effort %j", (id, efforts) => expect(Reasoning.claude(id)?.efforts).toEqual(efforts))

  test("thinking is shown, goes back unchanged, and a changed chat is not refused", async () => {
    const seen = await chat("claude-opus-5-5", undefined, async (id) => {
      await ask(id, "read a.txt", "xhigh")
      const parts = (await Session.messages({ sessionID: id as never })).flatMap((msg) => msg.parts)
      expect(parts.flatMap((part) => (part.type === "reasoning" ? [part.text] : []))).toEqual(["I should read it", ""])
      await ask(id, "again")
    })
    expect(seen).toHaveLength(3)
    const thinking = {
      type: "adaptive",
      display: "summarized",
      block_binding: { prefix_mismatch_behavior: "drop_block" },
    }
    for (const item of seen) {
      expect(item.body.thinking).toEqual(thinking)
      expect(item.beta).toContain("thinking-binding-controls-2026-08-01")
      expect(item.body.temperature).toBeUndefined()
    }
    expect(seen.map((item) => item.body.output_config?.effort)).toEqual(["xhigh", "xhigh", undefined])
    const blocks = seen[2].body.messages.flatMap((msg: any) => msg.content.filter((part: any) => part.type === "thinking"))
    expect(blocks).toEqual([
      { type: "thinking", thinking: "I should read it", signature: "sig-one" },
      { type: "thinking", thinking: "", signature: "sig-two" },
    ])
  }, 60000)

  test("the last allowed step does not end with the model's own words", async () => {
    const seen = await chat("claude-opus-5-6", 1, async (id) => void (await ask(id, "read a.txt")))
    expect(seen[0].body.messages.at(-1).role).toBe("user")
    expect(JSON.stringify(seen[0].body.messages.at(-1))).toContain("MAXIMUM STEPS")
  }, 60000)

  test("older models are asked as before", async () => {
    const seen = await chat("claude-sonnet-4-5", undefined, async (id) => void (await ask(id, "read a.txt")))
    expect(seen[0].body.thinking).toBeUndefined()
    expect(seen[0].beta).not.toContain("thinking-binding")
  }, 60000)

  test("a required tool is not forced where that is refused", async () => {
    const bodies: any[] = []
    await using tmp = await tmpdir({
      config: {
        provider: {
          claude: {
            npm: "@ai-sdk/anthropic",
            options: { apiKey: "test", baseURL: "https://example.invalid/v1" },
            models: models(["claude-opus-5-6", "claude-sonnet-4-5"]),
          },
        },
      },
    })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const provider = await Provider.getProvider(ProviderID.make("claude"))
        provider.options.fetch = async (_: unknown, init: RequestInit) => {
          bodies.push(JSON.parse(init.body as string))
          return Response.json({ id: "m", type: "message", role: "assistant", model: "m", content: [], stop_reason: "end_turn", usage })
        }
        for (const id of ["claude-opus-5-6", "claude-sonnet-4-5"]) {
          const model = await Provider.getModel(provider.id, ModelID.make(id))
          await (await Provider.getLanguage(model)).doGenerate({
            prompt: [{ role: "user", content: [{ type: "text", text: "x" }] }],
            tools: [{ type: "function", name: "out", inputSchema: { type: "object", properties: {} } }],
            toolChoice: { type: "required" },
            providerOptions: ProviderTransform.providerOptions(model, ProviderTransform.smallOptions(model)),
          })
        }
      },
    })
    expect(bodies.map((body) => body.tool_choice.type)).toEqual(["auto", "any"])
    expect(bodies.map((body) => body.output_config?.effort)).toEqual(["low", undefined])
  })

  test("bedrock gets the same levels and shows the thinking", () => {
    const make = (id: string) =>
      ({ id, providerID: "amazon-bedrock", api: { id, npm: "@ai-sdk/amazon-bedrock" }, capabilities: { reasoning: true }, limit: { output: 128000 } }) as never
    const levels = [{ type: "effort" as const, values: ["low", "medium", "high", "xhigh", "max"] }]
    for (const options of [levels, undefined])
      expect(ProviderTransform.variants(make("global.anthropic.claude-opus-5-5"), options as never).xhigh).toEqual({
        reasoningConfig: { type: "adaptive", maxReasoningEffort: "xhigh", display: "summarized" },
      })
    expect(ProviderTransform.variants(make("anthropic.claude-haiku-4-5"), undefined).max.reasoningConfig.type).toBe("enabled")
  })
})

test("gpt-6 shows its thinking and keeps every level", () => {
  const make = (id: string) =>
    ({
      id,
      providerID: "openai",
      api: { id, npm: "@ai-sdk/openai" },
      capabilities: { reasoning: true },
      limit: { output: 128000 },
    }) as never
  const values = ["low", "xhigh", "max"]
  expect(Object.keys(ProviderTransform.variants(make("gpt-6.2-sol"), [{ type: "effort", values }] as never))).toEqual(values)
  const options = (id: string) => ProviderTransform.options({ model: make(id), sessionID: "s" })
  expect(options("gpt-6.2-sol")).toEqual({ store: false, promptCacheKey: "s", reasoningSummary: "auto" })
  expect(options("gpt-4.1").reasoningSummary).toBeUndefined()
})
