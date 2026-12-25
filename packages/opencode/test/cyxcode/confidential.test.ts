import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"
import fs from "node:fs/promises"
import path from "node:path"
import type { ModelMessage } from "ai"
import { CyxMigration } from "../../src/cyxcode/migration"
import { CyxPaths } from "../../src/cyxcode/paths"
import { disable } from "../../src/cyxcode/recall/embedder"
import { Secrets } from "../../src/cyxcode/secrets"
import { CyxWatch } from "../../src/cyxcode/watch"
import { Confidential } from "../../src/cyxcode/watch/confidential"
import { WatchPolicy } from "../../src/cyxcode/watch/policy"
import { Instance } from "../../src/project/instance"
import { Provider } from "../../src/provider/provider"
import { ModelID, ProviderID } from "../../src/provider/schema"
import { Session } from "../../src/session"
import { LLM } from "../../src/session/llm"
import { MessageID, PartID } from "../../src/session/schema"
import { BashTool } from "../../src/tool/bash"
import { EditTool } from "../../src/tool/edit"
import { GlobTool } from "../../src/tool/glob"
import { GrepTool } from "../../src/tool/grep"
import { ReadTool } from "../../src/tool/read"
import { WriteTool } from "../../src/tool/write"
import { tmpdir } from "../fixture/fixture"

disable("confidential tests")

const requests: string[] = []
const state = {} as { server: ReturnType<typeof Bun.serve> }

beforeAll(() => {
  state.server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      requests.push(await req.text())
      const chunk = (delta: object, finish?: string) =>
        `data: ${JSON.stringify({ id: "1", object: "chat.completion.chunk", choices: [{ delta, finish_reason: finish }] })}\n\n`
      return new Response(`${chunk({ role: "assistant", content: "ok" })}${chunk({}, "stop")}data: [DONE]\n\n`, {
        headers: { "Content-Type": "text/event-stream" },
      })
    },
  })
})

afterAll(() => state.server.stop(true))

afterEach(async () => {
  requests.length = 0
  await Instance.disposeAll()
  CyxWatch.close()
})

const engine = [
  'import path from "path"',
  "",
  "export function anneal(grid: number[][], heat: number) {",
  "  const sweep = grid.map((row) => row.reduce((a, b) => a + b * heat, 0))",
  "  const bias = heat / 7.31",
  "  return sweep.map((cell) => cell - bias)",
  "}",
].join("\n")
const plain = ['import path from "path"', "", "export function greet(name: string) {", "  return `Hello ${name}`", "}"].join("\n")
const parts = ["anneal(grid", "sweep.map", "7.31"]

async function project(confidential: object | undefined, fn: (dir: string) => Promise<void>) {
  await using tmp = await tmpdir({ git: true })
  const dir = tmp.path
  const model = { name: "M", tool_call: true, limit: { context: 32000, output: 1000 } }
  const provider = {
    npm: "@ai-sdk/openai-compatible",
    options: { apiKey: "k", baseURL: `${state.server.url.origin}/v1` },
    models: { m: model, "big:cloud": model },
  }
  await Bun.write(path.join(dir, "opencode.json"), JSON.stringify({ provider: { outside: provider, house: provider } }))
  await Bun.write(path.join(dir, "src/engine/anneal.ts"), engine)
  await Bun.write(path.join(dir, "src/greet.ts"), plain)
  await Bun.write(path.join(dir, ".cyxcode/cyxwatch/policy.json"), JSON.stringify({ version: 2, confidential, rules: [] }))
  await Instance.provide({ directory: dir, fn: () => fn(dir) })
  await Instance.disposeAll()
  CyxWatch.close()
}

const rules = { paths: ["src/engine/**"], terms: ["Project Falcon"], trusted: ["house/*"] }
// The test server is on this computer, so without this its models would count as local.
const away = { paths: [], terms: [], trusted: ["house/*"] }
const model = (id: string, name = "m") => Provider.getModel(ProviderID.make(id), ModelID.make(name))

