import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { Entitled } from "../../src/plugin/entitled"

const saved = process.env.CYXCODE_MODELS_PATH
let hits = 0
let reply: () => Response = () => new Response("down", { status: 500 })
// The guard on outgoing requests refuses local servers, so the answer is given in place of the network.
const real = globalThis.fetch
const slug = (id: string, visibility = "list") => ({ slug: id, visibility, supported_in_api: true, context_window: 272_000 })
const ask = (account: string) =>
  Entitled.get({ account, url: "https://chatgpt.com/backend-api/codex/models", headers: {}, parse: Entitled.codex })

beforeAll(() => {
  delete process.env.CYXCODE_MODELS_PATH
  globalThis.fetch = Object.assign(async () => (hits++, reply()), { preconnect: real.preconnect })
})
afterAll(() => {
  process.env.CYXCODE_MODELS_PATH = saved
  globalThis.fetch = real
})

describe("plugin.entitled", () => {
  test("ChatGPT: keeps what is listed, with its size", () => {
    expect(Entitled.codex({ models: [slug("gpt-6.2-sol"), slug("gpt-5.6-sol", "hide")] })).toEqual({ "gpt-6.2-sol": 272_000 })
    expect(Entitled.codex({ models: [] })).toBeUndefined()
    expect(Entitled.codex({ error: "x" })).toBeUndefined()
  })

  test("Copilot: a plan without chat models offers none", () => {
    const item = (id: string, on: boolean, state = "enabled") => ({ id, model_picker_enabled: on, policy: { state } })
    expect(Entitled.copilot({ data: [item("a", true), item("b", true, "disabled"), item("c", false)] })).toEqual({ a: null })
    expect(Entitled.copilot({ data: [item("c", false)] })).toEqual({})
    expect(Entitled.copilot({ message: "unauthorized" })).toBeUndefined()
  })

  test("asks once, then answers from the last list", async () => {
    const account = "once-" + Date.now()
    hits = 0
    expect(await ask(account)).toBeUndefined()
    reply = () => Response.json({ models: [slug("gpt-7-sol")] })
    expect(await ask(account)).toEqual({ "gpt-7-sol": 272_000 })
    reply = () => new Response("down", { status: 500 })
    expect(await ask(account)).toEqual({ "gpt-7-sol": 272_000 })
    expect(hits).toBe(2)
    expect(await ask("other-" + account)).toBeUndefined()
  })
})
