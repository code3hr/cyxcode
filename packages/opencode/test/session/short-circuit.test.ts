import { expect, test } from "bun:test"
import path from "node:path"
import { Instance } from "../../src/project/instance"
import { CyxPaths } from "../../src/cyxcode/paths"
import { PendingCapture } from "../../src/cyxcode/learned"
import { CyxWatch } from "../../src/cyxcode/watch"
import { close } from "../../src/cyxcode/recall/db"
import { ModelID, ProviderID } from "../../src/provider/schema"
import { Session } from "../../src/session"
import { SessionPrompt } from "../../src/session/prompt"
import { tmpdir } from "../fixture/fixture"

test("a known fix reaches the AI, which goes on with the request", async () => {
  const state = { file: "", requests: 0, seen: "" }
  const reply = (delta: object, finish: string) =>
    new Response(
      [
        { choices: [{ index: 0, delta, finish_reason: null }] },
        { choices: [{ index: 0, delta: {}, finish_reason: finish }] },
      ]
        .map((item) => `data: ${JSON.stringify(item)}\n\n`)
        .join("") + "data: [DONE]\n\n",
      { headers: { "content-type": "text/event-stream" } },
    )
  using server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const body = (await req.json()) as { tools?: unknown[] }
      if (!body.tools?.length) return reply({ content: "Title" }, "stop")
      state.requests++
      state.seen = JSON.stringify(body)
      if (state.requests > 1) return reply({ content: "I will look into it." }, "stop")
      const args = JSON.stringify({ command: `bun run ${state.file}`, description: "Fail on purpose" })
      return reply(
        { tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "bash", arguments: args } }] },
        "tool_calls",
      )
    },
  })
  await using tmp = await tmpdir({
    git: true,
    init: async (dir) => {
      await Bun.write(path.join(dir, ".cyxcode", "patterns", "learned.json"), '{"version":1,"pending":[],"approved":[]}')
      await Bun.write(path.join(dir, "exact.ts"), `console.error("Error: Cannot find module 'express'"); process.exit(1)`)
      await Bun.write(path.join(dir, "broad.ts"), `console.error("open x: Permission denied"); process.exit(1)`)
    },
    config: {
      model: "circuit/test",
      small_model: "circuit/test",
      permission: { bash: "allow" },
      snapshot: false,
      provider: {
        circuit: {
          npm: "@ai-sdk/openai-compatible",
          api: `${server.url.origin}/v1`,
          options: { apiKey: "test" },
          models: { test: { name: "Test", tool_call: true, limit: { context: 128000, output: 8192 } } },
        },
      },
    },
  })
  const cwd = process.cwd()
  process.chdir(tmp.path)
  CyxPaths.invalidateCache()
  try {
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        await CyxWatch.savePolicy({
          version: 2,
          rules: [{ permission: ["webfetch"], host: [server.url.host], decision: "allow" }],
        })
        const run = async (file: string) => {
          state.file = file
          state.requests = 0
          const session = await Session.create({ title: file })
          const result = await SessionPrompt.prompt({
            sessionID: session.id,
            model: { providerID: ProviderID.make("circuit"), modelID: ModelID.make("test") },
            parts: [{ type: "text", text: "Run the script." }],
          })
          const text = result.parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n")
          // The summary is written in the background and would otherwise outlive the test's database
          for (let i = 0; i < 100; i++) {
            const all = await Session.messages({ sessionID: session.id })
            if (all.some((msg) => msg.info.role === "user" && msg.info.summary)) break
            await Bun.sleep(50)
          }
          return { text, requests: state.requests, seen: state.seen }
        }
        const exact = await run("exact.ts")
        expect(exact.requests).toBe(2)
        expect(exact.seen).toContain("add express")
        expect(exact.seen).toContain("finish the user's request")
        expect(exact.text).toContain("I will look into it.")

        const broad = await run("broad.ts")
        expect(broad.requests).toBe(2)
        expect(broad.seen).not.toContain("finish the user's request")
        expect(broad.text).toContain("I will look into it.")
        await Instance.dispose()
        const stats = await Bun.file(path.join(tmp.path, ".cyxcode", "stats.json")).json()
        expect(stats).toMatchObject({ matches: 1, misses: 1, hitRate: 0.5 })
        expect(stats.tokensSaved).toBeGreaterThan(0)
      },
    })
  } finally {
    PendingCapture.drainAll()
    CyxWatch.close()
    close()
    process.chdir(cwd)
    CyxPaths.invalidateCache()
  }
}, 60_000)