async function send(id: string, sessionID: string, messages: ModelMessage[]) {
  const out = await model(id)
  const stream = await LLM.stream({
    user: {
      id: MessageID.ascending(),
      sessionID: sessionID as never,
      role: "user",
      time: { created: Date.now() },
      agent: "test",
      model: { providerID: out.providerID, modelID: out.id },
    },
    sessionID,
    model: out,
    agent: { name: "test", mode: "primary", options: {}, permission: [] },
    system: ["You are helping with Project Falcon."],
    abort: new AbortController().signal,
    messages,
    tools: {},
  })
  for await (const _ of stream.fullStream) {
  }
  return requests.at(-1) ?? ""
}

const context = async (sessionID: string, id: string) => ({
  sessionID: sessionID as never,
  messageID: MessageID.ascending(),
  agent: "build",
  abort: new AbortController().signal,
  extra: { model: await model(id) },
  messages: [],
  metadata: () => {},
  ask: async () => {},
})

const result = (value: string): ModelMessage[] => [
  { role: "user", content: "look" },
  { role: "assistant", content: [{ type: "tool-call", toolCallId: "a", toolName: "bash", input: { command: "x" } }] },
  {
    role: "tool",
    content: [{ type: "tool-result", toolCallId: "a", toolName: "bash", output: { type: "text", value } }],
  },
]

describe("what reaches the model", () => {
  test("file content is removed however it got into the session", () =>
    project(rules, async () => {
      const forms = [
        engine,
        engine.replaceAll("\n", "\r\n"),
        engine.split("\n").map((row, i) => `${i + 1}: ${row}`).join("\n"),
        engine.split("\n").map((row, i) => `src/engine/anneal.ts:${i + 1}:${row}`).join("\n"),
        `diff --git a/src/engine/anneal.ts b/src/engine/anneal.ts\n@@ -1 +1 @@\n-  const old = 7.31\n+  const now = 2`,
      ]
      for (const form of forms) {
        const body = await send("outside", "ses_1", result(`before\n${form}\nafter`))
        for (const part of parts) expect(body).not.toContain(part)
        expect(body).toContain("before")
        expect(body).toContain("[confidential: ")
      }
    }))

  test("other files arrive unchanged, including shared imports", () =>
    project(rules, async () => {
      expect(await send("outside", "ses_1", result(plain))).toContain(JSON.stringify(plain).slice(1, -1))
    }))

  test("names become stable placeholders in every spelling", () =>
    project(rules, async () => {
      const text = "Project Falcon, projectFalcon, PROJECT_FALCON and project-falcon"
      const one = await send("outside", "ses_1", [{ role: "user", content: text }])
      expect(one).not.toMatch(/falcon/i)
      expect(new Set(one.match(/CONFIDENTIAL_[0-9a-f]{10}/g)).size).toBeGreaterThanOrEqual(4)
      expect(await send("outside", "ses_1", [{ role: "user", content: text }])).toBe(one)
    }))

  test("a protected file sent as an attachment is replaced", () =>
    project(rules, async (dir) => {
      const data = new Uint8Array([137, 80, 78, 71, 0, 1, 2, 3])
      await Bun.write(path.join(dir, "src/engine/plan.png"), data)
      const gate = await Confidential.gate(await model("outside"), "ses_1")
      const part = (bytes: Uint8Array) => ({ type: "file", mediaType: "image/png", data: bytes })
      expect(gate.value([part(data)])[0].type).toBe("text")
      expect(gate.value([part(new Uint8Array([1, 2]))])[0].type).toBe("file")
    }))

  test("a trusted model sees everything, and its session cannot move to another model", () =>
    project(rules, async () => {
      const parent = await Session.create({})
      const child = await Session.create({ parentID: parent.id })
      const body = await send("house", parent.id, result(engine))
      for (const part of parts) expect(body).toContain(part)
      expect(body).toContain("Project Falcon")
      const count = requests.length
      const fork = await Session.fork({ sessionID: parent.id })
      for (const id of [parent.id, child.id, fork.id])
        await expect(send("outside", id, [{ role: "user", content: "summarize" }])).rejects.toThrow("confidential material")
      expect(requests.length).toBe(count)
      await send("house", parent.id, [{ role: "user", content: "summarize" }])
    }))

  test("only allowed models can be used at all", () =>
    project({ models: ["house/*"] }, async () => {
      await expect(send("outside", "ses_1", [{ role: "user", content: "hi" }])).rejects.toThrow("does not allow outside/m")
      expect(requests).toEqual([])
      await send("house", "ses_1", [{ role: "user", content: "hi" }])
      expect(requests.length).toBe(1)
    }))

  test("a mistake in the rules stops sending instead of switching protection off", () =>
    project({ path: ["src/engine/**"] }, async () => {
      await expect(send("outside", "ses_1", result(engine))).rejects.toThrow("not valid")
      expect(requests).toEqual([])
      await expect(WatchPolicy.save({ version: 2, rules: [] })).rejects.toThrow("Fix it before saving")
    }))

  test("without rules nothing changes", () =>
    project(undefined, async () => {
      const body = await send("outside", "ses_1", result(engine))
      for (const part of parts) expect(body).toContain(part)
      expect(body).not.toContain("confidential")
    }))

  test("local covers this computer but not cloud models behind a local address", () =>
    project(rules, async () => {
      expect(await Confidential.local(await model("house"))).toBe(true)
      expect(await Confidential.local(await model("house", "big:cloud"))).toBe(false)
    }))
})

describe("tools", () => {
  test("untrusted models cannot open, change or find protected files", () =>
    project(rules, async (dir) => {
      const ctx = await context((await Session.create({})).id, "outside")
      const file = path.join(dir, "src/engine/anneal.ts")
      const [read, write, bash, grep, glob] = await Promise.all(
        [ReadTool, WriteTool, BashTool, GrepTool, GlobTool].map((tool) => tool.init() as Promise<any>),
      )
      await expect(read.execute({ filePath: file }, ctx)).rejects.toThrow("is confidential")
      await expect(read.execute({ filePath: path.join(dir, "src/engine") }, ctx)).rejects.toThrow("is confidential")
      await expect(write.execute({ filePath: file, content: "x" }, ctx)).rejects.toThrow("is confidential")
      for (const command of [
        "cat src/engine/anneal.ts",
        "cd src/engine && ls",
        "git show HEAD:src/engine/anneal.ts",
        `type "${file}"`,
      ])
        await expect(bash.execute({ command, description: "x" }, ctx)).rejects.toThrow("is confidential")
      expect((await grep.execute({ pattern: "function" }, ctx)).output).not.toContain("anneal")
      expect((await grep.execute({ pattern: "function" }, ctx)).output).toContain("greet")
      // The answer must not reveal whether a guess about a protected file was right.
      expect((await grep.execute({ pattern: "7\\.31" }, ctx)).output).toBe(
        (await grep.execute({ pattern: "8\\.42" }, ctx)).output,
      )
      const found = (await glob.execute({ pattern: "**/*.ts" }, ctx)).output
      expect(found).not.toContain("anneal")
      expect(found).toContain("1 matching file is confidential")
      expect((await read.execute({ filePath: path.join(dir, "src/greet.ts") }, ctx)).output).toContain("Hello")
      expect(await Bun.file(file).text()).toBe(engine)
    }))

  test("a trusted model can read them, which locks the session", () =>
    project(rules, async (dir) => {
      const session = await Session.create({})
      const read = await ReadTool.init()
      const out = await read.execute({ filePath: path.join(dir, "src/engine/anneal.ts") }, await context(session.id, "house"))
      expect(out.output).toContain("anneal(grid")
      expect(await Confidential.marked(session.id)).toBe(true)
      const parent = await Session.create({})
      await expect(
        Confidential.handoff({ from: session.id, to: parent.id, model: await model("outside") }),
      ).rejects.toThrow("not shared")
    }))

  test("placeholders turn back into real names in files, and never replace hidden lines", () =>
    project(rules, async (dir) => {
      const ctx = await context((await Session.create({})).id, "outside")
      const body = await send("outside", ctx.sessionID, [{ role: "user", content: "call it projectFalcon" }])
      const id = body.match(/call it (CONFIDENTIAL_[0-9a-f]{10})/)?.[1]
      const write = await WriteTool.init()
      const file = path.join(dir, "new.ts")
      await write.execute({ filePath: file, content: `const ${id} = 1\n` }, ctx)
      expect(await Bun.file(file).text()).toBe("const projectFalcon = 1\n")
      await expect(
        write.execute({ filePath: path.join(dir, "b.ts"), content: "a\n[confidential: 3 lines removed]\n" }, ctx),
      ).rejects.toThrow("would overwrite")
      expect(await fs.exists(path.join(dir, "b.ts"))).toBe(false)
    }))

  test("a typed password or key stays here, and still ends up in the file", () =>
    project(away, async (dir) => {
      const ctx = await context((await Session.create({})).id, "outside")
      const text = `Put my key sk-ant-${"a1".repeat(20)} in .env. The database password is hunter2!, ok?`
      const body = await send("outside", ctx.sessionID, [{ role: "user", content: text }])
      expect(body).not.toContain("a1a1a1")
      expect(body).not.toContain("hunter2")
      expect(body).toContain("Passwords and keys that the user typed")
      const [key, pass] = body.match(/Put my key (SECRET_[0-9a-f]{10}).*password is (SECRET_[0-9a-f]{10}), ok/)!.slice(1)
      const file = path.join(dir, "notes.txt")
      const write = await WriteTool.init()
      await write.execute({ filePath: file, content: `K=${key}\nP=${pass}\n` }, ctx)
      expect(await Bun.file(file).text()).toBe(`K=sk-ant-${"a1".repeat(20)}\nP=hunter2!\n`)
      const bash = await BashTool.init()
      await bash.execute({ command: `echo ${key} > copy.txt`, description: "copy" }, ctx)
      expect((await Bun.file(path.join(dir, "copy.txt")).text()).trim()).toBe(`sk-ant-${"a1".repeat(20)}`)
      // What the model wrote itself comes back in the next request, and is not hidden twice.
      const next = await send("outside", ctx.sessionID, [
        { role: "user", content: text },
        { role: "assistant", content: `API_KEY=${key}` },
        { role: "user", content: "thanks" },
      ])
      expect(next).toContain(`API_KEY=${key}`)
    }))

  test("a typed password reaches a command unchanged, whatever signs it has", () =>
    project(away, async (dir) => {
      const ctx = await context((await Session.create({})).id, "outside")
      const bash = await BashTool.init()
      const run = async (command: string) => {
        const out = await bash.execute({ command, description: "x" }, ctx)
        const file = Bun.file(path.join(dir, "out.txt"))
        const text = (await file.text()).trimEnd()
        await file.delete()
        return { text, output: out.output }
      }
      for (const pass of ["Tr0ub4dor&3", "pa$HOME99x", "pa$$word1", "a`b\\c1", "it's#1x", "x!y%z*9", "x$(date)7", 'say"1"x']) {
        const gate = await Confidential.gate(await model("outside"), ctx.sessionID)
        const body = JSON.stringify(gate.value([{ role: "user", content: `DB_PASSWORD: ${pass}` }]))
        const id = body.match(/SECRET_[0-9a-f]{10}/)![0]
        expect(body).not.toContain(JSON.stringify(pass).slice(1, -1))
        expect((await run(`echo P=${id} > out.txt`)).text).toBe(`P=${pass}`)
        expect((await run(`echo "P=${id} x" > out.txt`)).text).toBe(`P=${pass} x`)
        expect((await run(`echo 'P=${id}' > out.txt`)).text).toBe(`P=${pass}`)
        expect((await run(`echo "$(printf %s ${id})" > out.txt`)).text).toBe(pass)
        expect((await run(`cat > out.txt <<EOF\nP=${id}\nEOF`)).text).toBe(`P=${pass}`)
        expect((await run(`cat > out.txt <<'EOF'\nP=${id}\nEOF`)).text).toBe(`P=${pass}`)
        expect((await run(`P=${id} && printf %s "$P" > out.txt`)).output).not.toContain("not found")
      }
      // Another program would read the value as code once more: refused, instead of a wrong value.
      const gate = await Confidential.gate(await model("outside"), ctx.sessionID)
      const id = JSON.stringify(gate.value([{ role: "user", content: "password: Tr0ub4dor&3" }])).match(/SECRET_[0-9a-f]{10}/)![0]
      for (const command of [
        `bash -c 'echo ${id} > out.txt'`,
        `sh -c "echo ${id} > out.txt"`,
        `echo A > out.txt; sed -i 's|A|${id}|' out.txt`,
        `x=\`echo "${id}"\`; echo $x > out.txt`,
        `bash <<EOF\necho ${id} > out.txt\nEOF`,
        `eval "echo ${id} > out.txt"`,
        `echo 'echo ${id} > out.txt' | bash`,
        `cat <<'EOF' | bash\necho ${id} > out.txt\nEOF`,
      ])
        await expect(bash.execute({ command, description: "x" }, ctx)).rejects.toThrow("Put the value in a file")
      expect(await Bun.file(path.join(dir, "out.txt")).exists()).toBe(false)
      expect((await run(`echo ${id} | cat > out.txt`)).text).toBe("Tr0ub4dor&3")
      expect((await run(`echo -p${id} > out.txt`)).text).toBe("-pTr0ub4dor&3")
      expect((await run(`bash -c 'printf %s "$P" > out.txt' ; P=${id} bash -c 'printf %s "$P" > out.txt'`)).text).toBe("Tr0ub4dor&3")
      const log = await Bun.file(path.join(dir, ".cyxcode/cyxwatch/events.jsonl")).text()
      expect(log).toContain("SECRET_")
      expect(log).not.toContain("Tr0ub4dor")
      await CyxWatch.turn({ text: "my password is Qq77&zz" })
      expect(await Bun.file(path.join(dir, ".cyxcode/cyxwatch/events.jsonl")).text()).not.toContain("Qq77")
    }))

  test("a typed password stays hidden when it is repeated, read back or given as an answer", () =>
    project(away, async () => {
      const ctx = await context((await Session.create({})).id, "outside")
      const answer = (toolName: string, value: string): ModelMessage[] => [
        { role: "assistant", content: [{ type: "tool-call", toolCallId: "a", toolName, input: {} }] },
        { role: "tool", content: [{ type: "tool-result", toolCallId: "a", toolName, output: { type: "text", value } }] },
      ]
      const body = await send("outside", ctx.sessionID, [
        { role: "user", content: "log in with bob / hunter2!" },
        { role: "user", content: "my password is hunter2!, so again: hunter2!" },
        ...answer("read", "1: password: hunter2!\n2: base64"),
        ...answer("question", 'User has answered your questions: "What is the admin password?"="Zx9-kk!".'),
        { role: "user", content: "use Zx9-kk! there" },
      ])
      expect(body).not.toContain("hunter2")
      expect(body).not.toContain("Zx9-kk")
      expect(body).toContain("base64")
    }))

  test("after a restart the real value is found again, or nothing is written", () =>
    project(away, async (dir) => {
      const session = await Session.create({})
      const ctx = await context(session.id, "outside")
      const id = MessageID.ascending()
      await Session.updateMessage({
        id,
        sessionID: session.id,
        role: "user",
        time: { created: Date.now() },
        agent: "test",
        model: { providerID: ProviderID.make("outside"), modelID: ModelID.make("m") },
      })
      await Session.updatePart({ id: PartID.ascending(), sessionID: session.id, messageID: id, type: "text", text: "my password is n3wPass!x" })
      const sent = async () => (await send("outside", session.id, [{ role: "user", content: "Summary: uses n3wPass!x" }, ...said])).match(/uses (SECRET_[0-9a-f]{10})/)![1]
      const said: ModelMessage[] = []
      const name = await sent()
      said.push({ role: "assistant", content: `I will use ${name}` }, { role: "user", content: "go" })
      await sent()
      Secrets.names.clear()
      const write = await WriteTool.init()
      const bash = await BashTool.init()
      const file = path.join(dir, "a.txt")
      await expect(write.execute({ filePath: file, content: `P=${name}` }, ctx)).rejects.toThrow("no longer knows")
      await expect(write.execute({ filePath: file, content: `a\n${name}` }, ctx)).rejects.toThrow("no longer knows")
      await expect(bash.execute({ command: `echo ${name}`, description: "x" }, ctx)).rejects.toThrow("no longer knows")
      // Text that only looks like one is nothing special.
      expect((await bash.execute({ command: "echo SECRET_abcdef0123", description: "x" }, ctx)).output).toContain("SECRET_abcdef0123")
      expect(await Bun.file(file).exists()).toBe(false)
      Confidential.forget()
      expect(await sent()).toBe(name)
      await write.execute({ filePath: file, content: `P=${name}` }, ctx)
      expect(await Bun.file(file).text()).toBe("P=n3wPass!x")
    }))

  test("a plain word used as a password does not change everything else", () =>
    project(away, async () => {
      const ctx = await context((await Session.create({})).id, "outside")
      const body = await send("outside", ctx.sessionID, [
        { role: "user", content: "DB_PASSWORD=password\nPOSTGRES_PASSWORD=postgres" },
        { role: "user", content: "image: postgres:16 and type=password" },
      ])
      expect(body).toMatch(/DB_PASSWORD=SECRET_/)
      expect(body).toContain("image: postgres:16 and type=password")
    }))

  test("a request without secrets is not changed", () =>
    project(away, async () => {
      const ctx = await context((await Session.create({})).id, "outside")
      const text = "The password is wrong, the token is missing, password: string; api key is in src/a.ts, token to use2"
      const body = await send("outside", ctx.sessionID, [{ role: "user", content: text.replace(", token to use2", "") }])
      expect(body).toContain("The password is wrong, the token is missing, password: string; api key is in src/a.ts")
      expect(body).not.toContain("Passwords and keys that the user typed")
    }))

  test("a model on this computer gets what the user typed", () =>
    project({ ...rules, terms: [], trusted: ["house/*"] }, async () => {
      const ctx = await context((await Session.create({})).id, "house")
      expect(await send("house", ctx.sessionID, [{ role: "user", content: "my password is hunter2!" }])).toContain("hunter2!")
      expect(await send("outside", ctx.sessionID, [{ role: "user", content: "my password is hunter2!" }])).not.toContain("hunter2")
    }))

  test("a hidden secret is not overwritten by its placeholder", () =>
    project(undefined, async (dir) => {
      const ctx = await context((await Session.create({})).id, "outside")
      const file = path.join(dir, "config.ini")
      await Bun.write(file, "DB_PASSWORD=hunter2!\nmode=dev\n")
      const read = await ReadTool.init()
      expect((await read.execute({ filePath: file }, ctx)).output).not.toContain("hunter2!")
      const write = await WriteTool.init()
      const edit = await EditTool.init()
      await expect(
        write.execute({ filePath: file, content: "DB_PASSWORD=[REDACTED:env_secret:1]\nmode=prod\n" }, ctx),
      ).rejects.toThrow("hidden secret")
      await edit.execute({ filePath: file, oldString: "mode=dev", newString: "mode=prod" }, ctx)
      expect(await Bun.file(file).text()).toBe("DB_PASSWORD=hunter2!\nmode=prod\n")
    }))
})

test("rules written before the project is initialized keep working afterwards", async () => {
  await using tmp = await tmpdir({ git: true })
  const old = path.join(tmp.path, ".opencode/cyxwatch")
  await Bun.write(path.join(old, "policy.json"), JSON.stringify({ version: 2, confidential: rules, rules: [] }))
  await Bun.write(path.join(old, "memory.key"), "key")
  const read = () => Instance.provide({ directory: tmp.path, fn: async () => WatchPolicy.confidential()?.paths })
  expect(await read()).toEqual(rules.paths)
  await fs.mkdir(path.join(tmp.path, ".cyxcode"))
  CyxPaths.invalidateCache()
  expect(await read()).toEqual(rules.paths)
  expect(await CyxMigration.needsMigration(tmp.path)).toBe(true)
  await CyxMigration.migrate(tmp.path)
  expect(await read()).toEqual(rules.paths)
  expect(await Bun.file(path.join(tmp.path, ".cyxcode/cyxwatch/memory.key")).text()).toBe("key")
})
